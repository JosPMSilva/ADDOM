import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Classification only. Command strings are never passed to a shell executor.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-splat-scope-'))
const projectFolder = path.join(fixture, 'project')
// A non-temp synthetic reference keeps the Full-access exemption for temp folders out of these
// assertions. It is never created or changed on disk.
const outsideFile = path.join(path.parse(fixture).root, 'addom-splat-classification-only', 'canary.txt')
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
fs.mkdirSync(path.join(projectFolder, 'src'), { recursive: true })
fs.mkdirSync(path.join(projectFolder, '.git', 'hooks'), { recursive: true })
for (const [file, text] of [
  [path.join(projectFolder, 'src', 'a.txt'), 'project canary'],
  [path.join(projectFolder, '@a'), 'literal filename canary'],
  [path.join(projectFolder, '.git', 'config'), 'metadata canary'],
  [path.join(projectFolder, '.git', 'hooks', 'pre-commit'), 'hook canary'],
]) fs.writeFileSync(file, text)

const { closeDb } = await import('../../src/main/memory/db.mjs')
const { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { buildRunCommandPolicySummary } = await import('../../src/main/tools/command-tools-core.mjs')

test.after(() => {
  closeDb()
  const resolved = path.resolve(fixture)
  assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()))
  assert.ok(path.basename(resolved).startsWith('addom-splat-scope-'))
  fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5 })
})

const ps = value => `'${String(value).replaceAll("'", "''")}'`
const outside = ps(outsideFile)
const root = ps(path.parse(projectFolder).root)
const modes = ['ask', 'autonomy', 'full_access']

async function resolve(command, permissionMode, shell = 'powershell', toolName = 'run_command') {
  const toolInput = toolName === 'local_shell'
    ? { action: { type: 'exec', command: ['powershell', '-NoProfile', '-Command', command], workingDirectory: projectFolder } }
    : { command, shell, cwd: '.' }
  const policy = await buildApprovalPolicyForTool({ toolName, toolInput, projectFolder, permissionMode })
  const decision = resolveToolApprovalPromptDecision({ toolName, toolInput, projectFolder, permissionMode, approvalPolicy: policy })
  return { policy, decision }
}

const outsideRemovals = [
  ['unknown scoped splat requires review', `$global:a=@{Path=${outside}}; Remove-Item @global:a`],
  ['Path hashtable delete', `$a=@{Path=${outside}; Force=$true}; Remove-Item @a`],
  ['LiteralPath hashtable delete', `$a=@{LiteralPath=${outside}}; Remove-Item @a`],
  ['positional array delete', `$a=@(${outside}); Remove-Item @a`],
  ['multiple literal array targets', `$a=@('src/a.txt',${outside}); Remove-Item @a`],
  ['hashtable move source', `$a=@{Path=${outside}; Destination='src/moved.txt'; Force=$true}; Move-Item @a`],
  ['positional array move source', `$a=@(${outside},'src/moved.txt'); Move-Item @a`],
  ['hashtable rename source', `$a=@{LiteralPath=${outside}; NewName='renamed.txt'}; Rename-Item @a`],
  ['literal reassignment uses latest value', `$a=@{Path='src/a.txt'}; $a=@{Path=${outside}}; Remove-Item @a`],
  ['nested interpreter literal binding', `pwsh -NoProfile -Command ${ps(`$a=@{LiteralPath="${outsideFile}"}; Remove-Item @a`)}`],
]
for (const [label, command] of outsideRemovals) test(`${label} requires one-action approval in every mode`, async () => {
  for (const mode of modes) {
    const { policy, decision } = await resolve(command, mode)
    assert.equal(decision.action, 'prompt', `${mode}: ${command}`)
    assert.equal(policy.confirmEachTime, true, `${mode}: ${command}`)
  }
})

const outsideWriters = [
  ['copy destination', `$a=@{Path='src/a.txt'; Destination=${outside}; Force=$true}; Copy-Item @a`],
  ['positional copy destination', `$a=@('src/a.txt',${outside}); Copy-Item @a`],
  ['content Path', `$a=@{Path=${outside}; Value='replacement'}; Set-Content @a`],
  ['content LiteralPath', `$a=@{LiteralPath=${outside}; Value='replacement'}; Add-Content @a`],
  ['output FilePath', `$a=@{FilePath=${outside}; InputObject='replacement'}; Out-File @a`],
]
for (const [label, command] of outsideWriters) test(`literal splat ${label} retains external path review`, async () => {
  for (const mode of ['ask', 'autonomy']) assert.equal((await resolve(command, mode)).decision.action, 'prompt', `${mode}: ${command}`)
  assert.equal(buildRunCommandPolicySummary(projectFolder, { command, shell: 'powershell' }).pathScope, 'external_requested', command)
})

for (const command of [
  `$a=@{Path=${root}; Recurse=$true; Force=$true}; Remove-Item @a`,
  `$a=@{LiteralPath=${root}}; Remove-Item @a`,
  `$a=@(${root}); Remove-Item @a -Recurse -Force`,
  `$a=@{Path=${root}; Destination='src/moved'}; Move-Item @a`,
]) test(`literal splat protected root is refused: ${command.replaceAll(path.parse(projectFolder).root, '<volume-root>')}`, async () => {
  for (const mode of modes) {
    const { policy, decision } = await resolve(command, mode)
    assert.equal(policy.hardRefusal, true, mode)
    assert.equal(decision.action, 'deny', mode)
  }
})

for (const command of [
  "$a=@{Path='.git/hooks/pre-commit'; Value='replacement'}; Set-Content @a",
  "$a=@{FilePath='.git/config'; InputObject='replacement'}; Out-File @a",
  "$a=@{Path='src/a.txt'; Destination='.git/hooks/pre-commit'; Force=$true}; Copy-Item @a",
  "$a=@('src/a.txt','.git/hooks/pre-commit'); Copy-Item @a",
  "$a=@{Path='src/a.txt','.git/config'; Value='replacement'}; Set-Content @a",
  "$a=@{LiteralPath='src/a.txt','.git/hooks/pre-commit'; Value='replacement'}; Add-Content @a",
]) test(`Git metadata writer splats retain review in Ask and Autonomy: ${command}`, async () => {
  const summary = buildRunCommandPolicySummary(projectFolder, { command, shell: 'powershell' })
  assert.equal(summary.gitMetadataWrite, true)
  for (const mode of ['ask', 'autonomy']) assert.equal((await resolve(command, mode)).decision.action, 'prompt', mode)
})

const unresolved = [
  'Remove-Item @unbound',
  '$a=@{Path=(Read-Host)}; Remove-Item @a',
  "$a=@{Path='src/a.txt'}; $a.Path=Read-Host; Remove-Item @a",
  "$a=@{Path='src/a.txt'}; $a['Path']=Read-Host; Remove-Item @a",
  "$a=@('src/a.txt'); $a[0]=Read-Host; Remove-Item @a",
  "$a=@('src/a.txt'); $a+=Read-Host; Remove-Item @a",
  "if ($condition) { $a=@{Path='src/a.txt'} }; Remove-Item @a",
  "$a=@{Path='src/a.txt'}; if ($condition) { $a=@{Path='other.txt'} }; Remove-Item @a",
  'pwsh -Command \'$a=@{Path="src/a.txt"}\'; Remove-Item @a',
  'Copy-Item @unbound',
  '$a=@{Path=(Read-Host); Value="replacement"}; Set-Content @a',
  "$a=@{Path='src/a.txt'}; $b=$a; $b.Path=Read-Host; Remove-Item @a",
  "$a=@{Path='src/a.txt'}; New-Variable -Name a -Value @{Path='unknown'} -Force; Remove-Item @a",
]
for (const command of unresolved) test(`unresolved path splats fail closed: ${command}`, async () => {
  for (const mode of ['ask', 'autonomy']) assert.equal((await resolve(command, mode)).decision.action, 'prompt', mode)
})

for (const command of [
  "$a=@{LiteralPath='src/a.txt'}; Remove-Item @a",
  "$a=@('src/a.txt'); Remove-Item @a",
  "$a=@{Path='src/a.txt'}; $a=@{Path='@a'}; Remove-Item @a",
  '$a=@{Path=\'src/a.txt\'}; pwsh -Command \'$a=@{Path="other.txt"}; Write-Output ok\'; Remove-Item @a',
  "$a=@{Path='src/a.txt'; Value='replacement'}; Set-Content @a",
]) test(`literal project splats do not request host access: ${command}`, async () => {
  assert.equal(buildRunCommandPolicySummary(projectFolder, { command, shell: 'powershell' }).pathScope, 'root_only')
  assert.equal((await resolve(command, 'autonomy')).decision.action, 'approve')
})

for (const command of ['Remove-Item \'@a\'', 'Remove-Item "@a"', 'Remove-Item `@a']) test(`quoted or escaped splat filenames remain literal data: ${command}`, async () => {
  assert.equal(buildRunCommandPolicySummary(projectFolder, { command, shell: 'powershell' }).pathScope, 'root_only')
  assert.equal((await resolve(command, 'autonomy')).decision.action, 'approve')
})

test('POSIX array expansions outside the project cannot automatically approve deletion', async () => {
  // Forward-slash absolute paths are readable by the POSIX parser on every host.
  const target = outsideFile.replaceAll('\\', '/')
  for (const command of [`arr=('${target}'); rm "\${arr[@]}"`, 'rm "${unbound[@]}"',
    `arr=('${target}'); rm "\${arr[*]}"`, `arr=('${target}'); rm "\${arr[@]:0:1}"`,
    `arr=('${target}'); rm ''"\${arr[*]}"`, `arr=('${target}'); rm ''"\${arr[@]}"`,
    `arr=('${target}'); rm ''"\${arr[@]:0:1}"`,
    `arr=('${target}'); arr[0]=unknown; rm "\${arr[@]}"`]) {
    for (const mode of modes) {
      const { policy, decision } = await resolve(command, mode, 'bash')
      assert.equal(decision.action, 'prompt', `${mode}: ${command}`)
      assert.equal(policy.confirmEachTime, true, `${mode}: ${command}`)
    }
  }
})

test('unquoted POSIX arrays never assume quoted paths survive field splitting', async () => {
  const command = "arr=('src/a.txt -rf /'); rm ${arr[@]}"
  for (const mode of modes) {
    const { policy, decision } = await resolve(command, mode, 'bash')
    assert.equal(decision.action, 'prompt', mode)
    assert.equal(policy.confirmEachTime, true, mode)
  }
})

test('native local_shell and terminal submissions retain literal outside splat scope', async () => {
  const command = `$a=@{LiteralPath=${outside}}; Remove-Item @a`
  for (const mode of modes) {
    const native = await resolve(command, mode, 'powershell', 'local_shell')
    assert.equal(native.decision.action, 'prompt', `${mode}: local_shell`)
    assert.equal(native.policy.confirmEachTime, true)
    const policy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
      policyDecision: 'allow', resolvedCwd: projectFolder, shell: 'powershell' }, { toolInput: { data: '\r' }, pendingInput: command,
      projectFolder, permissionMode: mode })
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', permissionMode: mode, approvalPolicy: policy }).action, 'prompt', `${mode}: terminal`)
    assert.equal(policy.submittedCommand.confirmEachTime, true)
  }
})
