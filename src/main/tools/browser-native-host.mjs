import { matchesKeyboardShortcut } from '../../common/ui/keyboard-shortcuts.mjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BaseWindow, Menu, WebContentsView, app, clipboard, ipcMain, nativeImage, session as electronSession, shell, webFrameMain } from 'electron'
import { agentCoverLook, createAgentCover } from './browser-agent-cover.mjs'
import { isPdfTab, pdfViewerFrame, preparePdfViewer, readPdfCursor } from './browser-tool-pdf.mjs'
import { pdfCopy, pdfLayout } from './browser-pdf-form.mjs'
import { createNativeCdpBridge, listenNativeCdpBridge } from './browser-native-bridge.mjs'
import { installEditingContextMenu } from '../editing-context-menu.mjs'
import { getNativeDialogStrings } from '../native-dialog-locale.mjs'
import { openerChainUrls, requestInitiatorUrls } from './browser-tool-policy.mjs'
import { nextNativeSurface } from './browser-native-surface.mjs'
import { createBrowserPageRequests } from './browser-page-requests.mjs'
import {
  SAVED_BROWSER_PARTITION_PREFIX,
  clearSavedBrowserPartitionInProfile,
  clearSavedBrowserPartitionsInProfile,
} from './browser-user-settings.mjs'

const SNAPSHOT_JPEG_QUALITY = 90
// A page icon larger than this stays a globe in the panel.
const FAVICON_MAX_BYTES = 64 * 1024
const FAVICON_LIMIT = 48
const FAVICON_TIMEOUT_MS = 5000
const FAVICON_DATA_URL = /^data:image\/[a-z0-9.+-]+[;,]/i

/** Reads a response body up to `max` bytes; a longer one gives null. */
async function readCapped(response, max) {
  if (Number(response.headers.get('content-length') || 0) > max) return null
  const reader = response.body?.getReader?.()
  if (!reader) return null
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

// Whether an icon is mostly dark ink, which a dark tab would swallow. Reads PNG and JPEG (Electron
// nativeImage); other formats count as not dark.
function isDarkIcon(dataUrl) {
  const image = nativeImage.createFromDataURL(dataUrl)
  if (image.isEmpty()) return false
  const bitmap = image.toBitmap()
  let ink = 0
  let light = 0
  for (let at = 0; at + 3 < bitmap.length; at += 4) {
    if (bitmap[at + 3] < 128) continue
    ink += 1
    // BGRA; relative luminance from the sRGB weights.
    light += (0.0722 * bitmap[at] + 0.7152 * bitmap[at + 1] + 0.2126 * bitmap[at + 2]) / 255
  }
  return ink > 0 && light / ink < 0.3
}
const CAPTURE_NUDGE_MS = 250
// A video shows the page alone, without the scrollbars of the window it was in.
// For the agent; the panel says it in the user's language.
const LEAVE_MESSAGE = 'Leave this page? Changes you made may not be saved.'
// A yes covers the navigation it was asked for, repeated soon after, and nothing later.
const LEAVE_PASS_MS = 60_000
// The link a page follows is reported at the moment it asks to stay.
const LINK_WINDOW_MS = 1000
const PRINT_HOLD_MS = 1000
const RECORDING_CSS = '* { scrollbar-width: none !important }'
const PAGE_GUARD = fileURLToPath(new URL('../../preload/browser-page-guard.cjs', import.meta.url))

// Every frame of a browser page asks, from its preload, whether it belongs to a page opened from
// files: its own address or its top page's says so. A frame of no host here gets a yes.
const frameJudges = new Map()
ipcMain.on('addom:browser-frame-is-file-page', (event, url) => {
  const judge = frameJudges.get(event.sender?.id)
  if (!judge) {
    event.returnValue = true
    return
  }
  let top = ''
  try { top = event.senderFrame?.top?.url || '' } catch { /* the frame is gone */ }
  event.returnValue = judge(String(url || '')) || judge(top) || !event.senderFrame
})

// A page's alert, confirm or prompt: its script waits here until someone answers. As in Chromium, a
// frame of another site than the page may not ask, so it cannot speak in the page's name.
const pageAskers = new Map()
ipcMain.on('addom:browser-page-question', (event, question) => {
  const reply = (value) => { try { event.returnValue = value } catch { /* the page is gone */ } }
  const asker = pageAskers.get(event.sender?.id)
  let address = ''
  try {
    const frame = event.senderFrame
    if (frame && frame.origin === frame.top?.origin) address = frame.top.url || 'about:blank'
  } catch { /* the frame is gone */ }
  if (!asker || !address) return reply({ accept: false, text: '' })
  asker({ type: question?.type, message: question?.message, value: question?.value, address, reply })
})

// A page's window.print(): the system's print dialog opens only for the user, in the page they are using.
const pagePrinters = new Map()
ipcMain.on('addom:browser-page-may-print', (event) => {
  event.returnValue = pagePrinters.get(event.sender?.id)?.() === true
})

// Downloads wait here, out of the user's folders, until someone accepts them.
let heldFolderCleared = false
function heldDownloadsFolder() {
  const folder = path.join(app.getPath('userData'), 'browser-downloads')
  // Left behind only when the app ended while a download waited.
  if (!heldFolderCleared) fs.rmSync(folder, { recursive: true, force: true })
  heldFolderCleared = true
  fs.mkdirSync(folder, { recursive: true })
  return folder
}

// Chromium starts every download as a partial file in the app's downloads path, before a page's
// download can be given a place. That path is the private folder; accepted files go to the user's.
let userDownloads = ''
function userDownloadsFolder() {
  if (!userDownloads) {
    userDownloads = app.getPath('downloads')
    app.setPath('downloads', heldDownloadsFolder())
  }
  return userDownloads
}

function isWebAddress(value = '') {
  try {
    return ['http:', 'https:'].includes(new URL(String(value)).protocol)
  } catch {
    return false
  }
}

function addressShortcut(input = {}) {
  if (!['keyDown', 'rawKeyDown'].includes(input.type)) return false
  return matchesKeyboardShortcut('browser.focusAddress', input, { platform: process.platform })
}

// Strips of one capture share a width, so stacking their pixel rows is the whole image.
function stitchImages(parts = [], { format = 'png', quality } = {}) {
  const images = parts.map((part) => nativeImage.createFromBuffer(part))
  const width = images[0]?.getSize().width || 0
  if (!width || images.some((image) => image.isEmpty() || image.getSize().width !== width)) {
    throw new Error('Unable to capture screenshot: the strips of a tall capture did not match.')
  }
  const bitmap = Buffer.concat(images.map((image) => image.toBitmap()))
  const image = nativeImage.createFromBitmap(bitmap, { width, height: bitmap.length / (width * 4) })
  return format === 'jpeg' ? image.toJPEG(Number.isFinite(quality) ? quality : 80) : image.toPNG()
}

/**
 * Native pages for one browser session: sandboxed views on a private partition (in memory, or the
 * thread's own disk partition while the user keeps cookies),
 * driven by Playwright through the DevTools bridge. The page the pane shows sits over the
 * pane's page box in the app window; every other page, and the shown one while the pane is
 * hidden or covered, keeps rendering in a window that is never shown, so the agent can still
 * click, wait for animation frames and take screenshots there.
 * Main-frame requests from every page, popups and redirects included, pass the session's
 * navigation guard before they leave. Permissions are always refused; a download waits until the
 * user or the agent accepts it, and a page's question (alert, confirm, prompt) until it is answered.
 */
export async function createNativeBrowserHost({
  window,
  viewport = { width: 1280, height: 800 },
  userAgent = '',
  allowNavigation = async () => false,
  allowSubresource = async () => true,
  allowPopup = () => true,
  isFilePage = () => false,
  onFocusAddress = () => {},
  canOpenPage = () => true,
  onPageLimit = () => {},
  onHostWindowClosed = () => {},
  // The driver's connection ended: nothing can reach the pages any more.
  onConnectionLost = () => {},
  onPageRequests = () => {},
  // The user pressed Stop on the cover.
  onStop = () => {},
  proxyServer = '',
  // A thread whose cookies are kept uses its own disk partition; any other browser forgets everything when it closes.
  savedPartition = '',
} = {}) {
  if (!window || window.isDestroyed()) throw new Error('The preview needs the app window.')
  const kept = String(savedPartition || '').startsWith(SAVED_BROWSER_PARTITION_PREFIX)
  const partition = electronSession.fromPartition(kept ? `persist:${savedPartition}` : `addom-preview-${crypto.randomUUID()}`)
  if (userAgent) partition.setUserAgent(userAgent)
  // Requests off this machine leave through the egress proxy, bound to the guard's address (DR-09).
  if (proxyServer) await partition.setProxy({ proxyRules: proxyServer })
  let offline = false
  // While an agent acts, a page that prints opens no dialog over the user's work; the agent is told.
  let heldPrints = 0
  let printAsked = false
  partition.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    // The emulated outage fails a page's requests as a real one does, but misses a service worker's.
    if (offline && /^(?:https?|wss?):/i.test(details.url)) return callback({ cancel: true })
    // The page asking: a page opened from files is held to its own grant.
    const asking = details.webContents && !details.webContents.isDestroyed() ? details.webContents : null
    // A popup has no address of its own until it loads, so its first request is its openers'.
    const own = asking ? asking.getURL() : ''
    const froms = requestInitiatorUrls(own, asking ? openerChainUrls(openers, asking.id) : [])
    const check = details.resourceType !== 'mainFrame' ? allowSubresource : allowNavigation
    Promise.all(froms.map((from) => check(details.url, from)))
      .then((answers) => callback({ cancel: !answers.every((allowed) => allowed === true) }))
      .catch(() => callback({ cancel: true }))
  })
  partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  partition.setPermissionCheckHandler(() => false)
  userDownloadsFolder()
  const requests = createBrowserPageRequests({
    holdFolder: heldDownloadsFolder,
    downloadsFolder: userDownloadsFolder,
    onChange: onPageRequests,
  })
  const onDownload = (event, item, contents) => {
    let address = ''
    try { address = contents?.getURL?.() || '' } catch { /* the page closed as it started the download */ }
    try {
      if (disposed || !requests.hold(item, { address })) event.preventDefault()
    } catch {
      event.preventDefault()
    }
  }
  partition.on('will-download', onDownload)
  const preferences = {
    session: partition,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    // The page guard runs in every frame; it gets no Node, only the sandboxed preload's bridge.
    preload: PAGE_GUARD,
    nodeIntegrationInSubFrames: true,
    // The DevTools window stays closed; the debugger the bridge uses does not need it.
    devTools: false,
    // The page guard takes alert, confirm and prompt to the panel; Electron's own boxes stay off.
    disableDialogs: true,
    // Chromium's own PDF viewer; without this a PDF is a download.
    plugins: true,
    webviewTag: false,
    navigateOnDragDrop: false,
    backgroundThrottling: false,
    spellcheck: false,
  }

  const parking = new BaseWindow({ show: false, width: 1920, height: 1080, skipTaskbar: true, focusable: false })
  const pages = new Map()
  const openers = new Map()
  const pendingContents = new Set()
  let shown = ''
  let surface = { x: 0, y: 0, width: Math.round(viewport.width), height: Math.round(viewport.height), mode: 'hidden' }
  let disposed = false
  // How the cover looks while the agent works in the page; null while the page is the user's.
  let control = null
  const cover = createAgentCover({ window, onStop, onInput: (event, input) => leaveForAddress(event, input), createView: (options) => new WebContentsView(options) })
  // While the agent right-clicks, the page gets its event but no menu opens on the user's screen.
  let quietMenus = 0
  // Each page's icon as a small data URL, for the panel tab; read through the page's own partition.
  const favicons = new Map()
  const faviconListeners = new Set()

  // The app, not the page, fetches the icon, so it passes the checks the page's own requests pass:
  // only web pages get one (a page of project files stays inside its folder), the icon must be a
  // request that page may make, redirects are not followed, and size and time are capped.
  async function readFavicon(page, urls = []) {
    const address = page.contents.isDestroyed() ? '' : page.contents.getURL()
    if (!/^https?:/i.test(address) || isFilePage(address)) return
    const url = (Array.isArray(urls) ? urls : [])
      .map((entry) => String(entry || ''))
      .find((entry) => /^https?:/i.test(entry) || FAVICON_DATA_URL.test(entry))
    if (!url) return
    try {
      let data = ''
      if (FAVICON_DATA_URL.test(url)) data = url.length <= FAVICON_MAX_BYTES * 2 ? url : ''
      else if (await allowSubresource(url, address)) {
        const response = await partition.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(FAVICON_TIMEOUT_MS) })
        const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
        const bytes = response.ok && /^image\/[a-z0-9.+-]+$/.test(type) ? await readCapped(response, FAVICON_MAX_BYTES) : null
        if (bytes?.length) data = `data:${type};base64,${bytes.toString('base64')}`
      }
      // The page may have moved on while the icon loaded: the icon belongs to the address that named it.
      if (!data || disposed || page.contents.isDestroyed() || page.contents.getURL() !== address) return
      if (favicons.get(address)?.data === data) return
      // By page address, so a tab finds its icon whatever page object serves it; a few dozen are kept.
      favicons.delete(address)
      favicons.set(address, { data, dark: isDarkIcon(data) })
      if (favicons.size > FAVICON_LIMIT) favicons.delete(favicons.keys().next().value)
      for (const listener of faviconListeners) listener(address)
    } catch {
      // No icon; the panel shows its globe.
    }
  }

  const bridge = createNativeCdpBridge({
    version: { product: `Chrome/${process.versions.chrome}`, userAgent: userAgent || partition.getUserAgent(), jsVersion: process.versions.v8 },
    createTarget: async () => await adopt(new WebContentsView({ webPreferences: preferences }), { blank: true }),
    closeTarget: async (targetId) => {
      const page = pages.get(targetId)
      if (!page) return false
      requests.leave(page.contents.id)
      page.contents.close()
      return true
    },
    stitchImages,
    mayLeave: (targetId) => pages.get(targetId)?.mayLeaveUntil > Date.now(),
  })
  let server = null

  function isLive(page) {
    return page.targetId === shown && !page.recording && surface.mode === 'live' && surface.width > 0 && surface.height > 0
      && !window.isDestroyed()
  }

  function place(page) {
    const container = isLive(page) ? window : parking
    try {
      if (page.container !== container) container.contentView.addChildView(page.view)
      page.container = container
      if (page.recording) page.view.setBounds({ x: 0, y: 0, ...page.recording })
      else page.view.setBounds({ x: container === window ? surface.x : 0, y: container === window ? surface.y : 0, width: Math.max(1, surface.width), height: Math.max(1, surface.height) })
    } catch {
      // The window is closing.
    }
  }

  function placeCover() {
    const page = pages.get(shown)
    if (control && page && isLive(page)) cover.show(surface, control, { pdf: page.pdf === true, scale: bridge.scaleOf(page.targetId) })
    else cover.hide()
  }

  function leaveForAddress(event, input) {
    if (!addressShortcut(input)) return
    event.preventDefault()
    focusHostWindow()
    onFocusAddress()
  }

  function release(page) {
    if (pages.get(page.targetId) !== page) return
    pages.delete(page.targetId)
    if (shown === page.targetId) shown = ''
    bridge.removeTarget(page.targetId)
    try {
      page.container?.contentView.removeChildView(page.view)
    } catch {
      // The window is already gone.
    }
    if (page.contents.isDestroyed()) return
    requests.leave(page.contents.id)
    page.contents.close()
  }

  // A page that is not on screen draws no frames, so a screenshot would wait forever. A frame
  // subscription keeps it drawing for as long as the capture takes, and a page that has just
  // moved off screen is asked for a frame again until the capture answers.
  async function whileCapturing(page, run) {
    const { contents } = page
    if (page.captures++ === 0) contents.beginFrameSubscription(false, () => {})
    let pending = true
    const nudge = (async () => {
      while (pending && !contents.isDestroyed()) {
        await new Promise((resolve) => setTimeout(resolve, CAPTURE_NUDGE_MS))
        if (pending && !contents.isDestroyed()) await contents.capturePage(undefined, { stayHidden: true }).catch(() => {})
      }
    })()
    try {
      return await run()
    } finally {
      pending = false
      if (--page.captures === 0 && !contents.isDestroyed()) contents.endFrameSubscription()
      await nudge
    }
  }

  async function hideScrollbars(page) {
    try {
      page.recordingCss = await page.contents.insertCSS(RECORDING_CSS, { cssOrigin: 'user' })
    } catch {
      // The page is closing.
    }
  }

  // Electron wants the answer to beforeunload at once, so the page stays, and leaves again when the
  // answer is yes: through the link it was following, or by whoever sent it elsewhere.
  function askToLeave(page, event) {
    const { contents } = page
    const now = Date.now()
    if (page.mayLeaveUntil > now) {
      event.preventDefault()
      return
    }
    const focused = contents.isFocused()
    const asked = requests.ask({
      type: 'leave',
      message: LEAVE_MESSAGE,
      pageId: contents.id,
      address: contents.getURL(),
      focused,
      reply: ({ accept }) => {
        const link = page.requested
        page.requested = null
        if (!accept || contents.isDestroyed()) return false
        page.mayLeaveUntil = Date.now() + LEAVE_PASS_MS
        if (!link || Math.abs(link.at - now) > LINK_WINDOW_MS) return false
        // The page follows its own link, under the same checks as the first time.
        contents.mainFrame.executeJavaScript(`location.assign(${JSON.stringify(link.url)})`).catch(() => {})
        return true
      },
    })
    if (asked && focused) focusHostWindow()
  }

  async function adopt(view, { openerId = '', blank = false } = {}) {
    const contents = view.webContents
    if (disposed) {
      contents.close()
      throw new Error('The preview browser is closed.')
    }
    // Target discovery yields before the page enters the target map. Disposal must also
    // own these views: destroying a BaseWindow does not destroy its child WebContents.
    pendingContents.add(contents)
    const contentsId = contents.id
    frameJudges.set(contentsId, (url) => Boolean(url) && isFilePage(url))
    pageAskers.set(contentsId, (question) => {
      const focused = !contents.isDestroyed() && contents.isFocused()
      const asked = requests.ask({ ...question, pageId: contentsId, focused })
      // The keyboard was in the page that now waits, so it moves to the panel's answer.
      if (asked && focused) focusHostWindow()
    })
    pagePrinters.set(contentsId, () => {
      if (!heldPrints && !contents.isDestroyed() && contents.isFocused()) return true
      printAsked = true
      return false
    })
    contents.once('destroyed', () => {
      pendingContents.delete(contents)
      pagePrinters.delete(contentsId)
      frameJudges.delete(contentsId)
      pageAskers.delete(contentsId)
      requests.leave(contentsId)
      requests.arrive(contentsId)
    })
    const page = { targetId: '', view, contents, container: null, captures: 0, recording: null, recordingCss: '', mayLeaveUntil: 0, requested: null }
    contents.on('did-navigate', () => {
      page.mayLeaveUntil = 0
      page.requested = null
      const question = requests.questionOf(contentsId)
      if (question?.type === 'leave') requests.answer(question.id, { accept: false })
      requests.arrive(contentsId)
    })
    contents.on('did-stop-loading', () => requests.arrive(contentsId))
    contents.on('will-prevent-unload', (event) => askToLeave(page, event))
    preparePdfViewer(contents, (processId, routingId) => webFrameMain.fromId(processId, routingId))
    installEditingContextMenu(window, Menu, {
      contents,
      browser: true,
      canShow: () => isLive(page) && quietMenus === 0,
      link: {
        strings: getNativeDialogStrings,
        openExternal: (url) => shell.openExternal(url),
        copy: (url) => clipboard.writeText(url),
      },
    })
    place(page)
    // Electron reports the icon URLs the page declares (webContents 'page-favicon-updated').
    contents.on('page-favicon-updated', (_event, urls) => { void readFavicon(page, urls) })
    // Below the page's scripts too: while a tab shows project files, WebRTC sends no UDP outside
    // a proxy, whatever frame tries.
    contents.on('did-start-navigation', (details) => {
      if (!details?.isMainFrame || contents.isDestroyed()) return
      try {
        contents.setWebRTCIPHandlingPolicy(isFilePage(details.url) ? 'disable_non_proxied_udp' : 'default')
      } catch {
        // The page is closing.
      }
    })
    contents.debugger.attach('1.3')
    contents.debugger.on('message', (_event, method, params) => {
      if (method !== 'Page.frameRequestedNavigation' || params?.frameId !== page.targetId || params.disposition !== 'currentTab') return
      // A form's contents cannot be sent again from here.
      page.requested = params.reason === 'formSubmissionPost' ? null : { url: String(params.url), at: Date.now() }
    })
    const { targetInfo } = await contents.debugger.sendCommand('Target.getTargetInfo')
    // Page commands wait for a document, so a new page loads a blank one first.
    if (blank) await contents.loadURL('about:blank')
    // As in a headless browser, the page counts as focused while the user works elsewhere.
    await contents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    if (disposed || contents.isDestroyed()) throw new Error('The preview browser is closed.')
    pendingContents.delete(contents)
    page.targetId = targetInfo.targetId
    pages.set(page.targetId, page)
    place(page)
    // Each new document starts without the recording's style.
    contents.on('did-navigate', () => { if (page.recording) void hideScrollbars(page) })
    contents.on('destroyed', () => release(page))
    contents.debugger.on('detach', () => release(page))
    contents.on('before-input-event', leaveForAddress)
    contents.on('dom-ready', async () => {
      const pdf = await isPdfTab(contents)
      if (page.pdf === pdf) return
      page.pdf = pdf
      placeCover()
    })
    contents.setWindowOpenHandler((details) => {
      if (!allowPopup(contents.getURL(), details?.url || '')) return { action: 'deny' }
      if (canOpenPage()) return openPage()
      // At the tab limit a link meant for a new tab loads here instead; a scripted popup is refused.
      onPageLimit()
      if (['foreground-tab', 'background-tab'].includes(details?.disposition) && isWebAddress(details.url)) {
        void contents.loadURL(details.url).catch(() => {})
      }
      return { action: 'deny' }
    })
    const openPage = () => ({
      action: 'allow',
      overrideBrowserWindowOptions: { webPreferences: preferences },
      createWindow: (options) => {
        const popup = new WebContentsView(options)
        const popupId = popup.webContents.id
        const openerId = contents.id
        openers.set(popupId, { urls: [contents.getURL(), ...openerChainUrls(openers, openerId)], openerId, currentUrl: () => (contents.isDestroyed() ? '' : contents.getURL()) })
        popup.webContents.once('destroyed', () => openers.delete(popupId))
        void adopt(popup, { openerId: page.targetId }).catch(() => {
          if (!popup.webContents.isDestroyed()) popup.webContents.close()
        })
        return popup.webContents
      },
    })
    bridge.addTarget({
      targetId: page.targetId,
      debugger: contents.debugger,
      openerId,
      describe: () => (contents.isDestroyed() ? {} : { title: contents.getTitle(), url: contents.getURL() }),
      whileCapturing: (run) => whileCapturing(page, run),
    })
    return { targetId: page.targetId }
  }

  function focusHostWindow() {
    try {
      if (window.isDestroyed()) return
      const contents = window.webContents
      if (contents && !contents.isDestroyed()) contents.focus()
    } catch { /* The renderer can be destroyed before the window finishes closing. */ }
  }

  function leaveFocus() {
    try {
      const page = pages.get(shown)
      if (page && !page.contents.isDestroyed() && page.contents.isFocused()) focusHostWindow()
    } catch { /* The page can disappear during focus teardown too. */ }
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    window.removeListener('closed', onWindowClosed)
    cover.dispose()
    leaveFocus()
    partition.removeListener('will-download', onDownload)
    requests.dispose()
    for (const contents of pendingContents) if (!contents.isDestroyed()) contents.close()
    pendingContents.clear()
    for (const page of [...pages.values()]) release(page)
    if (server) await server.close().catch(() => {})
    if (!parking.isDestroyed()) parking.destroy()
    partition.webRequest.onBeforeRequest(null)
    if (kept) {
      await partition.cookies.flushStore().catch(() => {})
      return
    }
    await partition.clearStorageData().catch(() => {})
    await partition.clearCache().catch(() => {})
  }

  function onWindowClosed() {
    // The owner removes the session synchronously before target destruction can
    // save an empty tab list. Its cleanup may call dispose itself.
    let closing
    try { closing = onHostWindowClosed() } catch { /* Still dispose the native views. */ }
    void Promise.resolve(closing).then(dispose, dispose).catch(() => {})
  }

  window.once('closed', onWindowClosed)
  try {
    if (window.isDestroyed()) throw new Error('The preview browser window is closed.')
    server = await listenNativeCdpBridge(bridge, { onLost: () => { if (!disposed) onConnectionLost() } })
    await adopt(new WebContentsView({ webPreferences: preferences }), { blank: true })
    await bridge.resize(surface)
    if (disposed || window.isDestroyed()) throw new Error('The preview browser is closed.')
  } catch (error) {
    await dispose()
    throw error
  }

  /** Runs on the PDF viewer's frame of a tab; null for a tab that shows no PDF. */
  async function inPdfViewer(targetId, run) {
    const page = pages.get(targetId)
    const frame = page && !page.contents.isDestroyed() ? pdfViewerFrame(page.contents) : null
    return frame ? await run(frame, page.contents) : null
  }

  return {
    endpoint: server.endpoint,
    /** Which page the pane shows; the others stay off screen. */
    show(targetId = '') {
      if (shown === targetId) return
      leaveFocus()
      shown = pages.has(targetId) ? targetId : ''
      for (const page of pages.values()) place(page)
      placeCover()
    },
    /** Where the pane's page box is, in window coordinates, and whether the page is drawn there. */
    async setSurface({ x, y, width, height, mode } = {}) {
      if (disposed) return
      const sized = Number(width) >= 1 && Number(height) >= 1
      surface = nextNativeSurface(surface, { x, y, width, height, mode })
      // Overlays and hidden panes take the page away before anything else is drawn.
      if (surface.mode !== 'live') leaveFocus()
      for (const page of pages.values()) place(page)
      placeCover()
      if (sized) await bridge.resize(surface)
    },
    /** Covers the shown page while the agent works in it; null gives it back to the user. */
    setControl(look) {
      if (disposed) return
      if (look && !control) leaveFocus()
      control = look ? agentCoverLook(look) : null
      if (control) placeCover()
      else cover.dispose()
    },
    pdfCursor: (targetId, options) => inPdfViewer(targetId, (_frame, contents) => readPdfCursor(contents, options)),
    pdfLayout: (targetId, show) => inPdfViewer(targetId, (frame) => pdfLayout(frame, show)),
    pdfCopy: (targetId) => inPdfViewer(targetId, pdfCopy),
    /** Keyboard focus moves into the shown page while it is on screen. */
    focus() {
      const page = pages.get(shown)
      if (!page || !isLive(page) || page.contents.isDestroyed()) return
      if (control) cover.focus()
      else page.contents.focus()
    },
    /** The page's icon as a data URL, or '' until it has one. */
    favicon: (address = '') => favicons.get(address) || null,
    /** Calls back when a page's icon arrives; returns the way to stop. */
    onFavicon(listener) {
      faviconListeners.add(listener)
      return () => faviconListeners.delete(listener)
    },
    /** The size the page has without emulation: the box the pane gives it. */
    size: () => ({ width: surface.width, height: surface.height }),
    setFit: (fit) => bridge.setFit(fit === true),
    /** The questions and downloads its pages wait for. */
    requests,
    questionFor: (targetId) => {
      const page = pages.get(targetId)
      return page && !page.contents.isDestroyed() ? requests.questionOf(page.contents.id) : null
    },
    /** The user leaves or reloads a page that waits for an answer, which could not move otherwise. Call the result once it is done. */
    leavePage(targetId) {
      const page = pages.get(targetId)
      const id = page && !page.contents.isDestroyed() ? page.contents.id : 0
      if (!id || !requests.questionOf(id)) return () => {}
      requests.leave(id)
      return () => requests.arrive(id)
    },
    /** A page off screen draws rarely, and each mouse move waits for a frame; it keeps drawing while `run` lasts. */
    async whileDrawing(targetId, run) {
      const page = pages.get(targetId)
      return page && !isLive(page) ? await whileCapturing(page, run) : await run()
    },
    /** Keeps the print dialog closed while an agent's action runs, and just after it. */
    async holdPrints(run) {
      heldPrints += 1
      try {
        return await run()
      } finally {
        setTimeout(() => { heldPrints -= 1 }, PRINT_HOLD_MS).unref?.()
      }
    },
    /** Whether a page asked to print, without a dialog, since the last call. */
    takePrintRequest() {
      const asked = printAsked
      printAsked = false
      return asked
    },
    /** The page as it prints on `paper`, as a PDF. A page's own @page size wins. */
    async printPage(targetId, { paper = 'A4' } = {}) {
      const page = pages.get(targetId)
      if (!page || page.contents.isDestroyed()) throw new Error('The page closed before it was printed.')
      return await page.contents.printToPDF({ pageSize: paper, preferCSSPageSize: true, printBackground: false })
    },
    /** Cuts this browser's network, its service workers included, or gives it back. */
    setOffline(value) {
      offline = value === true
      if (offline) partition.enableNetworkEmulation({ offline: true })
      else partition.disableNetworkEmulation()
    },
    async withoutMenus(run) {
      quietMenus += 1
      try {
        return await run()
      } finally {
        // The page reports the menu just after the click.
        setTimeout(() => { quietMenus -= 1 }, 500).unref?.()
      }
    },
    /**
     * Takes a page off screen into a view of the video's size, whatever box the pane has: frames are
     * never larger than the page's view. Other pages stay in the pane as they are.
     */
    async startRecording(targetId, { width, height } = {}) {
      const page = pages.get(targetId)
      if (!page) throw new Error('The page to record is closed.')
      if (isLive(page)) leaveFocus()
      page.recording = { width, height }
      place(page)
      await bridge.setRecording(targetId, true)
      await hideScrollbars(page)
    },
    /** Gives a recorded page back to the pane, at the pane's size. */
    async stopRecording(targetId) {
      const page = pages.get(targetId)
      if (!page?.recording) return
      page.recording = null
      place(page)
      await bridge.setRecording(targetId, false)
      if (page.recordingCss && !page.contents.isDestroyed()) await page.contents.removeInsertedCSS(page.recordingCss).catch(() => {})
      page.recordingCss = ''
    },
    /** A screenshot at the page's CSS size; the screen's pixel ratio would make it larger. */
    cssScreenshot(buffer, size = {}, quality = 80) {
      const image = nativeImage.createFromBuffer(buffer)
      const width = Math.round(Number(size.width) || 0)
      const height = Math.round(Number(size.height) || 0)
      if (image.isEmpty() || width <= 0 || height <= 0 || image.getSize().width <= width) return buffer
      return image.resize({ width, height, quality: 'best' }).toJPEG(quality)
    },
    /** A still of the shown page for the pane to draw while an overlay covers it. */
    async snapshot() {
      const page = pages.get(shown)
      if (!page || page.contents.isDestroyed()) return ''
      const image = await page.contents.capturePage(undefined, { stayHidden: true })
      return image.isEmpty() ? '' : `data:image/jpeg;base64,${image.toJPEG(SNAPSHOT_JPEG_QUALITY).toString('base64')}`
    },
    /** Deletes cookies, site data, cache, tab icons and each open page's back and forward history; throws when it could not. */
    async clearData() {
      await partition.clearStorageData()
      await partition.clearCache()
      favicons.clear()
      for (const page of pages.values()) {
        if (!page.contents.isDestroyed()) page.contents.navigationHistory.clear()
      }
    },
    dispose,
  }
}

async function clearPartition(name) {
  const partition = electronSession.fromPartition(`persist:${name}`)
  await partition.clearStorageData()
  await partition.clearCache()
}

/** Browsing data kept on disk goes, for every thread. Open browsers are cleared by their hosts. */
export async function clearSavedBrowserPartitions() {
  await clearSavedBrowserPartitionsInProfile({
    userDataPath: app.getPath('userData'),
    clearPartition,
  })
}

/** A deleted thread's kept cookies and site data go with it. */
export async function clearSavedBrowserPartition(threadKey = '') {
  await clearSavedBrowserPartitionInProfile(threadKey, {
    userDataPath: app.getPath('userData'),
    clearPartition,
  })
}
