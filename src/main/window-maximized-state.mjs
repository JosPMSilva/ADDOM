export const WINDOW_MAXIMIZED_CHANGED_CHANNEL = 'window:maximized-changed'

// The title bar shows Restore while the window is maximized. Snap, a title bar double-click and keyboard shortcuts
// change the state without its button, so the window's own events drive it.
export function installWindowMaximizedBroadcast(window, sendVersioned) {
  const notify = () => {
    if (window.isDestroyed?.()) return
    sendVersioned(window.webContents, WINDOW_MAXIMIZED_CHANGED_CHANNEL, { maximized: window.isMaximized() === true })
  }
  window.on('maximize', notify)
  window.on('unmaximize', notify)
}
