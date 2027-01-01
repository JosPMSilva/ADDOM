import fs from 'node:fs'
import path from 'node:path'

function validBounds(bounds) {
  return (
    bounds &&
    ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(bounds[key])) &&
    bounds.width > 0 &&
    bounds.height > 0
  )
}

export function readWindowState(statePath) {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    return validBounds(saved?.bounds) ? saved : null
  } catch {
    return null
  }
}

/** Closing the window, also with Alt+F4, leaves ADDOM in the tray with its page alive; only quitting ends it. */
export function installWindowClose(window, statePath, { isReadyToExit, onHidden }) {
  window.on('close', (event) => {
    saveWindowState(statePath, window)
    if (isReadyToExit()) return
    event.preventDefault()
    window.hide()
    onHidden()
  })
}

export function saveWindowState(statePath, window) {
  if (!window || window.isDestroyed()) return
  const bounds = window.getNormalBounds()
  if (!validBounds(bounds)) return
  const tempPath = `${statePath}.tmp`
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(
      tempPath,
      JSON.stringify({ bounds, maximized: window.isMaximized(), fullscreen: window.isFullScreen() }),
    )
    fs.renameSync(tempPath, statePath)
  } catch {
    try {
      fs.unlinkSync(tempPath)
    } catch {
      /* Window-state persistence is best effort. */
    }
  }
}

export function resolveWindowLaunchState(
  saved,
  { workArea, displayBounds, defaultFullscreen = false, minWidth = 1000, minHeight = 600 } = {},
) {
  const fullscreen = saved ? saved.fullscreen === true : defaultFullscreen
  const maximized = !fullscreen && (saved ? saved.maximized === true : true)
  const target = fullscreen ? displayBounds : workArea
  if (fullscreen || !validBounds(saved?.bounds) || !validBounds(workArea)) {
    return { bounds: target, maximized, fullscreen }
  }
  const width = Math.min(workArea.width, Math.max(minWidth, Math.round(saved.bounds.width)))
  const height = Math.min(workArea.height, Math.max(minHeight, Math.round(saved.bounds.height)))
  const bounds = {
    width,
    height,
    x: Math.min(workArea.x + workArea.width - width, Math.max(workArea.x, Math.round(saved.bounds.x))),
    y: Math.min(workArea.y + workArea.height - height, Math.max(workArea.y, Math.round(saved.bounds.y))),
  }
  return { bounds, maximized, fullscreen }
}

export function applyWindowLaunchState(window, state = {}) {
  if (!window || window.isDestroyed()) return
  if (state.fullscreen && !window.isFullScreen?.()) window.setFullScreen(true)
  else if (state.maximized && !window.isMaximized?.()) window.maximize()
}
