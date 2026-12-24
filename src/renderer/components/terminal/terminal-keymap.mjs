import {
  keyboardShortcutLabel,
  matchesKeyboardShortcut,
  normalizeShortcutPlatform,
} from '../../../common/ui/keyboard-shortcuts.mjs'
import { currentKeyboardLayoutMap } from '../../utils/keyboard-shortcut-input.mjs'

export const TERMINAL_KEY_ACTIONS = Object.freeze({
  cutSelection: 'cutSelection',
  copySelection: 'copySelection',
  pasteClipboard: 'pasteClipboard',
  find: 'find',
  clear: 'clear',
  newTerminal: 'newTerminal',
  closeTerminal: 'closeTerminal',
  switchPreviousSession: 'switchPreviousSession',
  switchNextSession: 'switchNextSession',
})

// The terminal's actions are the shortcut registry's terminal.* entries.
const REGISTRY_IDS = Object.freeze({
  cutSelection: 'terminal.cutSelection',
  copySelection: 'terminal.copySelection',
  pasteClipboard: 'terminal.pasteClipboard',
  find: 'terminal.find',
  clear: 'terminal.clear',
  newTerminal: 'terminal.newTerminal',
  closeTerminal: 'terminal.closeTerminal',
  switchPreviousSession: 'terminal.previousSession',
  switchNextSession: 'terminal.nextSession',
})

export { isTerminalGeneratedReply } from '../../../common/terminal/terminal-reply.mjs'

export function normalizeTerminalPlatform(platform = '') {
  return String(platform || '').trim() ? normalizeShortcutPlatform(platform) : ''
}

function isKeyboardShortcutCandidate(event = null) {
  if (!event || typeof event !== 'object') return false
  if (event.defaultPrevented === true) return false
  return String(event.type || 'keydown').trim().toLowerCase() === 'keydown'
}

export function getTerminalShortcutLabels(platform = '') {
  const options = { platform, layoutMap: currentKeyboardLayoutMap() }
  return Object.fromEntries(Object.entries(REGISTRY_IDS).map(([action, id]) => [action, keyboardShortcutLabel(id, options)]))
}

export function resolveTerminalKeyAction(event = null, platform = '') {
  if (!isKeyboardShortcutCandidate(event)) return null
  const options = { platform, layoutMap: currentKeyboardLayoutMap() }
  const action = Object.keys(REGISTRY_IDS).find((name) => matchesKeyboardShortcut(REGISTRY_IDS[name], event, options))
  return action ? { id: TERMINAL_KEY_ACTIONS[action] } : null
}
