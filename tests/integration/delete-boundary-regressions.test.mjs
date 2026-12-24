import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { analyzeDeleteTargets } from '../../src/main/tools/command-tools-delete-targets.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-delete-regressions-'))
const projectFolder = path.join(root, 'project')
const temp = path.join(root, 'system-temp')
fs.mkdirSync(projectFolder)
fs.mkdirSync(temp)
const previousTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR }
for (const key of Object.keys(previousTemp)) process.env[key] = temp
after(() => {
  for (const [key, value] of Object.entries(previousTemp)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  fs.rmSync(root, { recursive: true, force: true })
})

const hosts = [
  { platform: 'win32', homedir: 'C:\\Users\\example', projectRoot: 'C:\\work\\project', otherHome: 'C:\\Users\\other', shell: 'powershell' },
  { platform: 'linux', homedir: '/home/example', projectRoot: '/work/project', otherHome: '/home/other', shell: 'auto' },
  { platform: 'darwin', homedir: '/Users/example', projectRoot: '/work/project', otherHome: '/Users/other', shell: 'auto' },
]
function scopeFor(command, host) {
  return analyzeDeleteTargets(command, { ...host, cwd: host.projectRoot, env: {}, userDataPath: '', tmpdir: '/system-temp' })
}
async function decide(command, permissionMode, shell = 'powershell') {
  const toolInput = { command, shell, cwd: '.' }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode, commandSafetySettings: {} })
  return { policy, decision: resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode, approvalPolicy: policy }) }
}

test('junction traversal to an outside directory asks once in every mode', async () => {
  const outside = path.join(root, 'outside')
  fs.mkdirSync(path.join(outside, 'nested'), { recursive: true })
  fs.symlinkSync(outside, path.join(projectFolder, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  for (const mode of ['ask', 'autonomy', 'full_access']) {
    const { policy, decision } = await decide("Remove-Item -Recurse -Force 'link/nested'", mode)
    assert.equal(decision.action, 'prompt', mode)
    assert.equal(policy.confirmEachTime, true, mode)
    assert.equal(policy.deleteScope.outsideTargets.length, 1, mode)
  }
  const { policy, decision } = await decide("Remove-Item -Recurse -Force 'lin*/nested'", 'full_access')
  assert.equal(decision.action, 'prompt')
  assert.equal(policy.deleteScope.outsideTargets.length, 1)
})

test('a temp junction cannot give its outside target the Full access temp exception', async () => {
  const outside = path.join(root, 'temp-outside')
  fs.mkdirSync(path.join(outside, 'nested'), { recursive: true })
  const link = path.join(temp, 'link')
  fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
  const { policy, decision } = await decide(`Remove-Item -Recurse '${link}/nested'`, 'full_access')
  assert.equal(decision.action, 'prompt')
  assert.equal(policy.deleteScope.tempTargets.length, 0)
})

test('a selected project alias still treats its own files as project targets', () => {
  const alias = path.join(root, 'project-alias')
  fs.symlinkSync(projectFolder, alias, process.platform === 'win32' ? 'junction' : 'dir')
  const scope = analyzeDeleteTargets('rm -rf build', { projectRoot: alias, cwd: alias, tmpdir: temp })
  assert.equal(scope.outsideTargets.length, 0)
  assert.equal(scope.unresolvedTargets.length, 0)
})

test('a linked working directory resolves parent-relative removals from its physical location', () => {
  const outside = path.join(root, 'cwd-outside', 'nested')
  fs.mkdirSync(outside, { recursive: true })
  const link = path.join(projectFolder, 'cwd-link')
  fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
  const scope = analyzeDeleteTargets('rm -rf ../notes.txt', { projectRoot: projectFolder, cwd: link, tmpdir: temp })
  // The physical location is reported in its canonical form (the temp folder may be an 8.3 name).
  assert.deepEqual(scope.outsideTargets, [path.join(fs.realpathSync.native(path.join(root, 'cwd-outside')), 'notes.txt')])
})

test('direct delete filters never exempt the named protected directory', () => {
  const win = hosts[0]
  const scope = scopeFor(`Remove-Item -LiteralPath '${win.homedir}\\Documents' -Recurse -Force -Filter '*'`, win)
  assert.equal(scope.protectedTargets.length, 1)
})

test('filtered listings retain protected directory matches and allow narrow file patterns', () => {
  const win = hosts[0]
  for (const command of [
    'Get-ChildItem ~ -Filter Documents | Remove-Item -Recurse',
    'Get-ChildItem ~ -Include Desktop | Remove-Item -Recurse',
    'Get-ChildItem ~ | Where-Object { $_.Name -like "Doc*" } | Remove-Item -Recurse',
    'Get-ChildItem ~ | Where-Object { $_.Name -like "*.tmp" -or $true } | Remove-Item -Recurse',
  ]) assert.ok(scopeFor(command, win).protectedTargets.length > 0, command)
  for (const command of ['Get-ChildItem ~ -Filter *.log | Remove-Item', 'Get-ChildItem ~ | Where-Object { $_.Name -like "*.tmp" } | Remove-Item']) {
    const scope = scopeFor(command, win)
    assert.equal(scope.protectedTargets.length, 0, command)
    assert.equal(scope.outsideTargets.length, 1, command)
  }
  const linux = hosts[1]
  assert.ok(scopeFor('find ~ -name Documents -exec rm -rf {} +', linux).protectedTargets.length > 0)
  assert.ok(scopeFor('find ~ -iname documents -exec rm -rf {} +', linux).protectedTargets.length > 0)
  assert.ok(scopeFor('find ~ ! -name "*.tmp" -delete', linux).protectedTargets.length > 0)
  assert.ok(scopeFor('find ~ -name "*.tmp" -o -type d -exec rm -rf {} +', linux).protectedTargets.length > 0)
  assert.equal(scopeFor('find ~ -name "*.pyc" -delete', linux).protectedTargets.length, 0)
})

test('a large wildcard inside the project runs, and an unreadable one keeps once-only approval', async () => {
  const folder = path.join(projectFolder, 'many')
  fs.mkdirSync(folder)
  for (let index = 0; index < 300; index += 1) fs.writeFileSync(path.join(folder, `item-${index}.txt`), '')
  const large = await decide("Remove-Item 'many/*'", 'full_access')
  assert.equal(large.decision.action, 'approve')
  assert.equal(large.policy.deleteScope.unresolvedTargets.length, 0)
  const { policy, decision } = await decide("Remove-Item 'many/['", 'full_access')
  assert.equal(decision.action, 'prompt')
  assert.equal(policy.confirmEachTime, true)
  assert.ok(policy.deleteScope.unresolvedTargets.length > 0)
})

test('other profiles protect their top-level folders on all three platforms', () => {
  for (const host of hosts) {
    const p = host.platform === 'win32' ? path.win32 : path.posix
    const verb = host.platform === 'win32' ? 'Remove-Item -Recurse' : 'rm -rf'
    for (const folder of ['Documents', 'Desktop', 'Downloads']) {
      for (const target of [p.join(host.otherHome, folder), p.join(host.otherHome, folder.slice(0, 3) + '*')]) {
        assert.ok(scopeFor(`${verb} '${target}'`, host).protectedTargets.length > 0, target)
      }
      assert.equal(scopeFor(`${verb} '${p.join(host.otherHome, folder, 'notes.txt')}'`, host).protectedTargets.length, 0)
    }
  }
})

test('literal move APIs refuse protected sources in every permission mode', async () => {
  const documents = path.join(os.homedir(), 'Documents').replaceAll('\\', '/')
  for (const command of [
    `[IO.Directory]::Move('${documents}', 'moved')`,
    `[System.IO.File]::Move('${documents}', 'moved')`,
    `python -c "import shutil; shutil.move('${documents}', 'moved')"`,
    `python -c "import os; os.replace('${documents}', 'moved')"`,
    `node -e "require('fs').renameSync('${documents}', 'moved')"`,
  ]) {
    for (const mode of ['ask', 'autonomy', 'full_access']) {
      const { decision } = await decide(command, mode)
      assert.equal(decision.action, 'deny', `${mode}: ${command}`)
    }
  }
})

test('outside and unknown move API sources ask once while project moves retain their scope', async () => {
  for (const command of ["[IO.Directory]::Move('../outside', 'moved')", 'python -c "import shutil; shutil.move(source, target)"']) {
    for (const mode of ['ask', 'autonomy', 'full_access']) {
      const { decision, policy } = await decide(command, mode)
      assert.equal(decision.action, 'prompt', `${mode}: ${command}`)
      assert.equal(policy.confirmEachTime, true)
    }
  }
  const { policy } = await decide("[IO.File]::Move('old.txt', 'new.txt')", 'full_access')
  assert.equal(policy.deleteScope.outsideTargets.length, 0)
  assert.equal(policy.deleteScope.unresolvedTargets.length, 0)
})
