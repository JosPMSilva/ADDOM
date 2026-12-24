import test from 'node:test'
import assert from 'node:assert/strict'

import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { TERMINAL_SESSION_TOOLS } from '../../src/main/tools/tool-definitions-terminal.mjs'
import { buildTerminalSessionPolicy } from '../../src/main/tools/terminal-session-policy.mjs'
import { executablePathExists, resolveAvailableTerminalShells, resolveTerminalShellLaunch } from '../../src/main/tools/terminal-session-shell.mjs'

test('Windows terminal schema offers only installed policy-supported shells and describes its default', async () => {
  const runtime = { status: 'supported', platform: 'win32', availableShells: [
    { id: 'default', shellKind: 'cmd' }, { id: 'cmd', shellKind: 'cmd' },
    { id: 'powershell', shellKind: 'powershell' }, { id: 'git-bash', shellKind: 'bash' }, { id: 'wsl', shellKind: 'wsl' },
  ] }
  const tool = toAISDKTools('ask', true, { terminalSessionRuntimeHealth: runtime }).terminal_session_open
  assert.deepEqual(tool.inputSchema.jsonSchema.properties.shell.enum.filter((value) => value !== null), ['default', 'auto', 'cmd', 'powershell'])
  assert.match(tool.inputSchema.jsonSchema.properties.shell.description, /default.*cmd/)
  assert.match(tool.description, /PowerShell 5.1.*&&/)
  assert.equal((await tool.inputSchema.validate({ shell: 'bash' })).success, false)
  assert.equal((await tool.inputSchema.validate({ shell: 'pwsh' })).success, false)
  assert.equal((await tool.inputSchema.validate({ shell: 'powershell' })).success, true)
  assert.equal((await tool.inputSchema.validate({ shell: null })).success, true)
})

test('POSIX terminal schema offers supported installed zsh without changing canonical schemas', async () => {
  const canonical = TERMINAL_SESSION_TOOLS.find((tool) => tool.name === 'terminal_session_open').parameters.properties.shell.enum
  const prior = [...canonical]
  const tool = toAISDKTools('ask', false, { terminalSessionRuntimeHealth: { status: 'supported', platform: 'darwin', availableShells: [
    { id: 'default', shellKind: 'zsh' }, { id: 'zsh', shellKind: 'zsh' }, { id: 'sh', shellKind: 'sh' },
  ] } }).terminal_session_open
  assert.deepEqual(tool.inputSchema.jsonSchema.properties.shell.enum.filter((value) => value !== null), ['default', 'auto', 'zsh', 'sh'])
  assert.equal((await tool.inputSchema.validate({ shell: 'zsh' })).success, true)
  assert.equal((await tool.inputSchema.validate({ shell: 'powershell' })).success, false)
  assert.equal((await tool.inputSchema.validate({ shell: 'bash' })).success, false)
  assert.deepEqual(canonical, prior)
})

const windowsOptions = {
  platform: 'win32',
  env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
  pathExists: (candidate) => String(candidate).toLowerCase() === 'c:\\windows\\system32\\cmd.exe',
}

test('unsupported and missing terminal shell policies name the available recovery choices', () => {
  for (const [shell, reason] of [['bash', 'unsupported_terminal_shell'], ['pwsh', 'terminal_shell_unavailable']]) {
    const policy = buildTerminalSessionPolicy({ ...windowsOptions, toolName: 'terminal_session_open', toolInput: { shell }, projectFolder: process.cwd() })
    assert.equal(policy.policyDecision, 'deny')
    assert.equal(policy.reasons.includes(reason), true)
    assert.match(policy.hints.join('\n'), /Available interactive shells: default, auto, cmd/)
  }
})

test('runtime unavailable and unsupported shell errors list usable choices', () => {
  for (const shell of ['wsl', 'bash']) {
    assert.throws(() => resolveTerminalShellLaunch({ ...windowsOptions, shell }), (error) => {
      assert.match(error.message, /Available interactive shells: default, auto, cmd/)
      assert.deepEqual(error.availableShells, ['default', 'auto', 'cmd'])
      return true
    })
  }
})

test('a Store-installed pwsh on PATH counts as installed although stat cannot follow its alias', () => {
  const windowsApps = 'C:\\Users\\example\\AppData\\Local\\Microsoft\\WindowsApps'
  const alias = `${windowsApps}\\pwsh.exe`
  const fsImpl = {
    existsSync: () => false,
    lstatSync: (candidate) => {
      if (candidate !== alias) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      return { isSymbolicLink: () => true }
    },
  }
  assert.equal(executablePathExists(alias, { fsImpl }), true)
  assert.equal(executablePathExists('C:\\nowhere\\pwsh.exe', { fsImpl }), false)

  const pathExists = (candidate) => String(candidate).toLowerCase() === 'c:\\windows\\system32\\cmd.exe'
    || executablePathExists(candidate, { fsImpl })
  const shells = resolveAvailableTerminalShells({
    platform: 'win32',
    env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe', PATH: `C:\\Windows\\System32;${windowsApps}`, PATHEXT: '.EXE' },
    pathExists,
  })
  assert.deepEqual(shells.find((choice) => choice.id === 'pwsh')?.file, alias)
})
