// Every keyboard shortcut ADDOM defines, in one list. Handlers match through it and the shortcuts
// dialog, the command palette and aria-keyshortcuts read their labels from it, so what is shown
// is what the keys do.
//
// Keyboard layouts (W3C UI Events `key` and `code` values; MDN KeyboardEvent.code):
// - A letter matches the letter the key types (`key`), so Ctrl+Z is the key marked Z on a
//   QWERTZ or AZERTY keyboard. On a non-Latin layout (Cyrillic, Greek, ...) the key types another
//   letter, so the physical key (`code`) is used instead. Without Alt that is only when the typed
//   letter is not ASCII; with Alt it also needs the layout map to say the key's own letter is the
//   one typed, so an AltGr character (Windows sends AltGr as Ctrl+Alt) never fires a shortcut.
// - A character meant for its meaning (zoom + and -, the / of the shortcuts list) matches the
//   character typed, however the layout reaches it; Shift may be needed for it.
// - Other punctuation (\ . [ ] `) is a position on the keyboard: it matches the physical key and
//   its label is what the user's layout prints there (Keyboard Map API, getLayoutMap()).
// - Named keys (Enter, Escape, Tab, arrows, F6) are the same on every layout.

const PLATFORM_KEYS = ['darwin', 'win32', 'linux']

const chord = (spec) => Object.freeze(spec)

// via: 'app' — matched by ADDOM through this module.
//      'local' — a named key handled where it applies (composer, lists); listed for the dialog.
//      'monaco' — a Monaco editor command; Monaco matches it itself.
export const KEYBOARD_SHORTCUTS = Object.freeze([
  // App-wide
  { id: 'app.commandPalette', area: 'app', via: 'app', chords: [chord({ primary: true, shift: true, key: 'p' })] },
  { id: 'app.shortcuts', area: 'app', via: 'app', notInside: ['editor', 'terminal'], chords: [chord({ primary: true, shift: 'any', key: '/' })] },
  { id: 'app.focusComposer', area: 'app', via: 'app', chords: [chord({ primary: true, alt: true, key: 'c' })] },
  { id: 'app.openTerminal', area: 'app', via: 'app', chords: [chord({ primary: true, alt: true, key: 't' })] },
  // The keys VS Code uses for its left and right side bars.
  { id: 'app.toggleProjects', area: 'app', via: 'app', notInside: ['terminal'], chords: [chord({ primary: true, key: 'b' })] },
  { id: 'app.toggleSidePanel', area: 'app', via: 'app', chords: [chord({ primary: true, alt: true, key: 'b' })] },
  { id: 'app.zoomIn', area: 'app', via: 'app', chords: [chord({ primary: true, shift: 'any', key: ['+', '='], display: '+' })] },
  { id: 'app.zoomOut', area: 'app', via: 'app', chords: [chord({ primary: true, shift: 'any', key: '-' })] },
  { id: 'app.zoomReset', area: 'app', via: 'app', chords: [chord({ primary: true, shift: 'any', key: '0' })] },

  // Composer
  { id: 'composer.send', area: 'composer', via: 'local', chords: [chord({ named: 'Enter' }), chord({ primary: true, named: 'Enter' })] },
  { id: 'composer.newLine', area: 'composer', via: 'local', chords: [chord({ shift: true, named: 'Enter' })] },
  { id: 'composer.queue', area: 'composer', via: 'local', chords: [chord({ named: 'Tab' })] },
  { id: 'composer.recall', area: 'composer', via: 'local', chords: [chord({ named: 'ArrowUp' }), chord({ named: 'ArrowDown' })] },
  { id: 'composer.history', area: 'composer', via: 'app', chords: [chord({ primary: true, key: 'r' })] },
  { id: 'composer.setAside', area: 'composer', via: 'app', chords: [chord({ primary: true, key: 's' })] },
  { id: 'composer.stop', area: 'composer', via: 'local', chords: [chord({ named: 'Escape' })] },
  { id: 'composer.nextMode', area: 'composer', via: 'app', chords: [chord({ primary: true, code: 'Period' })] },
  { id: 'composer.menus', area: 'composer', via: 'local', chords: [chord({ named: 'ArrowUp' }), chord({ named: 'ArrowDown' }), chord({ named: 'Enter' }), chord({ named: 'Tab' })] },

  // Chat
  { id: 'chat.approve', area: 'chat', via: 'local', chords: [chord({ named: 'Enter' })] },
  { id: 'chat.deny', area: 'chat', via: 'local', chords: [chord({ named: 'Escape' })] },
  { id: 'chat.contextMenu', area: 'chat', via: 'local', chords: [chord({ named: 'ContextMenu' }), chord({ shift: true, named: 'F10' })] },
  { id: 'chat.closeTab', area: 'chat', via: 'local', chords: [chord({ named: 'Delete' })] },
  { id: 'chat.moveTab', area: 'chat', via: 'local', chords: [chord({ alt: true, shift: true, named: 'ArrowLeft' }), chord({ alt: true, shift: true, named: 'ArrowRight' })] },
  { id: 'chat.findNext', area: 'chat', via: 'local', chords: [chord({ named: 'Enter' }), chord({ shift: true, named: 'Enter' })] },

  // Browser
  { id: 'browser.focusAddress', area: 'browser', via: 'app', chords: [chord({ ctrl: true, key: 'l' }), chord({ named: 'F6' })] },

  // Editor
  { id: 'editor.save', area: 'editor', via: 'app', chords: [chord({ primary: true, key: 's' })] },
  { id: 'editor.quickOpen', area: 'editor', via: 'app', chords: [chord({ primary: true, key: 'p' })] },
  { id: 'editor.searchProject', area: 'editor', via: 'app', chords: [chord({ primary: true, shift: true, key: 'f' })] },
  { id: 'editor.openToSide', area: 'editor', via: 'app', chords: [chord({ primary: true, code: 'Backslash' })] },
  { id: 'editor.reopenTab', area: 'editor', via: 'app', chords: [chord({ primary: true, shift: true, key: 't' })] },
  { id: 'editor.format', area: 'editor', via: 'monaco', chords: [chord({ shift: true, alt: true, key: 'f' })] },
  { id: 'editor.markdownPreview', area: 'editor', via: 'monaco', chords: [chord({ primary: true, shift: true, key: 'v' })] },
  { id: 'editor.suggest', area: 'editor', via: 'monaco', chords: [chord({ primary: true, key: 'i' })] },
  { id: 'editor.acceptSuggestion', area: 'editor', via: 'monaco', chords: [chord({ alt: true, named: 'ArrowRight' })] },
  { id: 'editor.wordWrap', area: 'editor', via: 'monaco', chords: [chord({ alt: true, key: 'z' })] },
  { id: 'editor.moveTab', area: 'editor', via: 'local', chords: [chord({ alt: true, shift: true, named: 'ArrowLeft' }), chord({ alt: true, shift: true, named: 'ArrowRight' })] },
  { id: 'editor.closeTab', area: 'editor', via: 'local', chords: [chord({ named: 'Delete' })] },

  // Terminal (macOS uses Cmd for the clipboard; Windows and Linux keep Ctrl+C for the shell)
  { id: 'terminal.cutSelection', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, key: 'x', platforms: ['win32', 'linux'] }), chord({ primary: true, key: 'x', platforms: ['darwin'] })] },
  { id: 'terminal.copySelection', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, key: 'c', platforms: ['win32', 'linux'] }), chord({ primary: true, key: 'c', platforms: ['darwin'] })] },
  { id: 'terminal.pasteClipboard', area: 'terminal', via: 'app', chords: [chord({ primary: true, key: 'v', platforms: ['win32', 'darwin'] }), chord({ primary: true, shift: true, key: 'v', platforms: ['win32', 'linux'] })] },
  { id: 'terminal.find', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, key: 'f' })] },
  { id: 'terminal.clear', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, key: 'k' })] },
  { id: 'terminal.newTerminal', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, code: 'Backquote' })] },
  { id: 'terminal.closeTerminal', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, key: 'w' })] },
  { id: 'terminal.previousSession', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, code: 'BracketLeft' })] },
  { id: 'terminal.nextSession', area: 'terminal', via: 'app', chords: [chord({ primary: true, shift: true, code: 'BracketRight' })] },
])

export const KEYBOARD_SHORTCUT_AREAS = Object.freeze(['app', 'composer', 'chat', 'browser', 'editor', 'terminal'])

const BY_ID = new Map(KEYBOARD_SHORTCUTS.map((shortcut) => [shortcut.id, shortcut]))

export function normalizeShortcutPlatform(platform = '') {
  const value = String(platform || '').toLowerCase()
  if (PLATFORM_KEYS.includes(value)) return value
  if (/mac|darwin|iphone|ipad/.test(value)) return 'darwin'
  if (/win/.test(value)) return 'win32'
  return value ? 'linux' : 'win32'
}

// One shape for DOM KeyboardEvents and Electron's before-input-event Input.
export function normalizeKeyInput(input = {}) {
  return {
    key: String(input.key ?? ''),
    code: String(input.code ?? ''),
    ctrl: input.ctrlKey === true || input.control === true,
    alt: input.altKey === true || input.alt === true,
    shift: input.shiftKey === true || input.shift === true,
    meta: input.metaKey === true || input.meta === true,
  }
}

function chordsFor(shortcut, platform) {
  return shortcut.chords.filter((entry) => !entry.platforms || entry.platforms.includes(platform))
}

const isAsciiChar = (value) => /^[\x20-\x7e]$/.test(value)
const isSingleChar = (value) => [...value].length === 1

function modifiersMatch(entry, input, platform) {
  const mac = platform === 'darwin'
  const wantCtrl = entry.ctrl === true || (entry.primary === true && !mac)
  const wantMeta = entry.primary === true && mac
  if (input.ctrl !== wantCtrl || input.meta !== wantMeta) return false
  if (input.alt !== (entry.alt === true)) return false
  return entry.shift === 'any' || input.shift === (entry.shift === true)
}

function keyMatches(entry, input, layoutMap) {
  if (entry.named) return input.key === entry.named
  if (entry.code) return input.code === entry.code
  const wanted = Array.isArray(entry.key) ? entry.key : [entry.key]
  const typed = input.key.toLowerCase()
  if (wanted.includes(typed)) return true
  const [first] = wanted
  if (/^[a-z]$/.test(first)) {
    if (input.code !== `Key${first.toUpperCase()}` || !isSingleChar(typed) || isAsciiChar(typed)) return false
    // A non-Latin layout types its own letter on this key. With Alt held the character may come
    // from AltGr instead, so the layout map must confirm it is the key's own letter.
    return !input.alt || String(layoutMap?.get?.(input.code) || '').toLowerCase() === typed
  }
  // AZERTY types à on the 0 key without Shift; the physical key still means 0.
  if (/^[0-9]$/.test(first)) return input.code === `Digit${first}` && !input.alt
  return false
}

export function matchesKeyboardShortcut(id, rawInput, { platform = '', layoutMap = null } = {}) {
  const shortcut = BY_ID.get(id)
  if (!shortcut) return false
  const input = normalizeKeyInput(rawInput)
  const os = normalizeShortcutPlatform(platform)
  return chordsFor(shortcut, os).some((entry) => modifiersMatch(entry, input, os) && keyMatches(entry, input, layoutMap))
}

// The first of `ids` the press matches, or ''.
export function resolveKeyboardShortcut(ids, rawInput, options = {}) {
  return ids.find((id) => matchesKeyboardShortcut(id, rawInput, options)) || ''
}

const US_LEGENDS = Object.freeze({
  Backslash: '\\', Period: '.', Comma: ',', Slash: '/', BracketLeft: '[', BracketRight: ']', Backquote: '`',
  Minus: '-', Equal: '=', Semicolon: ';', Quote: '\'',
})
const NAMED_LABELS = Object.freeze({
  Enter: 'Enter', Escape: 'Esc', Tab: 'Tab', Delete: 'Delete', ContextMenu: 'Menu', F6: 'F6', F10: 'F10',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
})

function keyLabel(entry, layoutMap) {
  if (entry.named) return NAMED_LABELS[entry.named] || entry.named
  if (entry.code) {
    const printed = String(layoutMap?.get?.(entry.code) || '')
    return (printed || US_LEGENDS[entry.code] || entry.code).toUpperCase()
  }
  const key = entry.display || (Array.isArray(entry.key) ? entry.key[0] : entry.key)
  return key.toUpperCase()
}

function chordParts(entry, platform, layoutMap) {
  const mac = platform === 'darwin'
  const parts = []
  if (entry.ctrl === true || (entry.primary === true && !mac)) parts.push('Ctrl')
  if (entry.primary === true && mac) parts.push('Cmd')
  if (entry.alt === true) parts.push(mac ? 'Option' : 'Alt')
  if (entry.shift === true) parts.push('Shift')
  parts.push(keyLabel(entry, layoutMap))
  return parts
}

// Each chord as its parts, e.g. [['Ctrl', 'Shift', 'P']], for key caps in the UI.
export function keyboardShortcutChords(id, { platform = '', layoutMap = null } = {}) {
  const shortcut = BY_ID.get(id)
  if (!shortcut) return []
  const os = normalizeShortcutPlatform(platform)
  return chordsFor(shortcut, os).map((entry) => chordParts(entry, os, layoutMap))
}

// "Ctrl+Shift+P", or the first chord when there are several.
export function keyboardShortcutLabel(id, options = {}) {
  const [first] = keyboardShortcutChords(id, options)
  return first ? first.join('+') : ''
}

const ARIA_MODIFIERS = Object.freeze({ Ctrl: 'Control', Cmd: 'Meta', Option: 'Alt' })
const ARIA_NAMED = Object.freeze({ Esc: 'Escape', '↑': 'ArrowUp', '↓': 'ArrowDown', '←': 'ArrowLeft', '→': 'ArrowRight', Menu: 'ContextMenu' })

// WAI-ARIA aria-keyshortcuts: space-separated chords, modifiers first, Control/Alt/Shift/Meta names.
export function keyboardShortcutAria(id, options = {}) {
  return keyboardShortcutChords(id, options)
    .map((parts) => parts.map((part, index) => (index < parts.length - 1 ? (ARIA_MODIFIERS[part] || part) : (ARIA_NAMED[part] || part))).join('+'))
    .join(' ')
}
