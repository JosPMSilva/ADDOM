import { spawn } from 'node:child_process'

const quoteForCmd = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`

/**
 * Starts a language tool. Windows runs .cmd and .bat files only through a shell, and Node joins a
 * shell's arguments without escaping them (nodejs.org/api/deprecations.html#DEP0190), so a project
 * folder named "a & b" would end the command early and run the rest. The whole line goes quoted.
 */
export function spawnEditorTool(command, args = [], options = {}, spawnProcess = spawn) {
  const list = Array.isArray(args) ? args : []
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
    return spawnProcess([command, ...list].map(quoteForCmd).join(' '), { ...options, shell: true })
  }
  return spawnProcess(command, list, { ...options, shell: false })
}
