import { stripVTControlCharacters } from 'node:util'
import { createBrowserSession, ensureBrowserRecordingRuntime } from './browser-session-runtime.mjs'
import { setCacheForAddress } from './browser-local-cache.mjs'
import { browserUserSettings, savedBrowserPartitionName } from './browser-user-settings.mjs'
import { ensureBrowserEgressProxy } from './browser-egress-proxy.mjs'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import { clampBrowserViewportSize } from '../../common/browser-viewports.mjs'
import {
  allowMainFrameNavigation,
  allowSubresourceRequest,
  fileGrantPageGuard,
  filePageMayLoad,
  isUserBlockedSite,
  buildBrowserNavigationPolicy,
  classifyUrl,
  evaluateBrowserNavigationRequestPolicy,
  refreshSessionTarget,
  withSessionNavigationPolicy,
} from './browser-tool-policy.mjs'
import { createBrowserActionHandlers } from './browser-tool-actions.mjs'
import {
  attachBrowserDiagnosticsToContext,
  attachBrowserDiagnosticsToPage,
  clearBrowserDiagnostics,
  createBrowserDiagnostics,
} from './browser-tool-diagnostics.mjs'
import {
  TAB_LIMIT_NOTICE,
  activateSessionTab,
  addNewPage,
  addSessionTab,
  canOpenSessionTab,
  findSessionTab,
  listSessionTabs,
  moveSessionTab,
  openSessionTab,
  pendingTabOf,
  removeSessionTab,
  reserveTabIds,
  restoreSessionTabs,
  snapshotSessionTabs,
  sessionTabs,
  tabIdOf,
  tabsNotSavedError,
  TABS_NOT_SAVED_START_NOTICE,
  watchSessionTabs,
  notePageSource,
  pageSourceReceipt,
  withSessionPageNotice,
  withSessionPageSource,
} from './browser-tool-tabs.mjs'
import { browserUserAgentFor } from './browser-user-agent.mjs'
import {
  browserFileAddress,
  browserFileOfUrl,
  classifyBrowserFileUrl,
  closeBrowserFileServer,
  grantBrowserFiles,
  onBrowserFilesChanged,
  resolveBrowserFile,
  revokeBrowserFiles,
} from './browser-file-server.mjs'
import { browserScreenshotDir } from './browser-capture-dir.mjs'
import { stopSessionRecording } from './browser-tool-recording.mjs'
import { browserActionInputError, browserInputError, selectorRequired } from './browser-element-approval.mjs'
import { isPdfPage, withPdfNote } from './browser-tool-pdf.mjs'
import { createBrowserTabActions, withNamedTab, normalizeBrowserActionArguments } from './browser-tab-actions.mjs'
import { PAGE_REQUEST_ACTIONS, assertPageNotAsking, createPageRequestActions, requestedPageAnswer, runWithPageRequests, trackPageTargets } from './browser-tool-requests.mjs'
import { decideBrowserActionApproval } from './browser-tool-approval-decision.mjs'
import { clearRecordingBrowserData, recordSessionOrigin } from './browser-recording-data.mjs'

export { evaluateBrowserNavigationRequestPolicy } from './browser-tool-policy.mjs'

const VIEWPORT_WIDTH = 1920
const VIEWPORT_HEIGHT = 1080
const NAVIGATION_TIMEOUT_MS = 30_000
const JS_EXECUTION_TIMEOUT_MS = 10_000
const ELEMENT_TIMEOUT_MS = 5_000
const MAX_TEXT_CHARS = 12_000
const SCREENSHOT_JPEG_QUALITY = 80

const browserSessions = new Map()
const viewportChanges = new WeakMap()
let nativeHostFactory = null

/**
 * The app registers the native preview host here. Sessions then render in the preview pane
 * itself, drawn by Chromium; without it (tests) the browser runs headless.
 */
export function registerNativeBrowserHost(factory) {
  nativeHostFactory = typeof factory === 'function' ? factory : null
}

/**
 * Lifecycle of the per-thread sessions, for the website preview: 'page' when a session gets a
 * page or another tab comes into use, 'tabs' when its tabs or their titles change, 'viewport'
 * when its size changes, 'show' when a visible browser starts, 'focus-address'
 * when the user leaves a native page for the address bar, and 'closed'. "Visible" means shown
 * in ADDOM's preview pane.
 */
export const browserToolSessionEvents = new EventEmitter()
browserToolSessionEvents.setMaxListeners(50)

function emitSessionEvent(name, payload) {
  try {
    browserToolSessionEvents.emit(name, payload)
  } catch {
    // A preview listener must never break the browser tool.
  }
}

function normalizeThreadId(value = '') {
  const raw = String(value || '').trim()
  return raw || 'global'
}

function getSessionKey(options = {}) {
  return normalizeThreadId(options?.threadId)
}

async function ensureDirectory(dirPath = '') {
  const target = String(dirPath || '').trim()
  if (!target) return ''
  await fs.mkdir(target, { recursive: true })
  return target
}

function getScreenshotDir() {
  return browserScreenshotDir()
}

function clipText(text = '', limit = MAX_TEXT_CHARS, suffix = '[Content truncated - exceeded 12,000 character limit]') {
  const content = String(text || '').trim()
  if (!content) return '(empty)'
  if (content.length <= limit) return content
  return `${content.slice(0, limit)}\n\n${suffix}`
}

function newSessionState(fields = {}) {
  return {
    browser: null,
    context: null,
    page: null,
    native: null,
    isRecording: false,
    recording: null,
    currentPageUrl: 'about:blank',
    targetClass: 'none',
    targetOrigin: 'about:blank',
    targetHost: '',
    resolvedAddresses: [],
    targetReason: 'about_blank',
    navigationPolicy: null,
    lastNavigationBlock: null,
    lastSubresourceBlock: null,
    approvedPrivateOrigins: new Map(),
    diagnostics: createBrowserDiagnostics(),
    ...fields,
  }
}

// Each thread's tabs are saved in the profile as they change, so they come back after a restart
// or a crash. Set once by the app; without it (tests, smoke runs) nothing is saved.
let tabStore = null

export function configureBrowserTabStore(store) {
  tabStore = store || null
}

// A file tab is saved as its file, never its address: the token is a secret and ends with the
// session. Any other file-server address is left out.
export function describeSavedAddress(url) {
  const file = browserFileOfUrl(url)
  if (file) return { file }
  return classifyBrowserFileUrl(url) ? { drop: true } : null
}

function saveSessionTabs(session) {
  if (!tabStore || !session?.key || browserSessions.get(session.key) !== session) return
  const snapshot = snapshotSessionTabs(session, describeSavedAddress)
  // Blank tabs alone are not worth bringing back; the thread's last tab number still is.
  const worthKeeping = snapshot.tabs.some((tab) => tab.url || tab.file)
  void tabStore.set(session.key, worthKeeping ? snapshot : { nextTabId: snapshot.nextTabId, tabs: [] }).catch(() => {})
}

/** True when the thread has tabs saved from an earlier run and no browser yet. */
export async function hasSavedBrowserTabs(options = {}) {
  if (!tabStore) return false
  const saved = await tabStore.get(getSessionKey(options)).catch(() => null)
  return Boolean(saved?.tabs?.length)
}

/** The thread is deleted: its saved tabs and tab numbers go with it. */
export async function forgetBrowserThread(options = {}) {
  await tabStore?.drop(getSessionKey(options)).catch(() => {})
}

/** The thread's tab numbering epoch: the same across restarts while its tab numbers carry on. */
export function getBrowserTabEpoch(options = {}) {
  return browserSessions.get(getSessionKey(options))?.tabEpoch || ''
}

// Throws tabsNotSavedError() when the thread's epoch or first tab number cannot be saved.
async function restoreSavedTabs(session) {
  session.tabEpoch = tabStore ? await tabStore.epoch(session.key).catch(() => '') : randomUUID()
  if (!session.tabEpoch) throw tabsNotSavedError(TABS_NOT_SAVED_START_NOTICE)
  const saved = tabStore ? await tabStore.get(session.key).catch(() => null) : null
  // From here every new tab number is saved before it is handed out (the first page's included).
  const reserveNumbers = () => {
    if (!tabStore) return
    const store = tabStore
    session.reserveTabIds = (upTo) => store.reserve(session.key, upTo)
    if (!reserveTabIds(session)) throw tabsNotSavedError(TABS_NOT_SAVED_START_NOTICE)
  }
  if (!saved) return reserveNumbers()
  const restored = await restoreSessionTabs(session, saved, {
    firstPage: session.page,
    newPage: async () => {
      const page = await session.context.newPage()
      attachBrowserDiagnosticsToPage(session, page)
      if (session.viewport) await page.setViewportSize(session.viewport).catch(() => {})
      return page
    },
  })
  reserveNumbers()
  if (!restored) return
  session.pageNotice = `Restored ${sessionTabs(session).length} tabs from the last run; list_tabs shows them. A restored tab loads when the user picks it; to load one yourself, switch_tab to it, then navigate to its address or open_file its file.`
}

/**
 * The user shows a restored tab: its saved page loads now, as if the user had typed its address,
 * so the same rules apply as to any address the user opens. A file tab is granted again.
 */
export async function loadRestoredBrowserTab(session) {
  const page = session?.page
  const saved = page && !page.isClosed?.() ? pendingTabOf(page) : null
  if (!saved) return false
  if (saved.file) {
    await openBrowserFile(session, saved.file.root, saved.file.path, { single: saved.file.single })
  } else if (saved.url) {
    await setCacheForAddress(session, page, saved.url)
    await withSessionNavigationPolicy(session, { targetClass: 'user_preview', targetUrl: saved.url }, async () => {
      await page.goto(saved.url, { waitUntil: 'commit', timeout: NAVIGATION_TIMEOUT_MS })
    })
    await refreshSessionTarget(session)
  }
  return true
}

function restoredTabHint(session) {
  const saved = pendingTabOf(session?.page)
  if (!saved) return ''
  const how = saved.file ? `open_file ${saved.file.path}` : saved.url ? `navigate to ${saved.url}` : 'navigate to a page'
  return `\nTab ${tabIdOf(session.page)} is restored from the last run but not loaded yet; ${how} to load it.`
}

function watchContextPages(session, context) {
  attachBrowserDiagnosticsToContext(session, context)
  const hooks = {
    isActive: (current) => browserSessions.get(current.key) === current,
    onPageChanged: (current) => {
      void refreshSessionTarget(current).catch(() => {})
      emitSessionEvent('page', { key: current.key, session: current })
      saveSessionTabs(current)
    },
    onTabsChanged: (current) => {
      emitSessionEvent('tabs', { key: current.key })
      saveSessionTabs(current)
    },
    onTabsNotSaved: (current) => emitSessionEvent('tabs-not-saved', { key: current.key }),
    onFrameNavigated: (current, frame) => recordSessionOrigin(current, frame?.url?.()),
  }
  watchSessionTabs(session, context, hooks)
}

// A browser that ended without being closed keeps its tabs for the next start.
async function endLostSession(session) {
  if (!session.key || browserSessions.get(session.key) !== session) return
  saveSessionTabs(session)
  await closeSession(session.key, { forget: false })
  await tabStore?.flush().catch(() => {})
}

// The native host checks every top-level load itself, popups and redirects included, before
// the request leaves; Playwright's per-request route is not needed on top of it.
async function createNativeBrowserSession(engine, options = {}) {
  const viewport = clampBrowserViewportSize(options.viewport) || { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT }
  const session = newSessionState({ viewport })
  const egress = await ensureBrowserEgressProxy()
  const host = await nativeHostFactory({
    viewport,
    proxyServer: egress.proxyServer,
    savedPartition: browserUserSettings().keepCookies === 'always' ? savedBrowserPartitionName(options.sessionKey) : '',
    userAgent: browserUserAgentFor(process.versions.chrome),
    allowNavigation: (url, fromUrl) => allowMainFrameNavigation(session, url, fromUrl),
    allowSubresource: (url, fromUrl) => allowSubresourceRequest(session, url, fromUrl),
    allowPopup: (fromUrl, url) => filePageMayLoad(fromUrl, url) && !isUserBlockedSite(url),
    isFilePage: (url) => Boolean(classifyBrowserFileUrl(url)),
    onFocusAddress: () => emitSessionEvent('focus-address', { key: session.key }),
    // At the tab limit a link meant for a new tab opens in the current one instead.
    canOpenPage: () => canOpenSessionTab(session),
    onPageLimit: () => { session.pageNotice = TAB_LIMIT_NOTICE },
    onPageRequests: () => emitSessionEvent('page-requests', { key: session.key }),
    onStop: () => emitSessionEvent('stop-turn', { key: session.key }),
    onAnnotation: (annotation) => emitSessionEvent('annotation', { key: session.key, annotation }),
    onHostWindowClosed: () => endLostSession(session),
    // Otherwise its last page would stay drawn over the panel, with nothing left to hide it.
    onConnectionLost: () => { void endLostSession(session).catch(() => {}) },
  })
  try {
    session.native = host
    // The panel covers the page from the agent's first input until its turn ends.
    session.noteAgentInput = () => {
      if (session.agentControl) return
      session.agentControl = true
      emitSessionEvent('tabs', { key: session.key })
    }
    // A page that moved itself or was linked away is refused with no operation waiting; the panel says why.
    session.onNavigationBlock = (block) => emitSessionEvent('navigation-blocked', { key: session.key, reason: block?.reason || 'navigation_blocked' })
    session.browser = await engine.connectOverCDP(host.endpoint, { isLocal: true })
    session.context = session.browser.contexts()[0]
    trackPageTargets(session.context)
    await session.context.addInitScript(fileGrantPageGuard)
    watchContextPages(session, session.context)
    session.page = session.context.pages()[0] || await session.context.newPage()
    addSessionTab(session, session.page)
    attachBrowserDiagnosticsToPage(session, session.page)
    await session.page.setViewportSize(viewport)
    await refreshSessionTarget(session)
    return session
  } catch (error) {
    await session.browser?.close().catch(() => {})
    await host.dispose().catch(() => {})
    throw error
  }
}

const sessionStarts = new Map()

// The panel and the agent can both ask for a thread's browser at once; they share one.
async function ensureSession(options = {}, createOptions = {}) {
  const key = getSessionKey(options)
  while (sessionStarts.has(key)) await sessionStarts.get(key).catch(() => {})
  const start = openOrReuseSession(key, options, createOptions)
  sessionStarts.set(key, start)
  try {
    return await start
  } finally {
    if (sessionStarts.get(key) === start) sessionStarts.delete(key)
  }
}

async function openOrReuseSession(key, options, createOptions) {
  const existing = browserSessions.get(key)
  if (existing?.browser?.isConnected?.() && existing?.page && !existing.page.isClosed()) {
    await refreshSessionTarget(existing)
    return existing
  }
  // A closed last page or disconnected client still owns a host and parking window.
  // Release them before replacing the map entry, while shutdown can still find them.
  if (browserSessions.get(key)) await closeSession(key, { forget: false })

  const session = await createBrowserSession({
    projectRoot: createOptions.projectRoot || options.projectRoot,
    viewport: createOptions.viewport,
    userDataPath: createOptions.userDataPath || options.userDataPath,
    browserRoot: createOptions.browserRoot || options.browserRoot,
    resourcesPath: createOptions.resourcesPath || options.resourcesPath,
    allowSystemBrowserFallback: createOptions.allowSystemBrowserFallback !== false,
    onRuntimeInstall: createOptions.onRuntimeInstall || options.onRuntimeInstall,
    sessionKey: key,
  }, { nativeHostFactory, createNativeBrowserSession, newSessionState, watchContextPages,
    defaultViewport: { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT } })
  session.key = key
  browserSessions.set(key, session)
  try {
    await restoreSavedTabs(session)
  } catch (error) {
    // No browser runs on tab numbers that were never saved.
    await closeSession(key, { forget: false })
    throw error
  }
  emitSessionEvent('page', { key, session })
  if (createOptions.headless !== true && createOptions.reveal !== false) emitSessionEvent('show', { key })
  return session
}

async function ensureSessionPage(options = {}, createOptions = {}) {
  const session = await ensureSession(options, createOptions)
  if (!session.page || session.page.isClosed()) {
    const page = await session.context.newPage()
    await addNewPage(session, page)
    session.page = page
    attachBrowserDiagnosticsToPage(session, session.page)
    if (session.viewport) await session.page.setViewportSize(session.viewport).catch(() => {})
    emitSessionEvent('page', { key: session.key, session })
  }
  await refreshSessionTarget(session)
  notePageSource(options.pageSource, session.page)
  return session
}

/** The live session for a thread, without starting one. */
export function getBrowserToolSession(options = {}) {
  const session = browserSessions.get(getSessionKey(options))
  if (!session?.browser?.isConnected?.() || !session.page || session.page.isClosed()) return null
  return session
}

/** Starts or reuses the thread's session and page; the preview opens pages through this. */
export async function openBrowserToolPage(options = {}, createOptions = {}) {
  return await ensureSessionPage(options, createOptions)
}

/** The thread's tabs in order, with the one in use marked. */
export function listBrowserToolTabs(session) {
  return listSessionTabs(session)
}

// Notes for the agent when the user changes tabs in the panel; model-facing, so English.
function userTabNotice(verb, page) {
  return `The user ${verb} tab ${tabIdOf(page)}; browser actions now use it.`
}

/** The user's new tab button: a blank tab that comes into use. */
export async function openBrowserToolTab(session) {
  const page = await openSessionTab(session)
  session.pageNotice = userTabNotice('opened', page)
  return page
}

/** The user drags a tab, or moves it with the keyboard, to another place in the row. */
export function moveBrowserToolTab(session, id, toIndex) {
  return moveSessionTab(session, id, toIndex)
}

/** The user picks a tab in the panel. */
export function switchBrowserToolTab(session, id) {
  const page = findSessionTab(session, id)
  if (page !== session.page) activateSessionTab(session, page, userTabNotice('switched to', page))
}

// Frames that cannot see their top page learn which origins are file grants before any loads.
async function guardGrantFrames(session, origin) {
  if (!origin || !session.context) return
  if (!session.guardedGrantOrigins) session.guardedGrantOrigins = new Set()
  if (session.guardedGrantOrigins.has(origin)) return
  await session.context.addInitScript(fileGrantPageGuard, [origin])
  session.guardedGrantOrigins.add(origin)
}

/**
 * Opens a file from `root` in the tab in use, served at a secret local address that lasts as long
 * as the session. Its links may move among the files of the same folder only.
 */
export async function openBrowserFile(session, root, requested, { single = false, page = session.page } = {}) {
  const relPath = await resolveBrowserFile(root, requested)
  const grant = await grantBrowserFiles(session.key, root, single ? { only: relPath } : {})
  await guardGrantFrames(session, grant.origin)
  const url = browserFileAddress(grant, relPath)
  const policy = buildBrowserNavigationPolicy({ targetClass: 'project_file', targetOrigin: new URL(url).origin, fileToken: grant.token })
  await withSessionNavigationPolicy(session, policy, async () => {
    await page.goto(url, { waitUntil: 'load', timeout: NAVIGATION_TIMEOUT_MS })
  })
  await refreshSessionTarget(session)
  return url
}

// A page reloads when a file it loaded from an opened folder changes, so a mockup the agent
// edits shows the new version by itself.
onBrowserFilesChanged(({ key, token }) => {
  const session = browserSessions.get(key)
  for (const page of session ? sessionTabs(session) : []) {
    if (classifyBrowserFileUrl(page.url())?.token === token) void page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {})
  }
})

/** Closes a tab; closing the last one closes the browser. */
export async function closeBrowserToolTab(session, id, { source = 'user' } = {}) {
  const page = findSessionTab(session, id)
  if (sessionTabs(session).length <= 1) {
    await closeSession(session.key)
    return { closedBrowser: true }
  }
  const recorded = session.recording?.page === page ? await stopSessionRecording(session).catch(() => '') : ''
  await page.close()
  // The tab in use hands over now, even when the page's 'close' event comes after close() returns.
  removeSessionTab(session, page)
  if (source === 'user') session.pageNotice = `The user closed tab ${tabIdOf(page)}; browser actions now use tab ${tabIdOf(session.page)}.`
  if (recorded) {
    session.pageNotice = `${session.pageNotice ? `${session.pageNotice}\n` : ''}That tab was being recorded. The recording stopped; its video is ${recorded}`
    emitSessionEvent('recording-stopped', { key: session.key })
  }
  return { closedBrowser: false }
}

function recordingSizeNotice(session) {
  return `The page keeps ${session.viewport.width}x${session.viewport.height} while it is being recorded. Call stop_recording first; set_viewport before start_recording chooses the size of the video.`
}

/** Resizes the thread's page. The preview and the browser tool's set_viewport share it. */
export async function setBrowserToolViewport(session, size = {}, { source = 'agent', fit = false } = {}) {
  const nativeFit = source === 'preview' && fit === true && Boolean(session?.native)
  const next = nativeFit && Number(size.width) > 0 && Number(size.height) > 0
    && Number.isFinite(Number(size.width)) && Number.isFinite(Number(size.height))
    ? { width: Math.max(1, Math.round(size.width)), height: Math.max(1, Math.round(size.height)) }
    : clampBrowserViewportSize(size)
  if (!next) throw new Error('A viewport needs a width and a height.')
  if (!session?.page || session.page.isClosed()) throw new Error('The browser has no open page.')
  // The panel's own size waits: it asks again when the recording stops.
  if (session.isRecording) {
    if (source === 'preview') return session.viewport
    throw new Error(recordingSizeNotice(session))
  }
  const previous = viewportChanges.get(session)
  const change = {}
  viewportChanges.set(session, change)
  // The panel may open only later; it starts from this instead of its own size.
  session.agentSized = source !== 'preview'
  emitSessionEvent('viewport-request', { key: session.key, viewport: next, source })
  // Queue native mode and Playwright size together. An older Fit sync must neither finish
  // after a newer agent request nor publish stale metadata while that request is pending.
  change.pending = (previous?.pending || Promise.resolve()).catch(() => {}).then(async () => {
    if (viewportChanges.get(session) !== change) return next
    await session.native?.setFit(nativeFit === true)
    if (viewportChanges.get(session) !== change) return next
    await session.page.setViewportSize(next)
    if (viewportChanges.get(session) !== change) return next
    session.viewport = next
    session.viewportFit = source === 'preview' && fit === true
    emitSessionEvent('viewport', { key: session.key, viewport: next, source })
    return next
  })
  return await change.pending
}

/**
 * Gives the page back to the browser panel's size, as the panel's own Fit does. Only the panel
 * knows that size, so it answers the request; true when the panel is showing. A panel that
 * opens later starts in Fit.
 */
export async function fitBrowserToolViewport(session) {
  if (session?.isRecording) throw new Error(recordingSizeNotice(session))
  const request = { key: session?.key, done: null }
  emitSessionEvent('viewport-fit-request', request)
  return request.done ? Boolean(await request.done) : false
}

async function getExistingSession(options = {}) {
  const key = getSessionKey(options)
  const session = browserSessions.get(key)
  if (!session?.browser?.isConnected?.()) return null
  if (session.page?.isClosed?.()) return null
  await refreshSessionTarget(session)
  return session
}

/**
 * Ends a thread's browser. Unless `forget` is false (the app quitting, a broken browser being
 * replaced) its saved tabs go too: the user or agent closed it.
 */
async function closeSession(sessionKey = '', { forget = true } = {}) {
  const key = normalizeThreadId(sessionKey)
  if (forget) await tabStore?.forget(key).catch(() => {})
  const session = browserSessions.get(key)
  if (!session) return null
  browserSessions.delete(key)
  revokeBrowserFiles(key)

  let videoPath = null
  // A page waiting for an answer could not close its recording.
  session.native?.requests?.dispose()
  try {
    videoPath = await stopSessionRecording(session).catch(() => '') || null
    if (session.browser) {
      await session.browser.close().catch(() => {})
    }
    if (session.native) await session.native.dispose().catch(() => {})
  } finally {
    clearBrowserDiagnostics(session)
    session.browser = null
    session.context = null
    session.native = null
    session.page = null
    emitSessionEvent('closed', { key })
  }

  return videoPath
}

// A browser still starting is not in browserSessions yet: closing waits for it, so it does not start after.
async function settleSessionStart(key) {
  while (sessionStarts.has(key)) await sessionStarts.get(key).catch(() => {})
}

export async function closeBrowserTool(options = {}) {
  const key = getSessionKey(options)
  await settleSessionStart(key)
  return await closeSession(key)
}

/** Deletes cookies, site data, cache and page history in every open browser; the pages stay open. */
export async function clearOpenBrowserData() {
  // Wait for sessions still starting so none slip past the deletion pass.
  await Promise.all(Array.from(sessionStarts.keys(), settleSessionStart))
  // A failure reaches the caller, so the user is not told the data went when it did not.
  await Promise.all(Array.from(browserSessions.values(), (session) => (
    session.native ? session.native.clearData() : clearRecordingBrowserData(session)
  )))
}

/** Ends every browser; `keepTabs` when the app quits, so each thread's tabs come back next time. */
export async function closeAllBrowserTools({ keepTabs = false } = {}) {
  await Promise.all(Array.from(sessionStarts.keys()).map(settleSessionStart))
  const keys = Array.from(browserSessions.keys())
  await Promise.all(keys.map((key) => closeSession(key, { forget: !keepTabs })))
  await closeBrowserFileServer()
  // Every browser is closed and every tab number saved: the reservations can go.
  await tabStore?.settle().catch(() => {})
}

async function buildContextFromUrl(rawUrl = '') {
  return await classifyUrl(rawUrl)
}

export async function resolveBrowserActionApprovalContext(toolInput = {}, options = {}) {
  toolInput = normalizeBrowserActionArguments(toolInput).input
  const action = String(toolInput?.action || '').trim().toLowerCase()
  if (!action) {
    throw new Error('action is required for browser_action approval.')
  }
  const inputError = browserActionInputError(toolInput)
  if (inputError) throw browserInputError(inputError)

  // Stopping a recording only ends one the user already allowed, so it asks nothing.
  if (['launch', 'close', 'set_viewport', 'emulate', 'list_tabs', 'new_tab', 'switch_tab', 'close_tab', 'open_file', 'stop_recording'].includes(action)) {
    return {
      action,
      targetClass: 'none',
      targetOrigin: ['close', 'close_tab', 'stop_recording'].includes(action) ? '' : 'about:blank',
      targetHost: '',
      resolvedAddresses: [],
      approvalClass: '',
      policyDecision: 'approve',
      hints: [],
      reason: action,
    }
  }

  if (action === 'start_recording') {
    const session = await getExistingSession(options)
    return {
      action,
      targetClass: String(session?.targetClass || 'none') || 'none',
      targetOrigin: String(session?.targetOrigin || '') || 'about:blank',
      targetHost: String(session?.targetHost || ''),
      resolvedAddresses: Array.isArray(session?.resolvedAddresses) ? session.resolvedAddresses : [],
      approvalClass: 'browser_recording',
      policyDecision: 'prompt',
      hints: ['Video recording captures the visible browser session until recording is stopped or the browser closes.'],
      reason: 'browser_recording',
    }
  }

  let context = null, session = null, activePage = null, pageRequest = null
  if (action === 'navigate') {
    context = await buildContextFromUrl(String(toolInput?.url || '').trim())
  } else {
    session = await getExistingSession(options)
    activePage = session && toolInput?.tab !== undefined ? findSessionTab(session, toolInput.tab) : session?.page || null
    if (PAGE_REQUEST_ACTIONS.has(action)) pageRequest = requestedPageAnswer(session, toolInput)
    else assertPageNotAsking(session, activePage, action)
    if (action === 'type' && !String(toolInput.selector || '').trim() && !(activePage && await isPdfPage(activePage))) throw browserInputError(selectorRequired(action))
    const currentUrl = String((action === 'upload_file' || activePage !== session?.page ? activePage?.url?.() : session?.currentPageUrl || session?.page?.url?.()) || '').trim()
    if (!currentUrl || currentUrl === 'about:blank') {
      context = {
        url: currentUrl || 'about:blank',
        targetClass: 'none',
        targetOrigin: 'about:blank',
        targetHost: '',
        resolvedAddresses: [],
        reason: 'about_blank',
      }
    } else {
      context = await buildContextFromUrl(currentUrl)
    }
  }

  return decideBrowserActionApproval({ action, toolInput, options, context, session, activePage, pageRequest, elementTimeoutMs: ELEMENT_TIMEOUT_MS })
}

async function assertBrowserRuntimeAllowed(toolInput = {}, options = {}) {
  const context = await resolveBrowserActionApprovalContext(toolInput, options)
  if (String(context?.policyDecision || '').trim().toLowerCase() === 'deny') {
    const hints = Array.isArray(context?.hints) ? context.hints.filter(Boolean) : []
    const hintText = hints.length > 0 ? ` ${hints.join(' ')}` : ''
    throw new Error(`Blocked browser target.${hintText}`.trim())
  }
  return context
}
// Contract note for runtime-install handoff coverage:
// onRuntimeInstall: options.onRuntimeInstall
// Tabs carry no page content and load nothing; a new tab is blank until navigate.
// A thread with tabs saved from the last run gets its browser back for the agent's tab actions,
// without loading any page and without showing the panel.
async function sessionWithSavedTabs(projectRoot, options) {
  if (!(await hasSavedBrowserTabs(options))) return null
  return await ensureSessionPage(options, { projectRoot, reveal: false })
}

const ACTION_HANDLERS = createBrowserActionHandlers({
  clipText,
  constants: {
    VIEWPORT_WIDTH,
    VIEWPORT_HEIGHT,
    NAVIGATION_TIMEOUT_MS,
    JS_EXECUTION_TIMEOUT_MS,
    ELEMENT_TIMEOUT_MS,
    MAX_TEXT_CHARS,
    SCREENSHOT_JPEG_QUALITY,
  },
  closeBrowserTool,
  getExistingSession,
  getScreenshotDir,
  ensureDirectory,
  ensureSession,
  ensureSessionPage,
  refreshSessionTarget,
  setSessionViewport: setBrowserToolViewport,
  fitSessionViewport: fitBrowserToolViewport,
  revealSession: (key) => emitSessionEvent('show', { key }),
  // A size still being applied to the page settles before the recording takes over its size.
  prepareRecording: async (session, options) => {
    await ensureBrowserRecordingRuntime(options)
    await viewportChanges.get(session)?.pending?.catch(() => {})
  },
  onRecordingStarted: (session) => emitSessionEvent('recording-started', { key: session.key }),
  onRecordingStopped: (session) => emitSessionEvent('recording-stopped', { key: session.key }),
  assertBrowserRuntimeAllowed,
  buildBrowserNavigationPolicy,
  evaluateBrowserNavigationRequestPolicy,
  withSessionNavigationPolicy,
})
Object.assign(ACTION_HANDLERS, createBrowserTabActions({ ensureSessionPage, getExistingSession, sessionWithSavedTabs,
  openBrowserFile, closeBrowserToolTab, restoredTabHint }), createPageRequestActions({ getExistingSession, refreshSessionTarget }))
export const browserAction = withNamedTab(runBrowserAction, { getExistingSession, sessionWithSavedTabs, restoredTabHint })

async function runBrowserAction(projectRoot, toolInput, options = {}) {
  const action = String(toolInput?.action || '').trim().toLowerCase()
  if (!action) {
    throw new Error(`action is required. Valid actions: ${Object.keys(ACTION_HANDLERS).join(', ')}`)
  }
  const handler = ACTION_HANDLERS[action]
  if (!handler) {
    throw new Error(`Unknown browser action: "${action}". Valid actions: ${Object.keys(ACTION_HANDLERS).join(', ')}`)
  }
  try {
    const pageSource = pageSourceReceipt(action)
    const key = getSessionKey(options)
    const act = () => runWithPageRequests({ action, key, events: browserToolSessionEvents, getSession: () => browserSessions.get(key),
      run: () => handler(projectRoot, toolInput, { ...options, projectRoot, pageSource }) })
    const annotator = browserSessions.get(key)?.native?.annotator
    const result = await (annotator ? annotator.hold(act, { mayResume: () => !browserSessions.get(key)?.agentControl }) : act())
    const session = browserSessions.get(key)
    const shown = pageSource?.page || (['navigate', 'open_file', 'switch_tab'].includes(action) ? session?.page : null)
    return withSessionPageNotice(session, await withPdfNote(shown, withSessionPageSource(pageSource, result)))
  } catch (error) {
    // Playwright appends its call log, with terminal colour codes, to the
    // message: the model and the step row get the error line alone.
    const message = stripVTControlCharacters(String(error?.message || error || 'Unknown browser error')).split(/\r?\nCall log:/)[0].trim()
    throw Object.assign(new Error(`browser_action(${action}) failed: ${message}`, { cause: error }), error?.code ? { code: error.code } : {})
  }
}
