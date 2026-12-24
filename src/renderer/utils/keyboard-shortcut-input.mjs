import {
  keyboardShortcutAria,
  keyboardShortcutLabel,
  matchesKeyboardShortcut,
  normalizeShortcutPlatform,
  resolveKeyboardShortcut,
} from '../../common/ui/keyboard-shortcuts.mjs'

// The renderer's side of the shortcut registry: the platform and the user's keyboard layout map
// (Keyboard Map API, Chromium). The map is read again when the window regains focus, since the
// user may have switched layouts meanwhile.
let layoutMap = null
let listening = false

function readPlatform() {
  if (typeof navigator === 'undefined') return ''
  return navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
}

function refreshLayoutMap() {
  const keyboard = typeof navigator === 'undefined' ? null : navigator.keyboard
  if (typeof keyboard?.getLayoutMap !== 'function') return Promise.resolve(null)
  return keyboard.getLayoutMap().then((map) => { layoutMap = map; return map }, () => null)
}

function ensureLayoutMap() {
  if (listening || typeof window === 'undefined') return
  listening = true
  void refreshLayoutMap()
  window.addEventListener('focus', () => { void refreshLayoutMap() })
}

function options() {
  ensureLayoutMap()
  return { platform: normalizeShortcutPlatform(readPlatform()), layoutMap }
}

// The cached layout map, for callers that pass their own platform (the terminal keymap).
export function currentKeyboardLayoutMap() {
  ensureLayoutMap()
  return layoutMap
}

export const matchesShortcut = (id, event) => matchesKeyboardShortcut(id, event, options())
export const resolveShortcut = (ids, event) => resolveKeyboardShortcut(ids, event, options())
export const shortcutLabel = (id) => keyboardShortcutLabel(id, options())
export const shortcutAria = (id) => keyboardShortcutAria(id, options())

// For the shortcuts dialog, which shows labels as soon as it opens: wait for the current map.
export async function loadShortcutLabelOptions() {
  ensureLayoutMap()
  await refreshLayoutMap()
  return options()
}
