import test from 'node:test'
import assert from 'node:assert/strict'
import { attachSubmittedTerminalCommand, buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const projectFolder = process.cwd()
const writePolicy = { type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
  policyDecision: 'allow', resolvedCwd: projectFolder }

for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
  test(`terminal submissions preserve run_command refusals and overrides in ${permissionMode}`, async () => {
    for (const command of ['reg add HKCU\\Software\\Example /f', 'sc create Example binPath= example.exe',
      'npm install -g example', 'cmd /c ""sc" create Example binPath= example.exe"']) {
      const toolInput = { command, shell: 'auto' }
      const runPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
      const expected = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode, approvalPolicy: runPolicy })
      if (permissionMode !== 'full_access') assert.equal(expected.action, command.includes('install') ? 'deny' : 'prompt', command)
      for (const [data, pendingInput, submit] of [[command, '', true], ['\r', command, false], [command + '\n', '', false]]) {
        const approvalPolicy = attachSubmittedTerminalCommand(writePolicy, { toolInput: { data, submit }, pendingInput, projectFolder, permissionMode })
        const result = resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', projectFolder, permissionMode, approvalPolicy })
        assert.equal(result.action, expected.action, command)
        if (expected.action === 'deny') assert.equal(result.denyReason, 'policy_denied')
      }
    }
  })
}

test('a nested refusal wins over confirmation and network prompt contexts', () => {
  const approvalPolicy = { ...writePolicy, submittedCommand: { policyDecision: 'deny', confirmEachTime: true } }
  const result = resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', permissionMode: 'autonomy',
    toolInput: { networkApprovalContext: { reason: 'network' } }, approvalPolicy })
  assert.equal(result.action, 'deny')
  assert.equal(result.denyReason, 'policy_denied')
})
