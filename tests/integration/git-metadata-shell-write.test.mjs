import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { attachSubmittedTerminalCommand, buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { analyzeShellWrites } from '../../src/main/tools/command-tools-shell-writes.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shell-metadata-'))
const projectFolder = path.join(root, 'project')
fs.mkdirSync(path.join(projectFolder, '.git', 'hooks'), { recursive: true })
fs.mkdirSync(path.join(projectFolder, 'src'))
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

async function decide(command, { permissionMode = 'autonomy', shell = 'powershell', cwd = '.', project = projectFolder } = {}) {
  const toolInput = { command, shell, cwd }
  const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder: project, permissionMode })
  return resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder: project, permissionMode, approvalPolicy })
}

test('Git metadata output redirections require review in Ask and Autonomy', async () => {
  for (const permissionMode of ['ask', 'autonomy']) for (const shell of ['powershell', 'cmd', 'bash']) {
    for (const command of ['echo x > .git/hooks/pre-commit', 'echo x>>.git/config',
      'echo x 2>.git/hooks/pre-commit', 'echo x>.git/hooks/pre-commit',
      'echo x > ".git/hooks/pre commit"', 'echo x 2>".git/hooks/pre commit"',
      'echo x > report.txt > .git/config', 'echo x >.git/config 2>&1',
      'echo x > ."git"/config',
      'cmd /s /c ""echo" x > ".git/hooks/pre-commit""',
    ]) assert.equal((await decide(command, { permissionMode, shell })).action, 'prompt', `${shell}: ${command}`)
  }
})

test('content-writing commands and cmd quoted words share the Git metadata boundary', async () => {
  for (const command of ['Set-Content -LiteralPath .git/config -Value x', 'Set-Content .git/config x',
    'Add-Content .git/config x', '"x" | Out-File -FilePath .git/config',
    '"x" | Tee-Object .git/config', 'Copy-Item report.txt -Destination .git/hooks/pre-commit',
    'cmd /c ""copy" report.txt .git/config"', 'cmd /c ""echo" x>.git/hooks/pre-commit"',
    'Copy-Item report.txt .git/config > report.log',
  ]) assert.equal((await decide(command)).action, 'prompt', command)
  assert.equal((await decide('printf x | tee .git/config', { shell: 'bash' })).action, 'prompt')
  assert.equal((await decide('cp -t .git/hooks report.txt', { shell: 'bash' })).action, 'prompt')
})

test('redirects resolve against cwd, separate Git dirs and directory links', async () => {
  assert.equal((await decide('echo x > ../.git/config', { cwd: 'src' })).action, 'prompt')
  assert.equal((await decide('cd .git/hooks; echo x > pre-commit')).action, 'prompt')
  const separate = path.join(root, 'metadata')
  const linked = path.join(root, 'linked')
  fs.mkdirSync(separate)
  fs.mkdirSync(linked)
  fs.writeFileSync(path.join(linked, '.git'), 'gitdir: ../metadata\n')
  assert.equal((await decide('echo x > ../metadata/config', { project: linked })).action, 'prompt')
  fs.symlinkSync(path.join(projectFolder, '.git'), path.join(projectFolder, 'metadata-link'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal((await decide('echo x > metadata-link/config')).action, 'prompt')
})

test('terminal and native shell submissions apply the same metadata write approval', async () => {
  const approvalPolicy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
    policyDecision: 'allow', resolvedCwd: projectFolder }, { projectFolder, permissionMode: 'autonomy',
    toolInput: { data: 'echo x > .git/hooks/pre-commit', submit: true } })
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', projectFolder,
    permissionMode: 'autonomy', approvalPolicy }).action, 'prompt')
  const toolInput = { action: { type: 'exec', command: ['cmd', '/c', 'echo x > .git/hooks/pre-commit'] } }
  const nativePolicy = await buildApprovalPolicyForTool({ toolName: 'local_shell', toolInput, projectFolder, permissionMode: 'autonomy' })
  assert.equal(resolveToolApprovalPromptDecision({ toolName: 'local_shell', toolInput, projectFolder,
    permissionMode: 'autonomy', approvalPolicy: nativePolicy }).action, 'prompt')
})

test('ordinary redirects, descriptor duplication, reads and literal report text stay automatic in Autonomy', async () => {
  for (const [command, shell] of [['echo x > report.txt', 'cmd'], ['echo x>>report.txt', 'powershell'],
    ['echo x 2>&1', 'bash'], ['Get-Content .git/config', 'powershell'],
    ['echo "x > .git/config"', 'cmd'], ["printf '%s' 'x > .git/config'", 'bash'],
    ['Write-Output "x > .git/config"', 'powershell'], ['echo x ^>.git/config', 'cmd'],
    ['Set-Content report.txt -Value ".git/config"', 'powershell'],
    ['Copy-Item -LiteralPath .git/config -Destination report.txt', 'powershell'],
  ]) assert.equal((await decide(command, { shell })).action, 'approve', command)
  for (const [command, shell] of [['Write-Output x `>.git/config', 'powershell'], ['echo x \\>.git/config', 'bash'],
    ['Write-Output x > $null', 'powershell']]) {
    assert.deepEqual(analyzeShellWrites(command, { shell, projectRoot: projectFolder, resolvedCwd: projectFolder }),
      { gitMetadataWrite: false, unresolved: false }, 'escaped operators stay literal data; existing path policy remains independent')
  }
  assert.equal((await decide('echo x > .git/config', { permissionMode: 'full_access' })).action, 'approve')
  assert.equal(fs.existsSync(path.join(projectFolder, '.git', 'config')), false, 'policy checks never execute the command')
})
