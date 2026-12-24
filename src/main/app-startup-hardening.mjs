import { applyWindowLaunchState } from './window-launch-state.mjs'

const ABORTED_NAVIGATION_ERROR_CODE = -3

/**
 * The startup splash is only a picture: it takes no focus, lets every click through to what is
 * behind it and does not stay above other apps, so the user can go on working while ADDOM starts.
 */
export function startupSplashInputOptions(platform = process.platform) {
  // On Linux an unfocusable window leaves the window manager and stays above everything.
  return { alwaysOnTop: false, ...(platform === 'linux' ? {} : { focusable: false }) }
}

export function showStartupSplash(window, { isWayland = false } = {}) {
  window.setIgnoreMouseEvents(true)
  // Wayland has no way to show a window without focus.
  if (isWayland) window.show()
  else window.showInactive()
}

export async function revealStartupWindow({
  window,
  launchState = {},
  closeSplash = () => {},
} = {}) {
  if (!window || window.isDestroyed()) return false
  if (window.isMinimized?.()) window.restore()
  window.show()
  applyWindowLaunchState(window, launchState)
  closeSplash()
  window.focus()
  return true
}

export async function prepareStartupWindows({
  createSplash = () => {},
  reconcileWorkspaceTurns = async () => {},
  createMainWindow = () => {},
  warn = (message) => console.warn(message),
} = {}) {
  try {
    createSplash()
  } catch (error) {
    warn(`[startup] failed to create splash window: ${String(error?.message || error || 'unknown error')}`)
  }
  try {
    await reconcileWorkspaceTurns()
  } catch (error) {
    warn(`[workspace] failed to reconcile interrupted turns: ${String(error?.message || error || 'recovery_failed')}`)
  }
  return createMainWindow()
}

export function installRendererLoadFailureRecovery({
  webContents,
  showFailureDialog = async () => ({ response: 1 }),
  retryRenderer = () => {},
  quitApp = () => {},
  logFailure = () => {},
} = {}) {
  if (!webContents || typeof webContents.on !== 'function') {
    throw new TypeError('Renderer web contents are required.')
  }
  let handlingFailure = false
  const handleFailure = (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (isMainFrame === false || Number(errorCode) === ABORTED_NAVIGATION_ERROR_CODE || handlingFailure) return
    handlingFailure = true
    const failure = {
      errorCode: Number(errorCode || 0),
      errorDescription: String(errorDescription || 'Renderer failed to load.'),
      validatedURL: String(validatedURL || ''),
    }
    logFailure(failure)
    void Promise.resolve(showFailureDialog(failure))
      .then((result) => {
        handlingFailure = false
        if (Number(result?.response) === 0) {
          retryRenderer()
          return
        }
        quitApp()
      })
      .catch(() => {
        handlingFailure = false
        quitApp()
      })
  }
  webContents.on('did-fail-load', handleFailure)
  return () => webContents.removeListener?.('did-fail-load', handleFailure)
}
