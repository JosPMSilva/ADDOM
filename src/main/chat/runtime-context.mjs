import { getGlobalRunCommandPolicyTelemetrySnapshot } from './run-command-policy-telemetry.mjs'
import { resolveAvailableTerminalShells } from '../tools/terminal-session-shell.mjs'

export function getRuntimeContextSnapshot({ platform = process.platform, env = process.env, pathExists } = {}) {
  platform = String(platform || '')
  const isWindows = platform === 'win32'
  const isMacOS = platform === 'darwin'
  const osFamily = isWindows ? 'windows' : isMacOS ? 'macos' : 'linux'

  let shellHint = 'unknown'
  if (isWindows) {
    shellHint = 'powershell'
  } else {
    const rawShell = String(env.SHELL || '').trim()
    if (rawShell) {
      const normalized = rawShell.replace(/\\/g, '/')
      shellHint = normalized.split('/').pop() || rawShell
    }
  }

  const telemetry = getGlobalRunCommandPolicyTelemetrySnapshot()
  const terminalShells = resolveAvailableTerminalShells({ platform, env, pathExists })

  return {
    osFamily,
    platform,
    arch: String(process.arch || 'unknown'),
    pathStyle: isWindows ? 'windows' : 'posix',
    shellHint,
    runCommandDefaultShell: 'auto',
    runCommandShellOrder: isWindows ? 'pwsh, powershell; never cmd after PowerShell ran (mklink, assoc, ftype, ver, vol and background Python HTTP servers: cmd). For other cmd syntax set shell to cmd' : 'bash, sh',
    terminalDefaultShell: terminalShells[0]?.shellKind || shellHint,
    availableTerminalShells: terminalShells.map(choice => choice.id).join(', '),
    terminalToolCycles: Number(telemetry?.counters?.terminalToolCycles || 0) || 0,
    terminalWaitTimeouts: Number(telemetry?.counters?.terminalWaitTimeouts || 0) || 0,
    terminalLoopAlerts: Number(telemetry?.counters?.terminalLoopAlerts || 0) || 0,
  }
}

export function buildRuntimeContextBlock() {
  const ctx = getRuntimeContextSnapshot()
  return [
    '[ADDOM Runtime Context]',
    `os_family=${ctx.osFamily}`,
    `platform=${ctx.platform}`,
    `arch=${ctx.arch}`,
    `path_style=${ctx.pathStyle}`,
    `shell_hint=${ctx.shellHint}`,
    `run_command_default_shell=${ctx.runCommandDefaultShell}`,
    `run_command_shell_order=${ctx.runCommandShellOrder}`,
    `terminal_default_shell=${ctx.terminalDefaultShell}`,
    `available_terminal_shells=${ctx.availableTerminalShells}`,
    ...(ctx.osFamily === 'windows' ? ['Shell guidance: terminal default is cmd; choose powershell or pwsh explicitly for PowerShell syntax. Do not assume bash is installed. Windows PowerShell 5.1 does not support && or ||; use separate commands or explicit exit-code checks.'] : []),
    `terminal_tool_cycles=${ctx.terminalToolCycles}`,
    `terminal_wait_timeouts=${ctx.terminalWaitTimeouts}`,
    `terminal_loop_alerts=${ctx.terminalLoopAlerts}`,
  ].join('\n')
}
