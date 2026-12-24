import { resolveKeyboardShortcut } from './keyboard-shortcuts.mjs'

export const UI_ZOOM_MIN = 0.5
export const UI_ZOOM_MAX = 3
export const UI_ZOOM_STEP = 0.1
export const DEFAULT_UI_ZOOM_FACTOR = 1

export function normalizeUiZoomFactor(value, fallback = DEFAULT_UI_ZOOM_FACTOR) {
  const numeric = value === '' || value == null ? NaN : Number(value)
  const factor = Number.isFinite(numeric) ? numeric : Number(fallback) || DEFAULT_UI_ZOOM_FACTOR
  return Math.round(Math.min(UI_ZOOM_MAX, Math.max(UI_ZOOM_MIN, factor)) * 100) / 100
}

const ZOOM_ACTIONS = Object.freeze({ 'app.zoomIn': 'in', 'app.zoomOut': 'out', 'app.zoomReset': 'reset' })

// Electron's before-input-event Input; the keys follow the shortcut registry's layout rules.
export function resolveApplicationZoomShortcut(input = {}, platform = '') {
  if (input.type !== 'keyDown') return ''
  return ZOOM_ACTIONS[resolveKeyboardShortcut(Object.keys(ZOOM_ACTIONS), input, { platform })] || ''
}
