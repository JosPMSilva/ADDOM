import test from 'node:test'
import assert from 'node:assert/strict'

import { attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const projectFolder = process.cwd()
const writePolicy = {
  type: 'terminal_session_policy_v1',
  action: 'write',
  actor: 'model',
  policyDecision: 'allow',
  resolvedCwd: projectFolder,
}
const attach = (toolInput, policy = writePolicy) => attachSubmittedTerminalCommand(policy, {
  toolInput,
  projectFolder,
  permissionMode: 'ask',
})

test('long terminal submissions analyse risky suffixes and preserve refusals', () => {
  const commands = [
    `git status${' '.repeat(2100)}; git push --force`,
    `npm install${' '.repeat(2100)}-g thing`,
  ]
  for (const command of commands) for (const permissionMode of ['ask', 'autonomy']) {
    const policy = attachSubmittedTerminalCommand(writePolicy, {
      toolInput: { data: command, submit: true }, projectFolder, permissionMode,
    })
    assert.equal(resolveToolApprovalPromptDecision({
      toolName: 'terminal_session_write', permissionMode, approvalPolicy: policy,
    }).action, command.includes('install') ? 'deny' : 'prompt')
    assert.equal(policy.submittedCommand.command, command)
  }
})

test('a submitted terminal write carries the command analysis run_command uses', () => {
  const risky = attach({ sessionId: 'term_1', data: 'Remove-Item -Recurse -Force build', submit: true })
  assert.equal(risky.submittedCommand.command, 'Remove-Item -Recurse -Force build')
  assert.equal(risky.submittedCommand.commandClass, 'unknown_or_high_risk')

  const readOnly = attach({ sessionId: 'term_1', data: 'git status', submit: true })
  assert.equal(readOnly.submittedCommand.commandClass, 'project_readonly_shell')
})

test('text that ends with Enter counts as a submitted command even without submit', () => {
  const policy = attach({ sessionId: 'term_1', data: 'npm test\r' })
  assert.equal(policy.submittedCommand.command, 'npm test')
  assert.equal(policy.submittedCommand.commandClass, 'project_build_test')
})

test('literal input, user writes and other terminal actions are left unchanged', () => {
  assert.equal(attach({ sessionId: 'term_1', data: 'y' }), writePolicy)
  const userPolicy = { ...writePolicy, actor: 'user' }
  assert.equal(attach({ sessionId: 'term_1', data: 'ls', submit: true }, userPolicy), userPolicy)
  const signalPolicy = { ...writePolicy, action: 'signal' }
  assert.equal(attach({ sessionId: 'term_1', data: 'ls', submit: true }, signalPolicy), signalPolicy)
  const deniedPolicy = { ...writePolicy, policyDecision: 'deny' }
  assert.equal(attach({ sessionId: 'term_1', data: 'ls', submit: true }, deniedPolicy), deniedPolicy)
  assert.equal(attach({ data: 'ls', submit: true }, null), null)
})

test('text typed earlier without Enter is analysed together with the submission', () => {
  const policy = attachSubmittedTerminalCommand(writePolicy, {
    toolInput: { sessionId: 'term_1', data: 'git status', submit: true },
    projectFolder,
    permissionMode: 'ask',
    pendingInput: 'Remove-Item -Recurse -Force build; ',
  })
  assert.equal(policy.submittedCommand.command, 'Remove-Item -Recurse -Force build; git status')
  assert.notEqual(policy.submittedCommand.commandClass, 'project_readonly_shell')

  const enterOnly = attachSubmittedTerminalCommand(writePolicy, {
    toolInput: { sessionId: 'term_1', data: '\r' },
    projectFolder,
    permissionMode: 'ask',
    pendingInput: 'git push --force',
  })
  assert.equal(enterOnly.submittedCommand.command, 'git push --force')
  assert.equal(enterOnly.submittedCommand.elevationRequired, true)
})
