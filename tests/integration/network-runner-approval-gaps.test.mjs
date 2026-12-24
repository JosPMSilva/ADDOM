import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-network-class-'))
process.env.ADDOM_USER_DATA_PATH = path.join(projectFolder, 'profile')
const { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
test.after(() => { closeDb(); fs.rmSync(projectFolder, { recursive: true, force: true }) })
const commands = [
  'nslookup sample.example', 'dig sample.example', 'Resolve-DnsName sample.example',
  'ping sample.example', 'tracert sample.example', 'traceroute sample.example', 'Test-NetConnection sample.example',
  'npx absent-tool', 'npx --yes absent-tool', 'npm exec -- absent-tool',
  'pnpm dlx absent-tool', 'yarn dlx absent-tool', 'bunx absent-tool', 'uvx absent-tool', 'pipx run absent-tool',
  'pip download sample-package', 'python -m pip download sample-package',
  'pip --no-cache-dir download sample-package', 'pipx --verbose run absent-tool',
  'npx --offline absent-tool; uvx another-tool',
  'cmd /c ""npx" --yes absent-tool"', 'pwsh -Command "Resolve-DnsName sample.example"',
]
for (const command of commands) test(`network invocation prompts before execution: ${command}`, async () => {
  const toolInput = { command, shell: 'powershell' }
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
    const decision = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy: policy, projectFolder, permissionMode })
    assert.equal(decision.action, permissionMode === 'full_access' ? 'approve' : 'prompt', permissionMode)
    assert.notEqual(policy.networkIntent, 'none')
    const denied = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy: policy, projectFolder, permissionMode,
      networkApprovalState: { networkDeniedForTurn: true } })
    assert.equal(denied.action, 'deny')
  }
})

test('network diagnostics retain terminal parity and quoted report text stays data', async () => {
  const policy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
    policyDecision: 'allow', resolvedCwd: projectFolder, shell: 'powershell' }, { toolInput: { data: '\r' }, pendingInput: 'nslookup sample.example', projectFolder, permissionMode: 'autonomy' })
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', approvalPolicy: policy, permissionMode: 'autonomy' }).action, 'prompt')
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', approvalPolicy: policy, permissionMode,
      networkApprovalState: { networkDeniedForTurn: true } }).denyReason, 'network_denied_for_turn')
  }
  const input = { command: 'Write-Output "nslookup example; uvx package; pip download thing"', shell: 'powershell' }
  const quoted = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: input, projectFolder, permissionMode: 'autonomy' })
  assert.equal(quoted.networkIntent, 'none')
})

test('project-installed unversioned npx remains local; version requests and temporary runners do not', async () => {
  fs.mkdirSync(path.join(projectFolder, 'node_modules', '.bin'), { recursive: true })
  fs.writeFileSync(path.join(projectFolder, 'node_modules', '.bin', 'sample.cmd'), '')
  for (const [command, local] of [['npx sample --version', true], ['npx sample@2 --version', false], ['pnpm dlx sample', false],
    ['npm --prefix other exec -- sample', false], ['npm --prefix=other exec -- sample', false]]) {
    const toolInput = { command, shell: 'powershell' }
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy' })
    assert.equal(policy.networkIntent === 'none', local)
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy: policy, projectFolder, permissionMode: 'autonomy' }).action, local ? 'approve' : 'prompt')
  }
})

test('cached external packages still require approval without inventing network use', async () => {
  const toolInput = { command: 'npx --offline absent-tool', shell: 'powershell' }
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
    assert.equal(approvalPolicy.networkIntent, 'none')
    assert.equal(approvalPolicy.packageRunner.fromCache, true)
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy, projectFolder, permissionMode }).action,
      permissionMode === 'full_access' ? 'approve' : 'prompt')
  }
})

test('concatenated quoting cannot turn a versioned package into a local exemption', async () => {
  for (const command of ["npx 'sample'@2 --version", 'npx "sample"@2 --version']) {
    const toolInput = { command, shell: 'bash' }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy' })
    assert.equal(approvalPolicy.packageRunner.packageName, 'sample@2')
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy, projectFolder, permissionMode: 'autonomy' }).action, 'prompt')
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy, projectFolder, permissionMode: 'autonomy',
      networkApprovalState: { networkDeniedForTurn: true } }).denyReason, 'network_denied_for_turn')
  }
})
