import test from 'node:test'
import assert from 'node:assert/strict'
import { getRuntimeContextSnapshot, buildRuntimeContextBlock } from '../../src/main/chat/runtime-context.mjs'

test('Windows runtime separates command fallback order from interactive terminal default', () => {
  const context = getRuntimeContextSnapshot({ platform: 'win32', env: { ComSpec: 'C:\\Windows\\cmd.exe' }, pathExists: () => false })
  assert.equal(context.terminalDefaultShell, 'cmd')
  assert.match(context.runCommandShellOrder, /^pwsh, powershell; never cmd after PowerShell ran/)
  assert.equal(context.availableTerminalShells, 'default, cmd')
  if (process.platform === 'win32') assert.match(buildRuntimeContextBlock(), /Do not assume bash is installed/)
})

test('Unix runtime preserves the actual interactive shell instead of promising PowerShell', () => {
  const context = getRuntimeContextSnapshot({ platform: 'linux', env: { SHELL: '/bin/zsh' }, pathExists: () => false })
  assert.equal(context.terminalDefaultShell, 'zsh')
  assert.equal(context.runCommandShellOrder, 'bash, sh')
})
