import test from 'node:test'
import assert from 'node:assert/strict'
import { attachSubmittedTerminalCommand, buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { changesGitConfiguration } from '../../src/main/tools/command-tools-git-config.mjs'

async function decision(command, permissionMode, shell = 'powershell') {
  const toolInput = { command, shell }
  const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder: process.cwd(), permissionMode })
  return resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder: process.cwd(), permissionMode, approvalPolicy })
}

for (const permissionMode of ['ask', 'autonomy']) {
  test(`Git configuration writes require review in ${permissionMode}`, async () => {
    for (const command of [
      'git config core.fsmonitor monitor.sh',
      'git config --local core.hooksPath hooks',
      'git -C . config --add include.path extra.conf',
      'git --git-dir=.git config --replace-all alias.inspect "!echo example"',
      'git config set core.fsmonitor monitor.sh',
      'git config --unset core.fsmonitor',
      'git config --edit',
      'cmd /c ""git" config core.fsmonitor monitor.sh"',
      'cmd /c "g^it c^onfig core.fsmonitor monitor.sh"',
      'g`it c`onfig core.fsmonitor monitor.sh',
      '& "git.exe" "config" "core.fsmonitor" "monitor.sh"',
      'git config --get user.name; git config core.fsmonitor monitor.sh',
      'git -c core.fsmonitor=monitor.sh status',
      'git --config-env=core.fsmonitor=MONITOR status',
    ]) assert.equal((await decision(command, permissionMode)).action, 'prompt', command)
  })
}

test('Full access retains explicit Git configuration execution', async () => {
  assert.equal((await decision('git config core.fsmonitor monitor.sh', 'full_access')).action, 'approve')
})

test('native local_shell and submitted terminal commands share the Git metadata approval boundary', async () => {
  const projectFolder = process.cwd()
  for (const permissionMode of ['ask', 'autonomy']) {
    const toolInput = { action: { type: 'exec', command: ['git', 'config', 'core.fsmonitor', 'monitor.sh'] } }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'local_shell', toolInput, projectFolder, permissionMode })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'local_shell', toolInput, projectFolder, permissionMode, approvalPolicy }).action, 'prompt')
    const terminalPolicy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
      policyDecision: 'allow', resolvedCwd: projectFolder }, { toolInput: { data: 'monitor.sh', submit: true },
      pendingInput: 'git config core.fsmonitor ', projectFolder, permissionMode })
    assert.ok(terminalPolicy.submittedCommand.reasons.includes('git_metadata_mutation'))
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', projectFolder, permissionMode, approvalPolicy: terminalPolicy }).action, 'prompt')
  }
})

test('Autonomy does not mistake Git reads or quoted report text for configuration writes', async () => {
  for (const command of [
    'git config user.name', 'git config --list', 'git config --get core.fsmonitor',
    'git config --get-regexp core.*', 'git config get --all user.name',
    'git -C . config --show-origin --get core.fsmonitor',
    'git config --type=bool --get core.bare',
    'git status', 'Write-Output "git config core.fsmonitor monitor.sh"',
  ]) assert.equal((await decision(command, 'autonomy')).action, 'approve', command)
  assert.equal(changesGitConfiguration('Write-Output \'g`it c`onfig core.fsmonitor monitor.sh\''), false)
})
