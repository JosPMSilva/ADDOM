import { onVersioned, sendVersioned } from './ipc/ipc-versioning.mjs'

export const NOTIFICATION_CLICKED_CHANNEL = 'window:notification-clicked'
const MAX_KEPT = 20
const clip = (value, length) => String(value ?? '').replace(/[^\S\n]+/g, ' ').trim().slice(0, length)

// A tray-hidden or minimized window comes back, and gets the keyboard.
export function bringWindowForward(window) {
  if (!window || window.isDestroyed?.()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

/**
 * System notifications for the app window. The main process sends them: the window itself has no
 * web permissions, notifications included. Nothing is shown while the window has the focus.
 */
export function registerAttentionNotifications({ ipcMain, app, Notification, getMainWindow, platform = process.platform, isStoreApp = process.windowsStore === true, appId = 'app.addom.desktop' }) {
  // Windows shows a desktop app's notification only when the app names the ID of its Start menu
  // shortcut, which is the installer's appId. A Store package has its own.
  if (platform === 'win32' && !isStoreApp) app.setAppUserModelId(appId)
  // An unreferenced notification can be collected, and its click with it.
  const shown = new Map()

  onVersioned(ipcMain, 'window:notify', (event, payload) => {
    const window = getMainWindow(), id = clip(payload?.id, 200), title = clip(payload?.title, 120)
    if (!window || window.isDestroyed?.() || event?.sender !== window.webContents) return
    if (!id || !title || window.isFocused() || !Notification.isSupported()) return
    const notification = new Notification({ title, body: clip(payload?.body, 300) })
    shown.get(id)?.close()
    shown.set(id, notification)
    if (shown.size > MAX_KEPT) shown.delete(shown.keys().next().value)
    notification.on('click', () => {
      shown.delete(id)
      const current = getMainWindow()
      if (!current || current.isDestroyed?.()) return
      bringWindowForward(current)
      sendVersioned(current.webContents, NOTIFICATION_CLICKED_CHANNEL, { id })
    })
    notification.on('failed', (_event, error) => {
      shown.delete(id)
      console.warn('[notifications] Windows did not show a notification:', error)
    })
    notification.show()
  })
  // Once its question is answered, a notification says nothing true any more.
  onVersioned(ipcMain, 'window:dismiss-notification', (_event, payload) => {
    const id = clip(payload?.id, 200)
    shown.get(id)?.close()
    shown.delete(id)
  })
}
