// Keeps the main window usable when its renderer process dies or hangs. Main-process
// work (turns, agent runs, terminals) is not tied to the renderer process, so a reload
// only replaces the page; it reattaches through the same path as a normal reload.

import { ENGLISH_NATIVE_DIALOG_STRINGS, formatNativeDialogString } from './native-dialog-strings.mjs'

export const RENDERER_CRASH_LOOP_LIMIT = 3
export const RENDERER_CRASH_LOOP_WINDOW_MS = 60_000
export const RENDERER_UNRESPONSIVE_GRACE_MS = 10_000

export function buildRendererCrashLoopDialogOptions(
  { reason = 'unknown', exitCode = 0, crashCount = 0 } = {},
  strings = ENGLISH_NATIVE_DIALOG_STRINGS,
) {
  return {
    type: 'error',
    title: 'ADDOM',
    message: strings.crashLoopMessage,
    detail: formatNativeDialogString(strings.crashLoopDetail, {
      count: Number(crashCount || 0),
      reason: String(reason || 'unknown'),
      code: Number(exitCode || 0),
    }),
    buttons: [strings.reload, strings.quit],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  }
}

export function buildRendererUnresponsiveDialogOptions(strings = ENGLISH_NATIVE_DIALOG_STRINGS) {
  return {
    type: 'warning',
    title: 'ADDOM',
    message: strings.unresponsiveMessage,
    detail: strings.unresponsiveDetail,
    buttons: [strings.wait, strings.reload],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  }
}

export function installRendererCrashRecovery({
  webContents,
  reloadRenderer = () => {},
  showDialog = async () => ({ response: 1 }),
  getDialogStrings = () => ENGLISH_NATIVE_DIALOG_STRINGS,
  quitApp = () => {},
  notifyRecovered = () => {},
  log = () => {},
  isQuitting = () => false,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  crashLimit = RENDERER_CRASH_LOOP_LIMIT,
  crashWindowMs = RENDERER_CRASH_LOOP_WINDOW_MS,
  unresponsiveGraceMs = RENDERER_UNRESPONSIVE_GRACE_MS,
} = {}) {
  if (!webContents || typeof webContents.on !== 'function') {
    throw new TypeError('Renderer web contents are required.')
  }
  let crashTimes = []
  let crashDialogOpen = false
  let pendingRecoveredNotice = false
  let expectedKill = false
  let unresponsive = false
  let unresponsiveTimer = null
  let unresponsiveDialog = null

  const unavailable = () => isQuitting() === true || webContents.isDestroyed?.() === true
  const reload = ({ notice = false } = {}) => {
    pendingRecoveredNotice = notice
    try { reloadRenderer() } catch { /* the load-failure recovery reports failed loads */ }
  }
  const clearUnresponsive = () => {
    unresponsive = false
    if (unresponsiveTimer) clearTimer(unresponsiveTimer)
    unresponsiveTimer = null
    unresponsiveDialog?.abort()
    unresponsiveDialog = null
  }

  const handleGone = (_event, details = {}) => {
    const reason = String(details?.reason || 'unknown')
    const exitCode = Number(details?.exitCode || 0)
    log({ reason, exitCode })
    if (reason === 'clean-exit' || unavailable()) return
    clearUnresponsive()
    if (expectedKill) {
      expectedKill = false
      return
    }
    const at = Number(now())
    crashTimes = [...crashTimes.filter((time) => at - time < crashWindowMs), at]
    if (crashTimes.length < crashLimit) {
      reload({ notice: true })
      return
    }
    if (crashDialogOpen) return
    crashDialogOpen = true
    void Promise.resolve(showDialog(buildRendererCrashLoopDialogOptions({ reason, exitCode, crashCount: crashTimes.length }, getDialogStrings())))
      .then((result) => {
        crashDialogOpen = false
        if (Number(result?.response) === 0) reload()
        else quitApp()
      })
      .catch(() => {
        crashDialogOpen = false
        quitApp()
      })
  }

  const askWhileUnresponsive = () => {
    unresponsiveTimer = null
    if (!unresponsive || unavailable()) return
    const controller = new AbortController()
    unresponsiveDialog = controller
    void Promise.resolve(showDialog({ ...buildRendererUnresponsiveDialogOptions(getDialogStrings()), signal: controller.signal }))
      .then((result) => {
        if (unresponsiveDialog === controller) unresponsiveDialog = null
        if (controller.signal.aborted || !unresponsive || unavailable()) return
        if (Number(result?.response) !== 1) {
          unresponsiveTimer = setTimer(askWhileUnresponsive, unresponsiveGraceMs)
          return
        }
        clearUnresponsive()
        if (typeof webContents.forcefullyCrashRenderer === 'function') {
          expectedKill = true
          webContents.forcefullyCrashRenderer()
        }
        reload()
      })
      .catch(() => {
        if (unresponsiveDialog === controller) unresponsiveDialog = null
      })
  }

  const handleUnresponsive = () => {
    if (unresponsive || unavailable()) return
    unresponsive = true
    unresponsiveTimer = setTimer(askWhileUnresponsive, unresponsiveGraceMs)
  }

  webContents.on('render-process-gone', handleGone)
  webContents.on('unresponsive', handleUnresponsive)
  webContents.on('responsive', clearUnresponsive)
  return {
    markRendererReady() {
      expectedKill = false
      if (!pendingRecoveredNotice) return false
      pendingRecoveredNotice = false
      notifyRecovered()
      return true
    },
    dispose() {
      clearUnresponsive()
      webContents.removeListener?.('render-process-gone', handleGone)
      webContents.removeListener?.('unresponsive', handleUnresponsive)
      webContents.removeListener?.('responsive', clearUnresponsive)
    },
  }
}
