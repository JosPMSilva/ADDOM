import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'
import { resolveToolApprovalForStep } from '../../src/main/chat/chat-tool-approval.mjs'
import { runCommand, createTrustedCommandSafetyOverride } from '../../src/main/tools/command-tools-runner.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { buildDeniedToolCallResult } from '../../src/main/chat/chat-stream-rounds-tool-batch-helpers.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-model-command-policy-'))
test.after(() => fs.rmSync(root, { recursive: true, force: true }))
const commands = [ ['ollama run example', 'bash'], ['ollama serve', 'cmd'],
  ['& "C:\\tools\\ollama.exe" run example', 'powershell'], ['cmd /c "ollama run example"', 'cmd'],
  ['bash -c "ollama serve"', 'bash'], ['lms chat example', 'bash'], ['lms server start', 'bash'],
  ['lms load example', 'bash'], ['llama-server -m example.gguf', 'bash'], ['llama-cli -m example.gguf -v', 'bash'] ]

test('known model execution is a hard refusal when delegation is Off, even with host access', async () => {
  for (const [command, shell] of commands) {
    const summary = buildRunCommandPolicySummary(root, { command, shell })
    const decision = evaluateRunCommandPolicyDecision(summary, { agentDelegationEnabled: false, hostFullAccessApproved: true })
    assert.equal(decision.decision, 'deny', command)
    assert.equal(decision.hardRefusal, true)
    assert.ok(decision.reasons.includes('agent_delegation_disabled'))
    assert.match(decision.hints.join(' '), /Settings > Agents/)
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command, shell },
      projectFolder: root, commandSafetySettings: { agentDelegationEnabled: false }, permissionMode: 'full_access' })
    assert.equal(policy.hardRefusal, true, command)
  }
})
test('diagnostics and literal mentions do not acquire the execution refusal', () => {
  for (const command of ['ollama --version', 'ollama list', 'ollama ps', 'lms --version', 'lms ls',
    'lms server status', 'echo "ollama run example"', 'python check.py']) {
    const summary = buildRunCommandPolicySummary(root, { command, shell: 'bash' })
    assert.ok(!evaluateRunCommandPolicyDecision(summary, { agentDelegationEnabled: false }).reasons.includes('agent_delegation_disabled'), command)
  }
  assert.ok(!evaluateRunCommandPolicyDecision(buildRunCommandPolicySummary(root, { command: 'ollama run example' }),
    { agentDelegationEnabled: true }).reasons.includes('agent_delegation_disabled'))
})
test('the actual turn setting defeats generic Full access approval without asking or executing', async () => {
  for (const name of ['run_command', 'local_shell']) {
    const toolInput = name === 'local_shell'
      ? { action: { type: 'exec', command: ['cmd', '/c', 'ollama run example'] } }
      : { command: 'ollama run example', shell: 'cmd' }
    const result = await resolveToolApprovalForStep({ tc: { id: 'blocked-model', name },
      toolInput, projectFolder: root, loop: {},
      activeThreadId: 'model-policy-thread', activeTurnId: 'model-policy-turn',
      settings: { permissionMode: 'full_access', agentSettings: { enabled: false } },
      send: () => {}, persistTimelineEvent: () => {}, requestApprovalFn: () => assert.fail('No approval bypass') })
    assert.equal(result.decision, 'denied', name)
    assert.equal(result.approvalPolicy.hardRefusal, true)
    assert.match(buildDeniedToolCallResult({ toolName: name, denyReason: result.denyReason,
      approvalPolicy: result.approvalPolicy }).result, /Agent delegation is off in Settings > Agents/)
  }
})
test('terminal submissions include pending input and the runner refuses before spawning', async () => {
  const policy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model', policyDecision: 'allow' }, {
    pendingInput: 'ollama ', toolInput: { data: 'run example', submit: true }, projectFolder: root,
    commandSafetySettings: { agentDelegationEnabled: false }, permissionMode: 'full_access' })
  assert.equal(policy.submittedCommand.policyDecision, 'deny')
  assert.equal(policy.submittedCommand.hardRefusal, true)
  assert.match(buildDeniedToolCallResult({ toolName: 'terminal_session_write', denyReason: 'policy_denied',
    approvalPolicy: policy }).result, /Agent delegation is off in Settings > Agents/)
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', projectFolder: root,
      approvalPolicy: policy, permissionMode }).action, 'deny', permissionMode)
  }
  await assert.rejects(runCommand(root, { command: 'ollama run example', shell: 'cmd' }, {
    commandSafety: { agentDelegationEnabled: false },
    commandSafetyOverride: createTrustedCommandSafetyOverride({ hostFullAccessApproved: true }),
    runWithCandidateImpl: () => assert.fail('No process may start') }), /Agent delegation is off in Settings > Agents/)
})
