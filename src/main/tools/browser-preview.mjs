import path from 'node:path'

import {
  BROWSER_VIEWPORT_FIT,
  DEFAULT_BROWSER_VIEWPORT_PRESET,
  MAX_BROWSER_VIEWPORT_SIZE,
  clampBrowserViewportSize,
  findBrowserViewportPreset,
  matchBrowserViewportPreset,
} from '../../common/browser-viewports.mjs'
import { parseAndValidateHttpUrl } from '../utils/ssrf-guard.mjs'
import { isUserBlockedSite } from './browser-tool-policy.mjs'
import { setCacheForAddress } from './browser-local-cache.mjs'
import { browserUserSettings } from './browser-user-settings.mjs'
import { browserSearchUrl, isBrowserSearchText } from '../../common/browser/browser-settings.mjs'
import { normalizeBrowserPreviewAddress } from './browser-preview-address.mjs'
import { applyPreviewInput, finite, releasePreviewInput } from './browser-preview-input.mjs'
import { createBrowserPreviewEditing } from './browser-preview-editing.mjs'
import { TABS_NOT_SAVED, isErrorPage, pageAddress } from './browser-tool-tabs.mjs'
import { userTabRecordingState } from './browser-user-tab-recording.mjs'
import { panelNativeHost } from './browser-tool-recording.mjs'
import { pageTargetId, questionOnPage, untilPageAsks } from './browser-tool-requests.mjs'
import { answerBrowserPreviewRequest, browserPreviewRequestsState } from './browser-preview-requests.mjs'
import { browserFileOfUrl } from './browser-file-server.mjs'
import { DROPPED_LOAD_RETRIES, reloadWhenServerReturns, unreachableLocalServer } from './browser-local-recovery.mjs'

const FRAME_QUALITY = 70
const FRAME_STALL_MS = 2_000
const DISPLAY_SETTLE_MS = 120
const TITLE_CHECK_MS = 1_000
const NAVIGATION_TIMEOUT_MS = 30_000
const DEFAULT_FRAME_LIMIT = { width: 1920, height: 1200 }
// 'capturing': a menu is about to cover the page; it stays on screen while its still is taken.
const SURFACE_MODES = new Set(['live', 'capturing', 'covered', 'hidden'])
// Addresses the user types are checked like the agent's: blocked targets (cloud metadata,
// link-local) never load. Any other http(s) page may, because the user chose it.
const USER_NAVIGATION_POLICY = Object.freeze({ targetClass: 'user_preview' })

function sessionKey(value = '') {
  return String(value || '').trim() || 'global'
}

/**
 * Shows the browser tool's page for a thread in the preview pane. A native session's page is
 * drawn by Chromium in the pane itself and takes the user's input directly. A page being
 * recorded is off screen at the video's size, so the pane shows the recording's own pictures and
 * sends the user's input back; a headless page is streamed the same way.
 * Either way the agent and the user drive the same page: the agent's actions show up in the
 * pane, and what the user does there is what the agent sees next.
 */
export function createBrowserPreviewManager({
  send,
  broadcast = () => {},
  events,
  getSession,
  openPage,
  setViewport,
  listTabs = () => [],
  openTab = async () => {},
  switchTab = () => {},
  closeTab = async () => {},
  moveTab = () => {},
  hasSavedTabs = async () => false,
  loadRestoredTab = async () => false,
  openFile = async () => '',
  showItem = () => {},
  maxTabs = 1,
  classifyUrl,
  refreshSessionTarget = async () => {},
  withNavigationPolicy = async (_session, _policy, run) => run(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  const previews = new Map()
  const editing = createBrowserPreviewEditing({ getEntry: threadId => previews.get(sessionKey(threadId)), getSession })

  function stateOf(entry) {
    const session = getSession({ threadId: entry.key })
    const viewport = session?.viewport || null
    return {
      threadId: entry.key,
      open: Boolean(session),
      url: pageAddress(session?.page),
      title: entry.title,
      loading: Boolean(session) && entry.loading,
      canGoBack: entry.history.index > 0,
      canGoForward: entry.history.index >= 0 && entry.history.index < entry.history.length - 1,
      viewport,
      preset: entry.fit ? BROWSER_VIEWPORT_FIT : matchBrowserViewportPreset(viewport || {}),
      agentSized: entry.agentSized === true,
      agentControl: session?.agentControl === true,
      error: entry.error,
      failed: isErrorPage(session?.page),
      recording: userTabRecordingState(session || entry.key),
      native: Boolean(panelNativeHost(session)),
      pdf: session?.native?.showsPdf?.() === true,
      // The tab in use shows the title the pane already tracks for its page.
      tabs: session ? listTabs(session).map((tab) => {
        const icon = session.native?.favicon?.(tab.url) || null
        const title = (tab.active && entry.title) || tab.title
          // A file without a title of its own, such as a PDF, goes by its name, not by its private address.
          || path.basename(browserFileOfUrl(tab.url)?.path || '')
        const named = { ...tab, title }
        return icon ? { ...named, favicon: icon.data, faviconDark: icon.dark === true } : named
      }) : [],
      maxTabs,
      ...browserPreviewRequestsState(session),
    }
  }

  function emitState(entry) {
    if (previews.get(entry.key) === entry) send(entry.sender, 'browser-preview:state', stateOf(entry))
  }

  function frameLimit(entry) {
    const scale = Math.max(1, finite(entry.display.scale, 1))
    const width = Math.round(finite(entry.display.width) * scale)
    const height = Math.round(finite(entry.display.height) * scale)
    return width > 0 && height > 0
      ? { width: Math.min(width, MAX_BROWSER_VIEWPORT_SIZE), height: Math.min(height, MAX_BROWSER_VIEWPORT_SIZE) }
      : DEFAULT_FRAME_LIMIT
  }

  // A native page fits the box the pane gives it, in the window's own pixels. Until the pane
  // has a size there is nothing to fit.
  function fitSize(entry, session = getSession({ threadId: entry.key })) {
    const size = session?.native ? session.native.size() : entry.display
    if (!(finite(size?.width) > 0 && finite(size?.height) > 0)) return null
    return session?.native
      ? { width: Math.max(1, Math.round(size.width)), height: Math.max(1, Math.round(size.height)) }
      : clampBrowserViewportSize({ width: size.width, height: size.height })
  }

  function deliverFrame(entry, payload) {
    entry.inFlight = true
    entry.sentAt = Date.now()
    send(entry.sender, 'browser-preview:frame', payload)
  }

  function handleFrame(entry, binding, frame) {
    binding.cdp.send('Page.screencastFrameAck', { sessionId: frame?.sessionId }).catch(() => {})
    if (entry.binding !== binding || entry.paused) return
    refreshTitleSoon(entry, binding)
    const payload = {
      threadId: entry.key,
      data: String(frame?.data || ''),
      width: finite(frame?.metadata?.deviceWidth),
      height: finite(frame?.metadata?.deviceHeight),
    }
    // Only the newest frame waits while the pane draws one; a slow pane skips frames, never lags.
    if (entry.inFlight && Date.now() - entry.sentAt < FRAME_STALL_MS) {
      entry.pending = payload
      return
    }
    deliverFrame(entry, payload)
  }

  // A page can change its title without navigating (single-page apps); a new frame is the cue.
  function refreshTitleSoon(entry, binding) {
    const now = Date.now()
    if (now - entry.titleCheckedAt < TITLE_CHECK_MS) return
    entry.titleCheckedAt = now
    void Promise.resolve(binding.page.title()).then((title) => {
      if (entry.binding !== binding || String(title || '') === entry.title) return
      entry.title = String(title || '')
      emitState(entry)
    }).catch(() => {})
  }

  async function startScreencast(entry, binding) {
    entry.paused = entry.display.width <= 0 || entry.display.height <= 0
    if (entry.paused || entry.binding !== binding) return
    const limit = frameLimit(entry)
    entry.inFlight = false
    entry.pending = null
    await binding.cdp.send('Page.stopScreencast').catch(() => {})
    await binding.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: FRAME_QUALITY,
      maxWidth: limit.width,
      maxHeight: limit.height,
      everyNthFrame: 1,
    }).catch(() => {})
  }

  // A recording streams already, and a still page sends nothing new: show its newest picture.
  function showRecordedPicture(entry, session = getSession({ threadId: entry.key })) {
    const last = session?.recording?.page === session?.page ? session?.recording?.lastFrame : null
    if (last && !entry.paused) deliverFrame(entry, { threadId: entry.key, data: last.data.toString('base64'), width: last.viewportWidth, height: last.viewportHeight })
  }

  async function refreshPageState(entry, binding) {
    if (!binding || entry.binding !== binding) {
      emitState(entry)
      return
    }
    const [title, history] = await Promise.all([
      binding.page.title().catch(() => ''),
      binding.cdp.send('Page.getNavigationHistory').catch(() => null),
    ])
    if (entry.binding !== binding) return
    entry.title = String(title || '')
    entry.history = {
      index: finite(history?.currentIndex, -1),
      length: Array.isArray(history?.entries) ? history.entries.length : 0,
    }
    emitState(entry)
  }

  async function unbind(entry) {
    await editing.clear(entry.key)
    entry.surfaceRequest = null
    const binding = entry.binding
    if (!binding) return
    entry.binding = null
    binding.detach()
    const session = getSession({ threadId: entry.key })
    if (session?.native && session.page === binding.page) session.native.show('')
    // Cancel queued input first, then release any in-flight press on its original page.
    await entry.input.catch(() => {})
    await releasePreviewInput(entry, binding.page)
    await binding.cdp.send('Page.stopScreencast').catch(() => {})
    await binding.cdp.detach().catch(() => {})
  }

  async function release(entry) {
    entry.bindingPage = null
    entry.bindingReady = null
    await unbind(entry)
  }

  // One page binding at a time: the session's 'page' event and an open() can both ask for it.
  function bind(entry, session) {
    const page = session?.page
    if (!page || page.isClosed?.()) return Promise.resolve()
    if (entry.bindingPage === page && entry.bindingReady) return entry.bindingReady
    entry.bindingPage = page
    entry.bindingReady = connect(entry, session, page).catch(() => {})
    return entry.bindingReady
  }

  async function connect(entry, session, page) {
    await unbind(entry)
    // Before any question to the page, which answers late while the agent works on it.
    showRecordedPicture(entry, session)
    const cdp = await session.context.newCDPSession(page)
    if (entry.bindingPage !== page || previews.get(entry.key) !== entry) {
      await cdp.detach().catch(() => {})
      return
    }
    const binding = { page, cdp, mainFrameId: '', detach: () => {} }
    entry.binding = binding
    entry.title = ''
    entry.history = { index: -1, length: 0 }
    const native = session.native || null
    const onFrame = (frame) => handleFrame(entry, binding, frame)
    const onStarted = ({ frameId } = {}) => {
      if (frameId !== binding.mainFrameId || entry.loading) return
      entry.loading = true
      emitState(entry)
    }
    const onStopped = ({ frameId } = {}) => {
      if (frameId !== binding.mainFrameId) return
      entry.loading = false
      void refreshPageState(entry, binding)
    }
    // A page that fails to load (its server stopped, a reload of its own) shows the browser's blank error
    // page; the pane says why. A later load that commits clears what this set.
    const onRequestFailed = (request) => {
      if (entry.binding !== binding || !request?.isNavigationRequest?.() || request.frame?.() !== page.mainFrame()) return
      const reason = String(request.failure?.()?.errorText || '').trim()
      if (!reason || reason === 'net::ERR_ABORTED') return
      // A load the navigation policy blocked says so in its own words.
      const url = String(request.url?.() || '')
      const block = session.lastNavigationBlock
      entry.error = (block?.url === url && String(block.reason || '')) || `${reason} at ${url}`.trim()
      entry.navigationError = entry.error
      emitState(entry)
      const server = unreachableLocalServer(entry.error)
      const failure = entry.failure = {}
      entry.droppedLoads = server?.dropped ? (entry.droppedLoads || 0) + 1 : 0
      if (server && entry.droppedLoads <= DROPPED_LOAD_RETRIES) void reloadWhenServerReturns(server, {
        stillFailed: () => entry.binding === binding && entry.failure === failure && Boolean(entry.navigationError),
        reload: () => history({ threadId: entry.key, action: 'reload' }),
      }).catch(() => {})
    }
    const onNavigated = (frame) => {
      if (frame !== page.mainFrame()) return
      // Only the message a failed load set is cleared; another error stays until its own action clears it.
      if (entry.navigationError && !String(frame.url?.() || '').startsWith('chrome-error:')) {
        if (entry.error === entry.navigationError) entry.error = ''
        entry.navigationError = ''
        entry.droppedLoads = 0
      }
      void refreshPageState(entry, binding)
    }
    const onClose = () => {
      if (entry.binding !== binding) return
      // A closed new tab hands the session back to the page that opened it.
      if (session.page && session.page !== page && !session.page.isClosed?.()) return void bind(entry, session)
      void release(entry).then(() => emitState(entry))
    }
    cdp.on('Page.screencastFrame', onFrame)
    cdp.on('Page.frameStartedLoading', onStarted)
    cdp.on('Page.frameStoppedLoading', onStopped)
    page.on('framenavigated', onNavigated)
    page.on('requestfailed', onRequestFailed)
    page.on('close', onClose)
    binding.detach = () => {
      cdp.off?.('Page.screencastFrame', onFrame)
      cdp.off?.('Page.frameStartedLoading', onStarted)
      cdp.off?.('Page.frameStoppedLoading', onStopped)
      page.off?.('framenavigated', onNavigated)
      page.off?.('requestfailed', onRequestFailed)
      page.off?.('close', onClose)
    }
    const showNativePage = async () => {
      const info = await cdp.send('Target.getTargetInfo').catch(() => null)
      const targetId = String(info?.targetInfo?.targetId || '')
      if (entry.binding === binding) native.show(targetId)
      // A page's icon and whether it is a PDF are known only after it loaded.
      if (!entry.pageChangeOff && native.onPageChange) entry.pageChangeOff = native.onPageChange(() => emitState(entry))
      native.setFit(entry.fit)
    }
    // Shown before the page is asked anything: one that waits for the user's answer replies only after it.
    if (native) await showNativePage()
    emitState(entry)
    await cdp.send('Page.enable').catch(() => {})
    const tree = await cdp.send('Page.getFrameTree').catch(() => null)
    binding.mainFrameId = String(tree?.frameTree?.frame?.id || '')
    if (entry.fit) await applyViewport(entry, session, fitSize(entry, session))
    if (!panelNativeHost(session)) await startScreencast(entry, binding)
    await refreshPageState(entry, binding)
  }

  // A page that waits for an answer gets "No" when the user leaves it, or it could not move.
  async function leavingPage(session, run) {
    const { page } = session
    const requests = session.native?.requests
    if (!requests) return await run()
    const arrived = session.native.leavePage?.(pageTargetId(page))
    try { return await untilPageAsks(session, page, run()) } finally { arrived?.() }
  }

  /** The user goes elsewhere. A page with unsaved changes is left once they say so; other navigations need not wait for that. */
  async function navigateAsUser(session, policy, run) {
    const { page } = session
    for (;;) {
      await withNavigationPolicy(session, policy, () => leavingPage(session, run))
      const question = questionOnPage(session, page)
      if (question?.type !== 'leave') return
      await session.native.requests.until(() => !session.native.requests.questions().includes(question), 0)
      if (!question.accepted || question.goesOn || session.page !== page) return
    }
  }

  /** The user answers what the page asked, or a download. */
  function answerRequest({ threadId, ...answer } = {}) {
    const entry = requireEntry(threadId)
    answerBrowserPreviewRequest(getSession({ threadId: entry.key }), answer, { showItem })
    return stateOf(entry)
  }

  async function applyViewport(entry, session, size) {
    if (!size) return
    await setViewport(session, size, { source: 'preview', fit: entry.fit })
  }

  function requireEntry(threadId) {
    const entry = previews.get(sessionKey(threadId))
    if (!entry) throw new Error('The preview is not attached.')
    return entry
  }

  async function attach({ threadId, sender, display } = {}) {
    const key = sessionKey(threadId)
    const existing = previews.get(key)
    const agentSized = getSession({ threadId: key })?.agentSized === true
    const entry = existing && existing.sender === sender ? existing : {
      key,
      sender,
      binding: null,
      display: { width: 0, height: 0, scale: 1 },
      // Like a browser tab, the page takes the pane's size until a fixed size is chosen.
      fit: !agentSized,
      agentSized,
      desired: null,
      paused: false,
      bindingPage: null,
      bindingReady: null,
      title: '',
      titleCheckedAt: 0,
      loading: false,
      error: '',
      history: { index: -1, length: 0 },
      surface: { width: 0, height: 0 },
      inFlight: false,
      pending: null,
      sentAt: 0,
      settleTimer: null,
      input: Promise.resolve(),
      pressedKeys: new Set(),
      pressedButtons: new Set(),
      pendingMove: null,
    }
    if (existing && existing !== entry) await detach({ threadId: key })
    previews.set(key, entry)
    if (display) entry.display = { ...entry.display, ...display }
    entry.paused = entry.display.width <= 0 || entry.display.height <= 0
    if (!entry.watchingSender) {
      entry.watchingSender = true
      entry.destroyedHandler = () => {
        if (previews.get(key) === entry) void detach({ threadId: key })
      }
      entry.navigationHandler = (event, _url, isInPlace, isMainFrame) => {
        if ((event?.isMainFrame ?? isMainFrame) === true && (event?.isSameDocument ?? isInPlace) !== true) entry.destroyedHandler()
      }
      sender?.once?.('destroyed', entry.destroyedHandler)
      sender?.once?.('render-process-gone', entry.destroyedHandler)
      sender?.on?.('did-start-navigation', entry.navigationHandler)
    }
    let session = getSession({ threadId: key })
    // Tabs saved from the last run come back with the panel; only the tab in use loads.
    if (!session && await hasSavedTabs({ threadId: key }).catch(() => false)) session = await openSession(entry)
    if (session) {
      await bind(entry, session)
      await showRestoredTab(entry, session)
    }
    return stateOf(entry)
  }

  async function showRestoredTab(entry, session) {
    try {
      if (!(await loadRestoredTab(session))) return
    } catch (error) {
      entry.error = String(session.lastNavigationBlock?.reason || error?.message || error)
    }
    await refreshSessionTarget(session).catch(() => {})
    await refreshPageState(entry, entry.binding)
  }

  async function detach({ threadId } = {}) {
    const entry = previews.get(sessionKey(threadId))
    if (!entry) return { ok: true }
    previews.delete(entry.key)
    entry.pageChangeOff?.()
    clearTimer(entry.settleTimer)
    entry.sender?.removeListener?.('destroyed', entry.destroyedHandler)
    entry.sender?.removeListener?.('render-process-gone', entry.destroyedHandler)
    entry.sender?.removeListener?.('did-start-navigation', entry.navigationHandler)
    await getSession({ threadId: entry.key })?.native?.setSurface({ mode: 'hidden' }).catch(() => {})
    await release(entry)
    return { ok: true }
  }

  async function openSession(entry) {
    const preset = findBrowserViewportPreset(DEFAULT_BROWSER_VIEWPORT_PRESET)
    // A new session starts at the size picked before it opened, or at the desktop preset.
    const session = await openPage({ threadId: entry.key }, {
      headless: true,
      reveal: false,
      viewport: (entry.fit && fitSize(entry)) || entry.desired || { width: preset.width, height: preset.height },
    })
    await bind(entry, session)
    emitState(entry)
    return session
  }

  // The bar shows at once for a load the user asked for; the page's own stop event clears it.
  function markLoading(entry) {
    entry.loading = true
    emitState(entry)
  }

  /** A file the user picked, served from `root` in the tab in use. */
  async function openLocalFile({ threadId, root, relPath, single = false } = {}) {
    const entry = requireEntry(threadId)
    entry.error = ''
    const session = await openSession(entry)
    markLoading(entry)
    try {
      await openFile(session, root, relPath, { single })
    } catch (error) {
      entry.error = String(error?.message || error)
    }
    await refreshSessionTarget(session).catch(() => {})
    await refreshPageState(entry, entry.binding)
    return stateOf(entry)
  }

  /** The tab in use as a PNG, with its title for a file name; null when no page is open. */
  async function capture({ threadId } = {}) {
    const page = getSession({ threadId: sessionKey(threadId) })?.page
    if (!page || page.isClosed?.()) return null
    return { data: await page.screenshot({ type: 'png' }), title: await page.title().catch(() => '') }
  }

  async function open({ threadId, url } = {}) {
    const entry = requireEntry(threadId)
    entry.error = ''
    entry.droppedLoads = 0
    let parsed
    try {
      // Words that are not an address go to the search engine the user chose.
      const address = isBrowserSearchText(url) ? browserSearchUrl(url, browserUserSettings().searchEngine) : normalizeBrowserPreviewAddress(url)
      parsed = parseAndValidateHttpUrl(address)
    } catch (error) {
      entry.error = String(error?.message || error)
      emitState(entry)
      return stateOf(entry)
    }
    if (isUserBlockedSite(parsed.toString())) {
      entry.error = 'blocked_site'
      emitState(entry)
      return stateOf(entry)
    }
    const classified = await classifyUrl(parsed.toString()).catch(() => ({ targetClass: 'blocked' }))
    if (String(classified?.targetClass || 'blocked') === 'blocked') {
      entry.error = 'blocked_target'
      emitState(entry)
      return stateOf(entry)
    }
    const session = await openSession(entry)
    markLoading(entry)
    try {
      await setCacheForAddress(session, session.page, parsed.toString())
      await navigateAsUser(session, { ...USER_NAVIGATION_POLICY, targetUrl: parsed.toString() }, () => session.page.goto(parsed.toString(), {
        waitUntil: 'commit',
        timeout: NAVIGATION_TIMEOUT_MS,
      }))
    } catch (error) {
      // The driver's own call name means nothing to the user.
      entry.error = String(session.lastNavigationBlock?.reason || error?.message || error).replace(/^page\.\w+: /, '')
    }
    await refreshSessionTarget(session).catch(() => {})
    await refreshPageState(entry, entry.binding)
    return stateOf(entry)
  }

  async function history({ threadId, action } = {}) {
    const entry = requireEntry(threadId)
    const page = entry.binding?.page
    if (!page) return stateOf(entry)
    entry.error = ''
    const options = { waitUntil: 'commit', timeout: NAVIGATION_TIMEOUT_MS }
    const session = getSession({ threadId: entry.key })
    // History moves are the user's own, like a typed address.
    const asUser = (run) => (session ? navigateAsUser(session, USER_NAVIGATION_POLICY, run) : run())
    if (action === 'back') await asUser(() => page.goBack(options)).catch(() => null)
    else if (action === 'forward') await asUser(() => page.goForward(options)).catch(() => null)
    else if (action === 'reload') await asUser(() => page.reload(options)).catch(() => null)
    else if (action === 'stop') await entry.binding?.cdp.send('Page.stopLoading').catch(() => {})
    if (session) await refreshSessionTarget(session).catch(() => {})
    await refreshPageState(entry, entry.binding)
    return stateOf(entry)
  }

  /** The panel's tab row: a new blank tab, another tab, or closing one. */
  async function tab({ threadId, action, tabId, index } = {}) {
    const entry = requireEntry(threadId)
    const session = getSession({ threadId: entry.key })
    if (!session) return stateOf(entry)
    entry.error = ''
    if (action === 'new') await openTab(session)
    else if (action === 'switch') await switchTab(session, tabId)
    else if (action === 'close') await closeTab(session, tabId)
    else if (action === 'move') await moveTab(session, tabId, index)
    else throw new Error('browser_preview_tab_action')
    // The tab now in use may be one restored from the last run that has not loaded yet.
    const current = getSession({ threadId: entry.key })
    if (current) await showRestoredTab(entry, current)
    return stateOf(entry)
  }

  async function changeViewport({ threadId, preset, width, height } = {}) {
    const entry = requireEntry(threadId)
    const requested = String(preset || '').trim().toLowerCase()
    entry.fit = requested === BROWSER_VIEWPORT_FIT
    entry.agentSized = false
    const match = findBrowserViewportPreset(requested)
    const size = entry.fit ? fitSize(entry) : clampBrowserViewportSize(match || { width, height })
    entry.desired = entry.fit ? null : size
    const session = getSession({ threadId: entry.key })
    if (session) await applyViewport(entry, session, entry.fit ? fitSize(entry, session) : size)
    emitState(entry)
    return stateOf(entry)
  }

  function setDisplay({ threadId, width, height, scale } = {}) {
    const entry = previews.get(sessionKey(threadId))
    if (!entry) return
    entry.display = { width: finite(width), height: finite(height), scale: finite(scale, 1) || 1 }
    // A native page follows its surface instead; the stage size only feeds the stream.
    if (panelNativeHost(getSession({ threadId: entry.key }))) return
    const hidden = entry.display.width <= 0 || entry.display.height <= 0
    clearTimer(entry.settleTimer)
    if (hidden) {
      entry.paused = true
      void editing.clear(entry.key)
      void entry.binding?.cdp.send('Page.stopScreencast').catch(() => {})
      return
    }
    const resumed = entry.paused
    entry.paused = false
    if (resumed) showRecordedPicture(entry)
    entry.settleTimer = setTimer(async () => {
      entry.settleTimer = null
      const session = getSession({ threadId: entry.key })
      if (entry.fit && session) await applyViewport(entry, session, fitSize(entry)).catch(() => {})
      if (entry.binding) await startScreencast(entry, entry.binding)
    }, resumed ? 0 : DISPLAY_SETTLE_MS)
  }

  function scheduleFit(entry, delay) {
    clearTimer(entry.settleTimer)
    entry.settleTimer = setTimer(async () => {
      entry.settleTimer = null
      const session = getSession({ threadId: entry.key })
      if (entry.fit && session?.native) await applyViewport(entry, session, fitSize(entry, session)).catch(() => {})
    }, delay)
  }

  /**
   * Places a native page over the pane's page box (window pixels). 'covered' hides it under an
   * app overlay and answers with a still of the page, tagged with the request's generation.
   * 'capturing' answers with the still but leaves the page on screen; the pane sends 'covered'
   * once the still is drawn, so the page never leaves an empty box behind.
   */
  async function setSurface({ threadId, x, y, width, height, mode, generation } = {}) {
    const entry = previews.get(sessionKey(threadId))
    const native = entry && getSession({ threadId: entry.key })?.native
    if (!native) return
    const request = Symbol('surface')
    const binding = entry.binding
    entry.surfaceRequest = request
    const current = () => previews.get(entry.key) === entry && entry.surfaceRequest === request
      && entry.binding === binding && getSession({ threadId: entry.key })?.native === native
    const nextMode = SURFACE_MODES.has(mode) ? mode : 'hidden'
    const size = { width: Math.round(finite(width)), height: Math.round(finite(height)) }
    // Remove native input before capturing: a slow still must not cover an app approval.
    // Only a menu ('capturing') keeps the page on screen for its still.
    await native.setSurface({ x: finite(x), y: finite(y), ...size, mode: nextMode === 'capturing' ? 'live' : nextMode })
    if (!current()) return
    const resized = size.width > 0 && size.height > 0
      && (size.width !== entry.surface.width || size.height !== entry.surface.height)
    if (resized) {
      const first = entry.surface.width <= 0
      entry.surface = size
      if (entry.fit) scheduleFit(entry, first ? 0 : DISPLAY_SETTLE_MS)
    }
    if (nextMode === 'covered' || nextMode === 'capturing') {
      const still = await native.snapshot().catch(() => '')
      if (current()) send(entry.sender, 'browser-preview:snapshot', { threadId: entry.key, generation: finite(generation), data: still })
    }
  }

  /** Covers the page while the agent works in it, with the look the pane gives; without one the agent is done with it. */
  function setControl({ threadId, look } = {}) {
    const entry = previews.get(sessionKey(threadId))
    const session = entry && getSession({ threadId: entry.key })
    if (!session) return
    session.native?.setControl(look || null)
    if (look || !session.agentControl) return
    session.agentControl = false
    emitState(entry)
  }

  /** Moves keyboard focus into the shown native page. */
  function focusPage({ threadId } = {}) {
    const entry = previews.get(sessionKey(threadId))
    if (entry) getSession({ threadId: entry.key })?.native?.focus()
  }

  function ackFrame({ threadId } = {}) {
    const entry = previews.get(sessionKey(threadId))
    if (!entry) return
    entry.inFlight = false
    const next = entry.pending
    entry.pending = null
    if (next && entry.binding && !entry.paused) deliverFrame(entry, next)
  }

  function input({ threadId, event } = {}) {
    const entry = previews.get(sessionKey(threadId))
    if (!entry || !event || typeof event !== 'object') return
    // A native page takes the user's input itself.
    if (panelNativeHost(getSession({ threadId: entry.key }))) return
    if (event.type === 'mouse-move') {
      // Moves collapse into the latest one, so a fast pointer never queues behind the page.
      const queued = Boolean(entry.pendingMove)
      entry.pendingMove = { x: finite(event.x), y: finite(event.y) }
      if (queued) return
    }
    const binding = entry.binding
    entry.input = entry.input.then(() => {
      if (previews.get(entry.key) !== entry || entry.binding !== binding) return
      return applyPreviewInput(entry, event, getSession({ threadId: entry.key })?.viewport)
    }).catch(() => {})
  }

  events?.on?.('page', ({ key, session } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (entry) void bind(entry, session).catch(() => {})
  })
  // The recorded page has left the pane; its pictures take its place.
  events?.on?.('recording-started', ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (!entry) return
    emitState(entry)
    if (entry.binding) void startScreencast(entry, entry.binding)
  })
  // While recording the page kept its size; now it takes the size chosen in the panel.
  events?.on?.('recording-stopped', ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    const session = getSession({ threadId: key })
    if (!entry || !session) return
    emitState(entry)
    const size = entry.fit ? fitSize(entry, session) : entry.agentSized ? null : entry.desired
    void applyViewport(entry, session, size).catch(() => {})
  })
  for (const name of ['tabs', 'page-requests']) events?.on?.(name, ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (entry) emitState(entry)
  })
  // A page opened a tab whose number could not be saved, so the tab was not opened.
  events?.on?.('tabs-not-saved', ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (!entry) return
    entry.error = TABS_NOT_SAVED
    emitState(entry)
  })
  events?.on?.('navigation-blocked', ({ key, reason } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (!entry) return
    entry.error = String(reason || 'navigation_blocked')
    emitState(entry)
  })
  events?.on?.('closed', ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (!entry) return
    entry.loading = false
    entry.history = { index: -1, length: 0 }
    // A load error belonged to the page that just went away; the empty pane must not keep it.
    entry.error = ''
    entry.navigationError = ''
    void release(entry).then(() => emitState(entry))
  })
  events?.on?.('viewport-request', ({ key, source } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (!entry || source === 'preview') return
    entry.fit = false
    entry.agentSized = true
    clearTimer(entry.settleTimer)
    entry.settleTimer = null
    emitState(entry)
  })
  // The agent's set_viewport fit: the same choice as the pane's Fit, answered with whether the
  // pane is showing. Not with a size: a native page's surface still has the old preset's box
  // until the pane sends the new one.
  events?.on?.('viewport-fit-request', (request = {}) => {
    const entry = previews.get(sessionKey(request.key))
    if (!entry) return
    request.done = changeViewport({ threadId: entry.key, preset: BROWSER_VIEWPORT_FIT }).then(() => Boolean(fitSize(entry)))
  })
  events?.on?.('viewport', ({ key, source } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (!entry) return
    if (source !== 'preview') {
      entry.fit = false
      entry.agentSized = true
      getSession({ threadId: entry.key })?.native?.setFit(false)
    }
    emitState(entry)
  })
  events?.on?.('focus-address', ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (entry) send(entry.sender, 'browser-preview:focus-address', { threadId: entry.key })
  })
  events?.on?.('stop-turn', ({ key } = {}) => {
    const entry = previews.get(sessionKey(key))
    if (entry) send(entry.sender, 'browser-preview:stop-turn', { threadId: entry.key })
  })
  events?.on?.('show', ({ key } = {}) => broadcast('browser-preview:show', { threadId: sessionKey(key) }))

  /** After browsing data is deleted: each preview reads its emptied history again. */
  async function refreshAll() {
    await Promise.all(Array.from(previews.values()).map((entry) => refreshPageState(entry, entry.binding).catch(() => {})))
  }

  return { answerRequest, refreshAll, attach, detach, open, openLocalFile, capture, history, tab, changeViewport, setDisplay, setSurface, setControl, focusPage, ackFrame, input,
    editContext: editing.context, edit: editing.edit,
    isOwnedBy: (threadId, sender) => previews.get(sessionKey(threadId))?.sender === sender,
    stateFor: (threadId) => {
    const entry = previews.get(sessionKey(threadId))
    return entry ? stateOf(entry) : null
  } }
}
