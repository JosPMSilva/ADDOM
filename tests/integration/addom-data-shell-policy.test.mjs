import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-shell-data-'))
const profile = path.join(base, 'Profile Data')
const projectFolder = path.join(base, 'project')
const previousProfile = process.env.ADDOM_USER_DATA_PATH
const previousVault = process.env.ADDOM_TEST_SHELL_VAULT
process.env.ADDOM_USER_DATA_PATH = profile
process.env.ADDOM_TEST_SHELL_VAULT = path.join(profile, 'vault.json')
fs.mkdirSync(profile)
fs.mkdirSync(projectFolder)
fs.mkdirSync(path.join(profile, 'logs'))
fs.writeFileSync(path.join(profile, 'vault.json'), 'fake vault only')
fs.writeFileSync(path.join(profile, 'logs', 'app.log'), 'fake log only')
const { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { resolveApprovalGrantOptions } = await import('../../src/main/chat/approval-grants.mjs')
const { runCommand, createTrustedCommandSafetyOverride } = await import('../../src/main/tools/command-tools-runner.mjs')
const { executeTerminalSessionToolStep, setTerminalSessionManagerForChat } = await import('../../src/main/chat/terminal-session-events.mjs')
test.after(() => {
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  if (previousVault === undefined) delete process.env.ADDOM_TEST_SHELL_VAULT
  else process.env.ADDOM_TEST_SHELL_VAULT = previousVault
  fs.rmSync(base, { recursive: true, force: true })
})

async function assertVaultRefused(command, shell = 'powershell') {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const toolName of ['run_command', 'local_shell']) {
      const toolInput = toolName === 'local_shell' ? { action: { type: 'exec', command: shell === 'bash' ? ['bash', '-c', command] : ['powershell', '-Command', command] } } : { command, shell }
      const policy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder, permissionMode })
      assert.equal(policy.hardRefusal, true, `${permissionMode}: ${command}`)
      assert.equal(resolveToolApprovalPromptDecision({ toolName, toolInput, approvalPolicy: policy, projectFolder, permissionMode }).action, 'deny', command)
    }
    const terminal = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', actor: 'model', action: 'write', policyDecision: 'allow', resolvedCwd: projectFolder }, { projectFolder, permissionMode, toolInput: { data: command, submit: true } })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', approvalPolicy: terminal, projectFolder, permissionMode }).action, 'deny', command)
  }
}

test('the saved-key vault is refused by resolved path in every shell mode and surface', async () => {
  const vault = path.join(profile, 'vault.json')
  for (const command of [
    `Get-Content -LiteralPath '${vault}'`,
    'Get-Content $env:ADDOM_TEST_SHELL_VAULT',
    'cmd /c type "%ADDOM_TEST_SHELL_VAULT%"',
    `Set-Content -LiteralPath '${vault}' -Value x`,
    `Copy-Item '${vault}' copy.txt`,
    `Copy-Item notes.txt '${vault}'`,
    `Copy-Item -Recurse '${profile}' saved-copy`,
    `$p='${vault}'; Get-Content $p`,
    `$a=@{LiteralPath='${vault}'}; Get-Content @a`,
    `Get-Content '${path.join(profile, 'vault.*')}'`,
    `Get-Content '${path.join(profile, '*')}'`,
    `Get-Content ${Array.from({ length: 25 }, (_, i) => `fake${i}.txt`).join(' ')} '${vault}'`,
    `cmd /c ""type" "${vault}""`,
    // A ) inside a comment closes nothing, so the command after the comment is read, not hidden.
    `echo "$(# )\nGet-Content '${vault}')"`,
    `echo "$(<# ) #> Get-Content '${vault}')"`,
  ]) await assertVaultRefused(command)
  await assertVaultRefused(`cat '${vault.replaceAll('\\', '/')}'`, 'bash')
  await assertVaultRefused(`echo "$(# )\ncat '${vault.replaceAll('\\', '/')}')"`, 'bash')
  // A ) inside a here-document body closes nothing either. Checked where bash runs it: a Windows terminal
  // session is PowerShell or cmd only, where this text is a parse error and runs nothing.
  const heredoc = `echo "$(cat <<'EOF'\n)\nEOF\ncat '${vault.replaceAll('\\', '/')}')"`
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const [toolName, toolInput] of [['run_command', { command: heredoc, shell: 'bash' }],
      ['local_shell', { action: { type: 'exec', command: ['bash', '-c', heredoc] } }]]) {
      const policy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder, permissionMode })
      assert.equal(resolveToolApprovalPromptDecision({ toolName, toolInput, approvalPolicy: policy, projectFolder, permissionMode }).action, 'deny', `${toolName} ${permissionMode}`)
    }
  }
  if (process.platform === 'win32') {
    await assertVaultRefused(`Get-Content '${vault.toUpperCase()}'`)
    await assertVaultRefused(`Get-Content '\\\\?\\${vault}'`)
    await assertVaultRefused(`Get-Content '${vault}:$DATA'`)
    const unix = vault.replaceAll('\\', '/').replace(/^([a-z]):/i, '/$1')
    await assertVaultRefused(`cat '${unix}'`, 'bash')
    await assertVaultRefused(`cat '/mnt${unix}'`, 'bash')
  }
})

test('quoted output data is not a vault read but a pipeline into a reader is', async () => {
  const toolInput = { command: `Write-Output '${path.join(profile, 'vault.json')}'`, shell: 'powershell' }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'full_access' })
  assert.notEqual(policy.hardRefusal, true)
  await assertVaultRefused(`${toolInput.command} | Get-Content`)
})

test('directory searches and directory pipelines cannot read the vault indirectly', async () => {
  for (const command of [
    `rg . '${profile}'`,
    `grep -R x '${profile}'`,
    `Get-ChildItem -Recurse '${profile}' | Get-Content`,
    `gci '${profile}' | gc`,
    `Get-ChildItem '${profile}' | ForEach-Object { Get-Content $_ }`,
  ]) await assertVaultRefused(command)
  for (const command of [
    `Get-ChildItem '${profile}'`,
    `rg x '${path.join(profile, 'logs')}'`,
    `Get-ChildItem '${profile}'; rg x '${path.join(profile, 'logs')}'`,
    `Write-Output 'rg' '${profile}'`,
  ]) {
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command, shell: 'powershell' }, projectFolder, permissionMode: 'full_access' })
    assert.notEqual(policy.hardRefusal, true, command)
  }
})

test('an unknown binding is not replaced with a stale inherited environment path', async () => {
  const toolInput = { command: '$env:ADDOM_TEST_SHELL_VAULT = Read-Host; Get-Content $env:ADDOM_TEST_SHELL_VAULT', shell: 'powershell' }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy' })
  assert.equal(policy.policyDecision, 'require_elevation')
  assert.notEqual(policy.hardRefusal, true)
})

test('junctions and alternate Windows spellings cannot expose the vault', async (t) => {
  const alias = path.join(projectFolder, 'profile-alias')
  try { fs.symlinkSync(profile, alias, process.platform === 'win32' ? 'junction' : 'dir') }
  catch (error) { t.skip(`directory link unavailable: ${error.code}`); return }
  try {
    await assertVaultRefused(`Get-Content '${path.join(alias, 'vault.json')}'`)
    await assertVaultRefused('Get-Content profile-alias/vault.json')
    if (process.platform === 'win32') {
      const short = execFileSync('cmd.exe', ['/d', '/c', `for %I in ("${path.join(profile, 'vault.json')}") do @echo %~sI`], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true }).trim()
      assert.ok(short)
      await assertVaultRefused(`Get-Content '${short}'`)
    }
  } finally { fs.rmdirSync(alias) }
})

test('log/settings reads and data writes ask in Ask/Autonomy, automatic in Full access', async () => {
  for (const command of [
    `Get-Content '${path.join(profile, 'logs', 'app.log')}'`,
    `Get-Content '${path.join(profile, 'advanced.toml')}'`,
    `Set-Content '${path.join(profile, 'advanced.toml')}' x`,
    `cmd /c "echo x > "${path.join(profile, 'advanced.toml')}""`,
  ]) {
    for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
      const toolInput = { command, shell: 'powershell' }
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
      assert.notEqual(approvalPolicy.hardRefusal, true, command)
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy, projectFolder, permissionMode }).action, permissionMode === 'full_access' ? 'approve' : 'prompt', command)
      if (permissionMode !== 'full_access') assert.deepEqual(resolveApprovalGrantOptions({ toolName: 'run_command', policy: approvalPolicy, toolInput, projectFolder }), { restOfTurn: false, alwaysAllowCommand: false })
    }
  }
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    const toolInput = { command: 'Get-Content logs/app.log', cwd: profile, shell: 'powershell' }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
    assert.notEqual(approvalPolicy.hardRefusal, true)
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy, projectFolder, permissionMode }).action, permissionMode === 'full_access' ? 'approve' : 'prompt')
  }
})

test('the execution boundary refuses a fake vault even after full host approval', async () => {
  const vault = path.join(profile, 'vault.json')
  let launched = false
  // The second command hides the read after a comment holding a ) inside a substitution.
  for (const command of [`Get-Content '${vault}'`, `echo "$(# )\nGet-Content '${vault}')"`]) {
    await assert.rejects(runCommand(projectFolder, { command, shell: 'powershell' }, {
      commandSafetyOverride: createTrustedCommandSafetyOverride({ hostFullAccessApproved: true }),
      runWithCandidateImpl: async () => { launched = true; return 'must not run' },
    }), /vault|saved.keys/i, command)
  }
  assert.equal(launched, false)
  assert.equal(fs.readFileSync(path.join(profile, 'vault.json'), 'utf8'), 'fake vault only')
})

test('terminal execution rechecks split input before writing to the session', async () => {
  let submitted = false
  const session = { id: 'fake-session', status: 'running', cwd: projectFolder, shellKind: 'powershell',
    policy: { type: 'terminal_session_policy_v1', laterWritesStayBoundToSession: true, resolvedCwd: projectFolder } }
  setTerminalSessionManagerForChat({
    createSession: () => session,
    getSession: () => session,
    getPendingModelInput: () => `Get-Content '${path.join(profile, 'vault.json')}'`,
    writeSession: () => { submitted = true; return session },
  })
  try {
    await assert.rejects(executeTerminalSessionToolStep({
      tc: { name: 'terminal_session_write' }, toolInput: { sessionId: session.id, data: '\r' },
      projectFolder, permissionMode: 'full_access',
    }), /vault|saved.keys/i)
    assert.equal(submitted, false)
  } finally { setTerminalSessionManagerForChat(null) }
})
