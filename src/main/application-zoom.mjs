import { getSettings, setSettingsPatch } from './settings.mjs'
import { sendVersioned } from './ipc/ipc-versioning.mjs'
import {
  DEFAULT_UI_ZOOM_FACTOR,
  normalizeUiZoomFactor,
  resolveApplicationZoomShortcut,
  UI_ZOOM_STEP,
} from '../common/ui/application-zoom.mjs'

const installedWindows = new Map()
let shortcutWriteQueue = Promise.resolve()

export function applyApplicationZoom(factor) {
  const normalized = normalizeUiZoomFactor(factor)
  for (const [contents, state] of installedWindows) {
    if (contents.isDestroyed()) continue
    state.factor = normalized
    contents.setZoomFactor(normalized)
  }
}

/** The saved zoom, for a window's webPreferences.zoomFactor (Electron's default is 1.0). */
export function savedApplicationZoomFactor(readSettings = getSettings) {
  return normalizeUiZoomFactor(readSettings()?.uiZoomFactor)
}

// Main-process interception keeps shortcuts available while editors and terminals own keyboard focus.
export function installApplicationZoom(contents, {
  getSettings: readSettings = getSettings,
  setSettingsPatch: writeSettings = setSettingsPatch,
  onError = (error) => console.error('[application-zoom]', error),
} = {}) {
  if (!contents || installedWindows.has(contents)) return
  const state = { factor: normalizeUiZoomFactor(readSettings()?.uiZoomFactor) }
  installedWindows.set(contents, state)
  const applySaved = () => {
    if (contents.isDestroyed()) return
    state.factor = normalizeUiZoomFactor(readSettings()?.uiZoomFactor)
    contents.setZoomFactor(state.factor)
  }
  const handleInput = (event, input) => {
    const action = resolveApplicationZoomShortcut(input, process.platform)
    if (!action) return undefined
    event.preventDefault()
    const update = async () => {
      if (contents.isDestroyed()) return
      const factor = normalizeUiZoomFactor(action === 'reset' ? DEFAULT_UI_ZOOM_FACTOR : state.factor + (action === 'in' ? UI_ZOOM_STEP : -UI_ZOOM_STEP))
      const settings = await writeSettings({ uiZoomFactor: factor })
      applyApplicationZoom(settings.uiZoomFactor)
      for (const target of installedWindows.keys()) {
        if (!target.isDestroyed()) sendVersioned(target, 'settings:updated', { changedKeys: ['uiZoomFactor'], settings })
      }
    }
    const queued = shortcutWriteQueue.then(update, update)
    shortcutWriteQueue = queued.catch(onError)
    return shortcutWriteQueue
  }
  const dispose = () => {
    installedWindows.delete(contents)
    contents.removeListener('did-finish-load', applySaved)
    contents.removeListener('before-input-event', handleInput)
  }
  contents.on('did-finish-load', applySaved)
  contents.on('before-input-event', handleInput)
  contents.once('destroyed', dispose)
  applySaved()
}
