import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision, extractCommandInstallIntent } from '../../src/main/tools/command-tools-core.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { resolveRunCommandApprovalExecution } from '../../src/main/chat/run-command-approval-execution.mjs'
import { resolveApprovalGrantOptions } from '../../src/main/chat/approval-grants.mjs'

test('loopback shell requests ask, run after one-shot approval, and preserve non-loopback private blocks', async () => {
  for (const target of ['localhost', '127.0.0.1', '127.3.2.1', '[::1]', '[0:0:0:0:0:0:0:1]', '[::ffff:127.0.0.1]']) {
    const input = { command: `Invoke-RestMethod http://${target}:3000/health`, shell: 'powershell' }
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: input, projectFolder: process.cwd(), permissionMode: 'ask', commandSafetySettings: {} })
    assert.equal(policy.policyDecision, 'require_elevation', target)
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput: input, approvalPolicy: policy, permissionMode: 'ask' }).action, 'prompt', target)
    const execution = resolveRunCommandApprovalExecution({ toolName: 'run_command', approvalPolicy: policy, approvalDecision: 'approved', approvalMeta: { runCommand: { hostFullAccess: true } }, permissionMode: 'ask', commandSafetySettings: {} })
    assert.equal(evaluateRunCommandPolicyDecision(policy, { ...execution.effectiveCommandSafety, ...execution.commandSafetyOverride }).decision, 'allow', target)
  }
  for (const target of ['192.168.1.4', '10.0.0.1', '169.254.169.254', '[fd00::1]']) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command: `curl http://${target}/health` })
    assert.equal(evaluateRunCommandPolicyDecision(policy, { allowHostFullAccessForThisCommand: true }).decision, 'deny', target)
  }
})

test('a network denial also blocks analyzed terminal submissions', () => {
  const approvalPolicy = { type: 'terminal_session_policy_v1', action: 'write', policyDecision: 'allow', submittedCommand: { command: 'curl http://localhost:3000/health', commandClass: 'network_fetch_non_install', policyDecision: 'require_elevation' } }
  const denied = resolveToolApprovalPromptDecision({ toolName: 'terminal_session_send_input', toolInput: { data: '\r', submit: true }, approvalPolicy, permissionMode: 'full_access', networkApprovalState: { networkDeniedForTurn: true } })
  assert.equal(denied.action, 'deny')
  assert.equal(denied.denyReason, 'network_denied_for_turn')
})

test('chained installs retain install gates and cannot reuse ordinary command grants', async () => {
  for (const command of ['Remove-Item -Recurse -Force node_modules; Remove-Item -Force package-lock.json; npm install', 'cd frontend && npm install vite', 'echo ready\nnpm ci', 'echo ready | npm install vite', 'echo ready & npm install -g typescript', 'echo ready; python -m pip install requests']) {
    const intent = extractCommandInstallIntent(command)
    assert.equal(intent.isInstallLike, true, command)
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command }, projectFolder: process.cwd(), permissionMode: 'ask', commandSafetySettings: {} })
    assert.match(policy.commandClass, /^dependency_install_/, command)
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput: { command }, approvalPolicy: policy, projectFolder: process.cwd(), permissionMode: 'ask' }).action === 'approve', false, command)
    assert.deepEqual(resolveApprovalGrantOptions({ toolName: 'run_command', policy, toolInput: { command }, projectFolder: process.cwd() }), { restOfTurn: false, alwaysAllowCommand: false }, command)
  }
  assert.equal(extractCommandInstallIntent('Write-Output "npm install vite; npm install -g typescript"').isInstallLike, false)
})

test('Ask runs standalone version probes automatically and asks for background servers', async () => {
  for (const [command, background, action] of [['node --version', false, 'approve'], ['node -v', false, 'approve'], ['npm run dev', true, 'prompt'], ['npm run dev', false, 'prompt'], ['npm test', false, 'approve']]) {
    const toolInput = { command, background }
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder: process.cwd(), permissionMode: 'ask', commandSafetySettings: {} })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy: policy, permissionMode: 'ask' }).action, action, command)
    if (action === 'prompt') assert.equal(resolveApprovalGrantOptions({ toolName: 'run_command', policy, toolInput, projectFolder: process.cwd() }).restOfTurn, false)
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy: policy, permissionMode: 'full_access' }).action, 'approve', command)
  }
})

