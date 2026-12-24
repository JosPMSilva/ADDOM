import { normalizeTerminalPlatform } from '../components/terminal/terminal-keymap.mjs'

function readRendererPlatform() {
  if (typeof navigator === 'undefined') return ''
  return navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
}

// Shortcut handlers accept Ctrl or Cmd; labels name the key the platform expects.
export function primaryModifierLabel(platform = readRendererPlatform()) {
  return normalizeTerminalPlatform(platform) === 'darwin' ? 'Cmd' : 'Ctrl'
}

export function primaryShortcut(keys, platform) {
  return `${primaryModifierLabel(platform)}+${keys}`
}
