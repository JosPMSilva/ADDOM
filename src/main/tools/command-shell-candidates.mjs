import { powershellCommandWithNativeExit } from './powershell-shell-facts.mjs'
import { resolveWindowsGitBashPath } from './terminal-session-shell.mjs'
import { resolveAutoCommandShell } from './command-tools-command-classifier.mjs'

// The interpreters run_command may spawn for a shell preference, in the order tried.
export function buildShellCandidates(shellPreference, { commandText = '', background = false, resolveGitBash = resolveWindowsGitBashPath } = {}) {
  const isWin = process.platform === 'win32'
  const encode = command => Buffer.from(powershellCommandWithNativeExit(command, { encoded: true }), 'utf16le').toString('base64')
  const pwsh = { label: 'pwsh', bin: 'pwsh.exe', args: (command, { structuredErrors = false } = {}) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...(structuredErrors
    ? ['-EncodedCommand', encode(command)] : ['-Command', powershellCommandWithNativeExit(command)])] }
  const powershell = { ...pwsh, label: 'powershell', bin: 'powershell.exe' }
  const cmd = { label: 'cmd', bin: 'cmd.exe', args: (command) => ['/d', '/s', '/c', `"${command}"`] }
  const bash = { label: 'bash', bin: 'bash', args: (command) => ['-lc', command] }
  const sh = { label: 'sh', bin: 'sh', args: (command) => ['-lc', command] }
  const wsl = { label: 'wsl', bin: 'wsl.exe', args: (command) => ['bash', '-lc', command] }
  if (isWin) {
    switch (shellPreference) {
      case 'powershell': return [pwsh, powershell]
      case 'cmd': return [cmd]
      // A bare "bash" on PATH is often System32's WSL launcher; without a distribution it answers
      // in UTF-16 with exit 1. Git Bash is found by its install path, as the terminal does.
      case 'bash':
      case 'sh': {
        const gitBash = resolveGitBash()
        return gitBash ? [{ ...bash, bin: gitBash }] : [wsl]
      }
      case 'wsl': return [wsl]
      case 'auto':
      default:
        // One interpreter per command: approval read it that way, and it never runs again in another shell.
        return resolveAutoCommandShell(commandText, { background }) === 'cmd' ? [cmd] : [pwsh, powershell]
    }
  }
  switch (shellPreference) {
    case 'powershell': return [{ ...pwsh, bin: 'pwsh' }]
    case 'cmd': return [sh]
    case 'bash': return [bash]
    case 'wsl': return [wsl]
    case 'sh': return [sh]
    case 'auto':
    default:
      return [bash, sh]
  }
}
