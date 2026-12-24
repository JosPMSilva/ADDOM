import fs from 'node:fs'
import { Menu, Tray, nativeImage } from 'electron'
import { getNativeDialogStrings } from './native-dialog-locale.mjs'

/**
 * Creates the tray icon. Its menu follows the interface language: call refresh() after the
 * language changes, since a built menu keeps the labels it was created with.
 */
export function createAppTray({
  iconPath,
  getMainWindow,
  createMainWindow,
  closeStartupSplashWindow,
  logStartupEvent,
  quit,
  hintMarkerPath = '',
}) {
  // Load the bundled tray icon; fall back to empty image if missing (dev env)
  let icon
  try {
    icon = nativeImage.createFromPath(iconPath)
    if (icon.isEmpty()) icon = nativeImage.createEmpty()
  } catch {
    icon = nativeImage.createEmpty()
  }
  const tray = new Tray(icon)

  const showMainWindow = (eventName) => {
    const mainWindow = getMainWindow()
    if (!mainWindow) return false
    logStartupEvent(eventName)
    closeStartupSplashWindow()
    mainWindow.show()
    mainWindow.focus()
    return true
  }

  const refresh = () => {
    if (tray.isDestroyed?.()) return
    const strings = getNativeDialogStrings()
    tray.setContextMenu(Menu.buildFromTemplate([
      {
        label: strings.trayOpen,
        click: () => { if (!showMainWindow('tray.open.click')) createMainWindow() },
      },
      { type: 'separator' },
      {
        label: strings.quit,
        click: () => quit(),
      },
    ]))
  }

  tray.setToolTip('ADDOM')
  refresh()
  tray.on('double-click', () => { showMainWindow('tray.double-click') })

  // The first time the window closes to the tray, a Windows notification says ADDOM is still
  // running and where Quit is. A marker in the profile, written once it has shown, makes it once
  // per profile; a notification held back by quiet hours is offered again at the next close.
  tray.on('balloon-show', () => {
    if (!hintMarkerPath) return
    try { fs.writeFileSync(hintMarkerPath, '') } catch { /* shown again next time */ }
  })
  const hintHiddenToTray = () => {
    if (process.platform !== 'win32' || !hintMarkerPath || typeof tray.displayBalloon !== 'function' || tray.isDestroyed?.()) return false
    try { if (fs.existsSync(hintMarkerPath)) return false } catch { return false }
    const strings = getNativeDialogStrings()
    tray.displayBalloon({ title: strings.trayHiddenTitle, content: strings.trayHiddenContent, iconType: 'info', respectQuietTime: true })
    return true
  }
  return { tray, refresh, hintHiddenToTray }
}
