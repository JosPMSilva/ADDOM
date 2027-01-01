// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import { app, BrowserWindow, shell, session, protocol, net, screen, dialog, ipcMain, powerMonitor, Menu } from 'electron'
import { installEditingContextMenu } from './editing-context-menu.mjs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { recoverPersistedOpenAIBackgroundJobs } from './api-clients/openai-background-jobs.mjs'
import {
  finalizeRecoveredOpenAIBackgroundJobFailure,
  finalizeRecoveredOpenAIBackgroundJobSuccess,
} from './api-clients/openai-background-job-recovery.mjs'
import { closeDb, inspectMemoryProfile } from './memory/db.mjs'
import { refuseNewerProfileAtStartup } from './profile-newer-startup.mjs'
import { createWorkspaceFileWatcher } from './workspace/file-watcher.mjs'
import {
  cleanupAttachmentCacheOrphans,
  resolveCachedAttachmentFilePath,
  ATTACHMENT_PREVIEW_SCHEME,
} from './attachments/attachment-cache.mjs'
import { cleanupAttachmentAgentMirrorOrphans } from './attachments/attachment-agent-mirror.mjs'
import {
  ATTACHMENT_TEMP_DIR,
  cleanupAttachmentTempDir,
  DEFAULT_ATTACHMENT_TEMP_MAX_AGE_MS,
} from './attachments/attachment-temp-cleanup.mjs'
import { createAttachmentPreviewRateLimiter } from './attachments/attachment-preview-guard.mjs'
import { createAttachmentPreviewResponse } from './attachments/attachment-preview-response.mjs'
import { createChangeBroadcastCoalescer } from './workspace/change-broadcast-coalescer.mjs'
import { sendVersioned } from './ipc/ipc-versioning.mjs'
import { unlockVaultForStartup } from './vault-startup.mjs'
import { installApplicationZoom, savedApplicationZoomFactor } from './application-zoom.mjs'
import { buildStartupSplashHtml } from './startup-splash-html.mjs'
import { bringWindowForward } from './attention-notification.mjs'
import { installWindowClose, readWindowState, resolveWindowLaunchState } from './window-launch-state.mjs'
import { installWindowMaximizedBroadcast } from './window-maximized-state.mjs'
import { registerMainProcessIpcHandlers } from './main-ipc-registration.mjs'
import { createAppQuitCoordinator } from './app-quit-coordinator.mjs'
import { createEditorQuitGuard, installSystemQuitGuard } from './editor-quit-guard.mjs'
import { createRendererReadySignal, hasRunningBackgroundCommands } from './quit-window-restore.mjs'
import { registerPrivilegedSchemes } from './main-protocol-registration.mjs'
import { installDenyAllWebPermissions, installMainWindowWebGuards } from './main-web-security-policy.mjs'
import { runPackagedRuntimeSmoke } from './packaged-smoke-startup.mjs'
import { closeAllBrowserTools } from './tools/browser-tool.mjs'
import { createTerminalSessionManager } from './tools/terminal-session-manager.mjs'
import { setTerminalSessionManagerForChat } from './chat/terminal-session-events.mjs'
import { enableProviderCountTransport } from './chat/context-provider-count.mjs'
import { archiveTerminalSession } from './terminal/terminal-session-archive-store.mjs'
import { reconcileWorkspaceTurnsOnStartup } from './workspace/workspace-store.mjs'
import { prepareAppRuntimeShutdown } from './app-runtime-shutdown.mjs'
import { waitForTerminalProcesses } from './tools/terminal-process-exit.mjs'
import { getSettings } from './settings.mjs'
import { getNativeDialogStrings } from './native-dialog-locale.mjs'
import { createAppTray } from './app-tray.mjs'
import { registerBackgroundJobTimeline } from './chat/background-job-timeline.mjs'
import { registerFileWriteProgress } from './chat/file-write-progress.mjs'
import { registerBackgroundHelpers } from './chat/background-helpers.mjs'
import { buildNativeAppearanceArguments, getNativeResolvedAppearance, getNativeThemePalette, startNativeAppearanceSync } from './native-appearance.mjs'
import { installSingleInstanceBehavior } from './single-instance-guard.mjs'
import {
  installRendererLoadFailureRecovery,
  prepareStartupWindows,
  revealStartupWindow,
  showStartupSplash,
  startupSplashInputOptions,
} from './app-startup-hardening.mjs'
import { installRendererCrashRecovery } from './renderer-crash-recovery.mjs'
import { installContentSecurityPolicy } from './app-content-security-policy.mjs'
import { registerMockupProtocol } from './chat-mockup-protocol.mjs'
import { installBrokenConsolePipeGuards } from './utils/safe-console.mjs'
import { resolveStartupProfile } from './startup-profile.mjs'
const __filename = fileURLToPath(import.meta.url)
const __dirname  = path.dirname(__filename)
installBrokenConsolePipeGuards()
// The profile folder and the single-instance lock are settled by main-entry.mjs before this loads.
const {
  isDev: IS_DEV,
  isPackagedBrowserSmoke: IS_PACKAGED_BROWSER_SMOKE,
  isPackagedSmoke: IS_PACKAGED_SMOKE,
} = resolveStartupProfile(app)
const SHOULD_OPEN_DEVTOOLS = process.env.ADDOM_OPEN_DEVTOOLS === '1'
const ELECTRON_DEBUG_PORT = Number(process.env.ADDOM_ELECTRON_DEBUG_PORT || 0)
const SHOULD_LOG_STARTUP_EVENTS = IS_DEV
  || IS_PACKAGED_SMOKE
  || process.env.ADDOM_STARTUP_LOGS === '1'
const SHOULD_REDIRECT_CHROMIUM_LOGS = app.isPackaged
  && !IS_PACKAGED_SMOKE
  && process.env.ADDOM_CHROMIUM_LOG_TO_STDERR !== '1'
function getElectronRemoteAllowOrigins(debugPort) {
  if (!Number.isFinite(debugPort) || debugPort <= 0) return ''
  return [
    `http://127.0.0.1:${debugPort}`,
    `http://localhost:${debugPort}`,
  ].join(',')
}
if (Number.isFinite(ELECTRON_DEBUG_PORT) && ELECTRON_DEBUG_PORT > 0) {
  app.commandLine.appendSwitch('remote-debugging-port', String(ELECTRON_DEBUG_PORT))
  // Chromium blocks DevTools websocket upgrades unless the inspector origin is allowed.
  app.commandLine.appendSwitch('remote-allow-origins', getElectronRemoteAllowOrigins(ELECTRON_DEBUG_PORT))
}

// After the userData override, so an explicit profile keeps its own Chromium log.
if (SHOULD_REDIRECT_CHROMIUM_LOGS) {
  app.commandLine.appendSwitch('enable-logging', 'file')
  app.commandLine.appendSwitch('log-file', path.join(app.getPath('userData'), 'chromium.log'))
}

const WINDOW_WIDTH  = 1280
const WINDOW_HEIGHT = 820
const MIN_WIDTH     = 1000
const MIN_HEIGHT    = 600
const SHOULD_LAUNCH_FULLSCREEN = process.platform === 'linux'
const IS_LINUX_WAYLAND = process.platform === 'linux'
  && (String(process.env.XDG_SESSION_TYPE || '').trim().toLowerCase() === 'wayland'
    || String(process.env.WAYLAND_DISPLAY || '').trim().length > 0)
const ATTACHMENT_PREVIEW_RATE_CAPACITY = 180
const ATTACHMENT_PREVIEW_RATE_REFILL_PER_SECOND = 60
const ATTACHMENT_TEMP_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000
const RENDERER_APP_SCHEME = 'addom-app'
const RENDERER_APP_HOST = 'renderer'
const LEGAL_DOCUMENTS = new Map([
  ['project-license', 'ADDOM-LICENSE.txt'],
  ['project-source', 'ADDOM-SOURCE.txt'],
  ['third-party-notices', 'THIRD_PARTY_NOTICES.txt'],
  ['oss-inventory', 'shipped-third-party-inventory.json'],
])

function getProjectRootPath() {
  return path.resolve(__dirname, '..', '..')
}

function getRendererDistPath() {
  return path.join(getProjectRootPath(), 'dist')
}

function buildRendererAppUrl(relativePath = 'index.html') {
  const normalizedPath = String(relativePath || '').replace(/^\/+/, '').trim() || 'index.html'
  return `${RENDERER_APP_SCHEME}://${RENDERER_APP_HOST}/${normalizedPath}`
}

function resolveLegalDocumentPath(documentId = '') {
  const normalizedId = String(documentId || '').trim().toLowerCase()
  const fileName = LEGAL_DOCUMENTS.get(normalizedId)
  if (!fileName) return { ok: false, error: 'unknown_legal_document', documentId: normalizedId }
  const baseDir = app.isPackaged
    ? path.join(process.resourcesPath, 'legal')
    : path.join(getProjectRootPath(), 'build', 'legal')
  const absolutePath = path.join(baseDir, fileName)
  return { ok: true, documentId: normalizedId, absolutePath, fileName }
}

registerPrivilegedSchemes({
  protocol,
  rendererAppScheme: RENDERER_APP_SCHEME,
  attachmentPreviewScheme: ATTACHMENT_PREVIEW_SCHEME,
})
let mainWindow = null
let mainWindowLaunchState = null
let startupSplashWindow = null
let tray = null
let dbClosed = false
let attachmentTempCleanupTimer = null
let attachmentCacheOrphanCleanupScheduled = false
let attachmentCacheOrphanCleanupInFlight = false
let openAIBackgroundRecoveryStarted = false
let startupSplashComplete = false
const rendererReadySignal = createRendererReadySignal()
let mainWindowReadyToShow = false
let startupRevealFallbackTimer = null
let rendererCrashRecovery = null
const {
  acquired: HAS_SINGLE_INSTANCE_LOCK,
  markRendererReady: markSingleInstanceRendererReady,
  markRendererUnavailable: markSingleInstanceRendererUnavailable,
} = installSingleInstanceBehavior({
  app,
  enabled: !IS_PACKAGED_SMOKE,
  getMainWindow: () => mainWindow,
  getStartupSplashWindow: () => startupSplashWindow,
  sendNotice: (webContents) => sendVersioned(webContents, 'app:second-instance', {}),
  openWindow: () => app.isReady?.() && createMainWindow(),
})
const fileChangeBroadcasts = createChangeBroadcastCoalescer({
  send: (payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win?.isDestroyed?.()) continue
      sendVersioned(win.webContents, 'file:tree-changed', payload)
      sendVersioned(win.webContents, 'file:external-change', payload)
    }
  },
})
const workspaceFileWatcher = createWorkspaceFileWatcher({
  onChange: (payload = {}) => fileChangeBroadcasts.push(payload),
  onStatus: (payload = {}) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win?.isDestroyed?.()) continue
      sendVersioned(win.webContents, 'file:watcher-status', payload)
    }
  },
})
const attachmentPreviewRateLimiter = createAttachmentPreviewRateLimiter({
  capacity: ATTACHMENT_PREVIEW_RATE_CAPACITY,
  refillPerSecond: ATTACHMENT_PREVIEW_RATE_REFILL_PER_SECOND,
})
const terminalSessionManager = createTerminalSessionManager({
  archiveClosedSession: (snapshot) => {
    archiveTerminalSession(snapshot)
  },
})
setTerminalSessionManagerForChat(terminalSessionManager)
enableProviderCountTransport()
let terminalSessionHandlers = null

function logStartupEvent(eventName, details = {}) {
  if (!SHOULD_LOG_STARTUP_EVENTS) return
  try {
    console.info(`[startup] ${String(eventName || 'event')}`, {
      appIsPackaged: app.isPackaged,
      platform: process.platform,
      mainWindowReadyToShow,
      rendererStartupReady: rendererReadySignal.isReady(),
      startupSplashComplete,
      ...details,
    })
  } catch {
    // Best-effort startup diagnostics only.
  }
}

async function closeRuntimeResources({ preparationSettled = true } = {}) {
  if (dbClosed) return
  dbClosed = true
  try { startupSplashWindow?.destroy?.() } catch { /* best-effort splash cleanup during shutdown */ }
  if (attachmentTempCleanupTimer) {
    try { clearInterval(attachmentTempCleanupTimer) } catch { /* best-effort timer cleanup */ } attachmentTempCleanupTimer = null
  }
  // Each thread's tabs stay saved, so they come back on the next start.
  try { await closeAllBrowserTools({ keepTabs: true }) } catch { /* best-effort browser cleanup during shutdown */ }
  try { terminalSessionHandlers?.dispose?.() } catch { /* best-effort terminal IPC cleanup */ }
  try { terminalSessionManager.dispose() } catch { /* best-effort terminal cleanup */ }
  await waitForTerminalProcesses()
  try { workspaceFileWatcher.dispose() } catch { /* best-effort watcher cleanup */ }
  fileChangeBroadcasts.dispose()
  // Writers that outlived the quit deadline keep the database; process exit closes it.
  if (preparationSettled) try { closeDb({ forExit: true }) } catch { /* best-effort database shutdown */ }
}
let editorQuitGuard = null
const appQuitCoordinator = createAppQuitCoordinator({ app, authorizeExit: () => editorQuitGuard?.request() ?? Promise.resolve(true), closeResources: closeRuntimeResources, prepareRuntime: () => prepareAppRuntimeShutdown(terminalSessionHandlers?.chatRunRegistry) })

async function runAttachmentTempCleanup(reason = 'startup') {
  const result = await cleanupAttachmentTempDir(ATTACHMENT_TEMP_DIR, {
    olderThanMs: DEFAULT_ATTACHMENT_TEMP_MAX_AGE_MS,
  })
  if (result?.deletedEntries > 0 || result?.errorCount > 0) {
    console.info(
      `[attachments] temp cleanup (${reason}): scanned=${Number(result.scannedEntries || 0)} deleted=${Number(result.deletedEntries || 0)} errors=${Number(result.errorCount || 0)}`,
    )
  }
}

function scheduleAttachmentTempCleanup() {
  runAttachmentTempCleanup('startup').catch(() => {})
  if (attachmentTempCleanupTimer) return
  attachmentTempCleanupTimer = setInterval(() => {
    runAttachmentTempCleanup('interval').catch(() => {})
  }, ATTACHMENT_TEMP_CLEANUP_INTERVAL_MS)
  if (attachmentTempCleanupTimer && typeof attachmentTempCleanupTimer.unref === 'function') {
    attachmentTempCleanupTimer.unref()
  }
}

async function runAttachmentCacheOrphanCleanup(reason = 'startup') {
  try {
    const [result] = await Promise.all([cleanupAttachmentCacheOrphans(), cleanupAttachmentAgentMirrorOrphans()])
    if (!result || typeof result !== 'object') return
    const scannedRows = Number(result.scannedRows || 0)
    const scannedFiles = Number(result.scannedFiles || 0)
    const deletedRows = Number(result.deletedRows || 0)
    const deletedFiles = Number(result.deletedFiles || 0)
    const errorCount = Number(result.errorCount || 0)
    if (deletedRows > 0 || deletedFiles > 0 || errorCount > 0) {
      console.info(
        `[attachments] cache orphan cleanup (${reason}): scannedRows=${scannedRows} scannedFiles=${scannedFiles} deletedRows=${deletedRows} deletedFiles=${deletedFiles} errors=${errorCount}`,
      )
      if (Array.isArray(result.deletedRowIds) || Array.isArray(result.deletedFilePaths) || Array.isArray(result.errors)) {
        console.info('[attachments] cache orphan cleanup details', {
          deletedRowIds: Array.isArray(result.deletedRowIds) ? result.deletedRowIds : [],
          deletedFilePaths: Array.isArray(result.deletedFilePaths) ? result.deletedFilePaths : [],
          errors: Array.isArray(result.errors) ? result.errors : [],
        })
      }
    }
  } catch (error) {
    console.warn(
      `[attachments] cache orphan cleanup (${reason}) failed: ${String(error?.message || error || 'cleanup_failed')}`,
    )
  }
}

// The cache sweep reads every cached attachment; it waits until startup has settled.
const ATTACHMENT_ORPHAN_CLEANUP_DELAY_MS = 30_000

function scheduleAttachmentCacheOrphanCleanup(reason = 'startup') {
  if (attachmentCacheOrphanCleanupScheduled || attachmentCacheOrphanCleanupInFlight) return
  attachmentCacheOrphanCleanupScheduled = true
  const timer = setTimeout(() => {
    attachmentCacheOrphanCleanupScheduled = false
    attachmentCacheOrphanCleanupInFlight = true
    runAttachmentCacheOrphanCleanup(reason)
      .catch(() => {})
      .finally(() => {
        attachmentCacheOrphanCleanupInFlight = false
      })
  }, ATTACHMENT_ORPHAN_CLEANUP_DELAY_MS)
  if (timer && typeof timer.unref === 'function') {
    timer.unref()
  }
}

function broadcastVersioned(channel, payload = {}) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win?.webContents || win.webContents.isDestroyed()) continue
    try {
      sendVersioned(win.webContents, channel, payload)
    } catch {
      // Best-effort only.
    }
  }
}

async function recoverOpenAIBackgroundJobsOnStartup() {
  if (openAIBackgroundRecoveryStarted) return
  openAIBackgroundRecoveryStarted = true
  try {
    await recoverPersistedOpenAIBackgroundJobs({
      onCompleted: async ({ job, payload }) => {
        finalizeRecoveredOpenAIBackgroundJobSuccess({
          job,
          payload,
          broadcast: broadcastVersioned,
        })
      },
      onFailed: async ({ job, cancelled, message }) => {
        finalizeRecoveredOpenAIBackgroundJobFailure({
          job,
          cancelled,
          message,
          broadcast: broadcastVersioned,
        })
      },
    })
  } catch (error) {
    console.warn(
      `[openai] failed to recover background jobs on startup: ${String(error?.message || error || 'recovery_failed')}`,
    )
  }
}

function closeStartupSplashWindow() {
  if (!startupSplashWindow || startupSplashWindow.isDestroyed()) {
    startupSplashWindow = null
    return
  }
  logStartupEvent('splash.close')
  startupSplashWindow.destroy()
  startupSplashWindow = null
}

function clearStartupRevealFallbackTimer() {
  if (!startupRevealFallbackTimer) return
  try { clearTimeout(startupRevealFallbackTimer) } catch { /* best-effort timeout cleanup */ }
  startupRevealFallbackTimer = null
}

function resolvePrimaryWorkAreaBounds() {
  const workArea = screen?.getPrimaryDisplay?.()?.workArea
  if (!workArea) return null
  const width = Number(workArea.width || 0)
  const height = Number(workArea.height || 0)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return {
    x: Number(workArea.x || 0),
    y: Number(workArea.y || 0),
    width,
    height,
  }
}

function resolvePrimaryDisplayBounds() {
  const bounds = screen?.getPrimaryDisplay?.()?.bounds
  if (!bounds) return null
  const width = Number(bounds.width || 0)
  const height = Number(bounds.height || 0)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return {
    x: Number(bounds.x || 0),
    y: Number(bounds.y || 0),
    width,
    height,
  }
}

async function finalizeStartupWindowReveal() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  logStartupEvent('main.reveal.begin', {
    isVisible: mainWindow.isVisible?.(),
    isFullScreen: mainWindow.isFullScreen?.(),
    isMinimized: mainWindow.isMinimized?.(),
    isMaximized: mainWindow.isMaximized?.(),
  })
  startupSplashComplete = true
  clearStartupRevealFallbackTimer()
  const revealed = await revealStartupWindow({ window: mainWindow, launchState: mainWindowLaunchState, closeSplash: closeStartupSplashWindow })
  if (!revealed || !mainWindow || mainWindow.isDestroyed()) return
  logStartupEvent('main.reveal.end', {
    isVisible: mainWindow.isVisible?.(),
    isFullScreen: mainWindow.isFullScreen?.(),
    isMinimized: mainWindow.isMinimized?.(),
    isMaximized: mainWindow.isMaximized?.(),
    bounds: mainWindow.getBounds?.(),
  })
}

function tryFinishStartupTransition() {
  if (startupSplashComplete || IS_PACKAGED_SMOKE) return
  if (!rendererReadySignal.isReady() || !mainWindowReadyToShow) return
  finalizeStartupWindowReveal()
}

function scheduleStartupRevealFallback() {
  if (startupSplashComplete || IS_PACKAGED_SMOKE) return
  if (!mainWindowReadyToShow) return
  if (startupRevealFallbackTimer) return
  startupRevealFallbackTimer = setTimeout(() => {
    startupRevealFallbackTimer = null
    if (startupSplashComplete || !mainWindow || mainWindow.isDestroyed()) return
    logStartupEvent('main.reveal.fallback-fired')
    finalizeStartupWindowReveal()
  }, 3500)
}

function markMainWindowReady(reason = 'ready') {
  if (IS_PACKAGED_SMOKE) return
  if (mainWindowReadyToShow) return
  mainWindowReadyToShow = true
  logStartupEvent('main.ready', { reason: String(reason || 'ready') })
  scheduleStartupRevealFallback()
  tryFinishStartupTransition()
}

function parseAttachmentIdFromPreviewUrl(rawUrl = '') {
  try {
    const parsed = new URL(String(rawUrl || ''))
    if (parsed.protocol !== `${ATTACHMENT_PREVIEW_SCHEME}:`) return ''
    if (String(parsed.hostname || '').trim().toLowerCase() !== 'attachment') return ''
    return decodeURIComponent(String(parsed.pathname || '').replace(/^\/+/, '').trim())
  } catch {
    return ''
  }
}

function createStartupSplashWindow() {
  if (startupSplashComplete || startupSplashWindow) return
  const primaryDisplayBounds = resolvePrimaryDisplayBounds()
  const splashWidth = IS_LINUX_WAYLAND
    ? Number(primaryDisplayBounds?.width || WINDOW_WIDTH)
    : 440
  const splashHeight = IS_LINUX_WAYLAND
    ? Number(primaryDisplayBounds?.height || WINDOW_HEIGHT)
    : 280
  const splashX = primaryDisplayBounds && !IS_LINUX_WAYLAND
    ? Math.round(primaryDisplayBounds.x + (primaryDisplayBounds.width - splashWidth) / 2)
    : Number(primaryDisplayBounds?.x)
  const splashY = primaryDisplayBounds && !IS_LINUX_WAYLAND
    ? Math.round(primaryDisplayBounds.y + (primaryDisplayBounds.height - splashHeight) / 2)
    : Number(primaryDisplayBounds?.y)
  startupSplashWindow = new BrowserWindow({
    width: splashWidth,
    height: splashHeight,
    ...(Number.isFinite(splashX) && Number.isFinite(splashY)
      ? { x: splashX, y: splashY }
      : { center: true }),
    minWidth: splashWidth,
    minHeight: splashHeight,
    maxWidth: splashWidth,
    maxHeight: splashHeight,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    movable: false,
    fullscreenable: false,
    skipTaskbar: true,
    ...startupSplashInputOptions(),
    show: false,
    backgroundColor: getNativeThemePalette().colors.surface,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  startupSplashWindow.setMenuBarVisibility(false)
  logStartupEvent('splash.create', {
    launchMode: IS_LINUX_WAYLAND ? 'display-sized' : 'centered-window',
    splashBounds: startupSplashWindow.getBounds?.(),
  })
  startupSplashWindow.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(buildStartupSplashHtml({
    resolvedAppearance: getNativeResolvedAppearance(),
    palette: getNativeThemePalette(),
  }))}`)
  startupSplashWindow.once('ready-to-show', () => {
    if (startupSplashComplete || !startupSplashWindow || startupSplashWindow.isDestroyed()) return
    showStartupSplash(startupSplashWindow, { isWayland: IS_LINUX_WAYLAND })
    logStartupEvent('splash.ready-to-show', {
      splashBounds: startupSplashWindow?.getBounds?.(),
      isVisible: startupSplashWindow?.isVisible?.(),
    })
  })
  startupSplashWindow.on('closed', () => {
    logStartupEvent('splash.closed')
    startupSplashWindow = null
  })
}

function registerAttachmentPreviewProtocol() {
  if (!protocol || typeof protocol.handle !== 'function') return
  protocol.handle(ATTACHMENT_PREVIEW_SCHEME, async (request) => {
    const throttle = attachmentPreviewRateLimiter.consume(request)
    if (!throttle.ok) {
      return new Response('Too many attachment preview requests.', {
        status: 429,
        headers: {
          'Retry-After': String(Math.max(1, Math.ceil(Number(throttle.retryAfterMs || 0) / 1000))),
        },
      })
    }
    const attachmentId = parseAttachmentIdFromPreviewUrl(request?.url || '')
    if (!attachmentId) return new Response('Attachment not found.', { status: 404 })
    const resolved = await resolveCachedAttachmentFilePath(attachmentId)
    return createAttachmentPreviewResponse(resolved, request)
  })
}

function resolveRendererAssetPath(rawUrl = '') {
  try {
    const parsed = new URL(String(rawUrl || ''))
    if (parsed.protocol !== `${RENDERER_APP_SCHEME}:`) return ''
    if (String(parsed.hostname || '').trim().toLowerCase() !== RENDERER_APP_HOST) return ''

    const distRoot = getRendererDistPath()
    const relativePath = decodeURIComponent(String(parsed.pathname || ''))
      .replace(/^\/+/, '')
      .trim() || 'index.html'
    const absolutePath = path.resolve(distRoot, relativePath)
    const normalizedDistRoot = path.resolve(distRoot)
    const distPrefix = normalizedDistRoot.endsWith(path.sep)
      ? normalizedDistRoot
      : `${normalizedDistRoot}${path.sep}`

    if (absolutePath !== normalizedDistRoot && !absolutePath.startsWith(distPrefix)) return ''
    return absolutePath
  } catch {
    return ''
  }
}

function registerRendererAppProtocol() {
  if (!protocol || typeof protocol.handle !== 'function') return
  protocol.handle(RENDERER_APP_SCHEME, async (request) => {
    const resolvedPath = resolveRendererAssetPath(request?.url || '')
    if (!resolvedPath) {
      return new Response('Renderer asset not found.', { status: 404 })
    }
    try {
      return await net.fetch(pathToFileURL(resolvedPath).href)
    } catch {
      return new Response('Renderer asset not found.', { status: 404 })
    }
  })
}

// Window
function createMainWindow() {
  clearStartupRevealFallbackTimer()
  markSingleInstanceRendererUnavailable()
  mainWindowReadyToShow = false
  rendererReadySignal.reset()
  const windowStatePath = path.join(app.getPath('userData'), 'window-state.json')
  const savedWindowState = readWindowState(windowStatePath)
  const savedDisplay = savedWindowState ? screen.getDisplayMatching(savedWindowState.bounds) : null
  const launchState = resolveWindowLaunchState(savedWindowState, {
    workArea: savedDisplay?.workArea || resolvePrimaryWorkAreaBounds(),
    displayBounds: savedDisplay?.bounds || resolvePrimaryDisplayBounds(),
    defaultFullscreen: SHOULD_LAUNCH_FULLSCREEN,
    minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT,
  })
  const launchBounds = launchState.bounds
  mainWindow = new BrowserWindow({
    width: Number(launchBounds?.width || WINDOW_WIDTH),
    height: Number(launchBounds?.height || WINDOW_HEIGHT),
    ...(launchBounds ? { x: launchBounds.x, y: launchBounds.y } : {}),
    minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT,
    backgroundColor: getNativeThemePalette().colors.surface,
    titleBarStyle: 'hiddenInset',
    frame: false,
    show: false, // show after ready-to-show to avoid flash
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'generated', 'index.cjs'),
      additionalArguments: [`--addom-app-version=${app.getVersion()}`, ...buildNativeAppearanceArguments()],
      contextIsolation: true,   // renderer cannot access Node APIs directly
      nodeIntegration: false,   // never enable â€” security boundary
      sandbox: true,            // enforce renderer sandbox with isolated preload bridge
      // The page opens at the saved zoom, so the first layout is the final one.
      zoomFactor: savedApplicationZoomFactor(),
    },
  })
  mainWindowLaunchState = launchState
  installWindowClose(mainWindow, windowStatePath, { isReadyToExit: appQuitCoordinator.isReadyToExit, onHidden: () => tray?.hintHiddenToTray?.() })
  installWindowMaximizedBroadcast(mainWindow, sendVersioned)
  installSystemQuitGuard(mainWindow, 'query-session-end', { app, isReadyToExit: appQuitCoordinator.isReadyToExit, markSystemEnd: () => editorQuitGuard?.markSystemEnd() })
  installApplicationZoom(mainWindow.webContents)
  installEditingContextMenu(mainWindow, Menu)
  logStartupEvent('main.create', {
    show: false,
    launchMode: launchState.fullscreen ? 'fullscreen' : launchState.maximized ? 'maximize' : 'windowed',
    targetBounds: launchBounds,
    bounds: mainWindow.getBounds?.(),
  })

  installMainWindowWebGuards(mainWindow.webContents, {
    isDev: IS_DEV,
    openExternal: (url) => shell.openExternal(url),
  })

  const loadRenderer = () => {
    if (IS_DEV) {
      return mainWindow.loadURL('http://localhost:5173')
    }
    return mainWindow.loadURL(buildRendererAppUrl())
  }

  installRendererLoadFailureRecovery({
    webContents: mainWindow.webContents,
    showFailureDialog: ({ errorCode, errorDescription }) => {
      const strings = getNativeDialogStrings()
      return dialog.showMessageBox({
        type: 'error',
        title: 'ADDOM',
        message: strings.loadFailureMessage,
        detail: `${String(errorDescription || strings.loadFailureDetail)} (${Number(errorCode || 0)})`,
        buttons: [strings.reload, strings.quit],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
    },
    retryRenderer: () => {
      void loadRenderer().catch(() => {})
    },
    quitApp: () => app.quit(),
    logFailure: (failure) => logStartupEvent('main.did-fail-load', failure),
  })

  rendererCrashRecovery?.dispose()
  rendererCrashRecovery = installRendererCrashRecovery({
    webContents: mainWindow.webContents,
    reloadRenderer: () => { markSingleInstanceRendererUnavailable(); void loadRenderer().catch(() => {}) },
    showDialog: (options) => dialog.showMessageBox(options),
    getDialogStrings: getNativeDialogStrings,
    quitApp: () => app.quit(),
    notifyRecovered: () => mainWindow && sendVersioned(mainWindow.webContents, 'app:renderer-recovered', {}),
    log: ({ reason, exitCode }) => console.warn(`[window] main renderer process gone: reason=${reason} exitCode=${exitCode}`),
    isQuitting: appQuitCoordinator.isReadyToExit,
  })

  // Load renderer
  void loadRenderer().catch(() => {})
  if (IS_DEV && SHOULD_OPEN_DEVTOOLS) {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  mainWindow.once('ready-to-show', () => {
    logStartupEvent('main.ready-to-show')
    markMainWindowReady('ready-to-show')
  })

  mainWindow.webContents.once('did-finish-load', () => {
    logStartupEvent('main.did-finish-load', {
      url: mainWindow?.webContents?.getURL?.(),
    })
    markMainWindowReady('did-finish-load')
  })

  mainWindow.on('closed', () => {
    logStartupEvent('main.closed')
    clearStartupRevealFallbackTimer()
    closeStartupSplashWindow()
    markSingleInstanceRendererUnavailable()
    rendererCrashRecovery?.dispose()
    rendererCrashRecovery = null
    mainWindow = null
    mainWindowLaunchState = null
  })
}

// Tray

function createTray() {
  const assets = app.isPackaged ? path.join(process.resourcesPath, 'assets') : path.join(__dirname, '..', '..', 'assets')
  tray = createAppTray({
    // The ICO holds the tray size of every display scale; Windows would stretch a lone 16px image.
    iconPath: path.join(assets, process.platform === 'win32' ? 'icon.ico' : 'tray-icon.png'),
    getMainWindow: () => mainWindow,
    createMainWindow,
    closeStartupSplashWindow,
    logStartupEvent,
    quit: () => app.quit(),
    hintMarkerPath: path.join(app.getPath('userData'), 'tray-close-hint-shown'),
  })
}

if (HAS_SINGLE_INSTANCE_LOCK) {
  app.whenReady().then(async () => {
    if (await refuseNewerProfileAtStartup({
      inspect: inspectMemoryProfile, dialog, shell, quit: () => app.quit(), strings: getNativeDialogStrings(),
    })) return
    // The window opens while the key store unlocks; only the calls that read keys wait for it.
    const vaultReady = unlockVaultForStartup()
    registerBackgroundJobTimeline({ send: broadcastVersioned, onError: error => console.warn('[jobs] Could not save job-end notice:', error.message) })
    const reportInterruptedHelpers = registerBackgroundHelpers({ send: broadcastVersioned, onError: error => console.warn('[helpers] Could not report interrupted background helpers.', error?.message || error) })
    registerFileWriteProgress(broadcastVersioned)
    startNativeAppearanceSync(getSettings)
    installDenyAllWebPermissions(session.defaultSession)
    registerRendererAppProtocol()
    registerAttachmentPreviewProtocol()
    registerMockupProtocol(protocol)
    installContentSecurityPolicy({
      isDev: IS_DEV,
      defaultSession: session.defaultSession,
      attachmentPreviewScheme: ATTACHMENT_PREVIEW_SCHEME,
    })
    if (!IS_PACKAGED_SMOKE) {
      await prepareStartupWindows({
        createSplash: createStartupSplashWindow,
        // Synchronous SQLite work underneath, so it settles before any renderer call arrives.
        reconcileWorkspaceTurns: async () => {
          reportInterruptedHelpers()
          await reconcileWorkspaceTurnsOnStartup()
        },
        createMainWindow,
      })
    } else {
      reportInterruptedHelpers()
      createMainWindow()
    }
    if (!IS_PACKAGED_SMOKE) {
      createTray()
      scheduleAttachmentTempCleanup()
      scheduleAttachmentCacheOrphanCleanup('startup')
      void vaultReady.then(() => recoverOpenAIBackgroundJobsOnStartup())
    } else {
      runPackagedRuntimeSmoke({
        app,
        mainWindow,
        isBrowserSmoke: IS_PACKAGED_BROWSER_SMOKE,
      })
    }

    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); else bringWindowForward(mainWindow) })
  })

  // Keep ADDOM available in the dock or tray until the user explicitly quits.
  app.on('window-all-closed', () => {})
  app.on('before-quit', appQuitCoordinator.handleBeforeQuit)
  editorQuitGuard = createEditorQuitGuard({ ipcMain, getWindow: () => mainWindow, canSkip: () => IS_PACKAGED_SMOKE || !rendererReadySignal.isReady(),
    hasRunningCommands: hasRunningBackgroundCommands, restoreWindow: async () => { createMainWindow(); return await rendererReadySignal.wait() ? mainWindow : null } })
  app.whenReady().then(() => installSystemQuitGuard(powerMonitor, 'shutdown', { app, isReadyToExit: appQuitCoordinator.isReadyToExit, markSystemEnd: () => editorQuitGuard?.markSystemEnd() }))

  // A rejected secondary process must not own IPC handlers or shared resources.
  terminalSessionHandlers = registerMainProcessIpcHandlers({
    getMainWindow: () => mainWindow,
    onHiddenToTray: () => tray?.hintHiddenToTray?.(),
    isPackagedSmoke: IS_PACKAGED_SMOKE,
    terminalSessionManager,
    workspaceFileWatcher,
    attachmentTempDir: ATTACHMENT_TEMP_DIR,
    prepareForExit: appQuitCoordinator.prepareForExit,
    logStartupEvent,
    setRendererStartupReady: () => {
      rendererReadySignal.notify()
      markSingleInstanceRendererReady()
      rendererCrashRecovery?.markRendererReady()
    },
    tryFinishStartupTransition,
    resolveLegalDocumentPath,
    onUiLocaleChange: () => tray?.refresh(),
  })
}
