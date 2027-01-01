import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ADDOM's data folder is set outside the temp folder (and never created), so a temp-folder delete
// is judged by the temp rule alone.
process.env.ADDOM_USER_DATA_PATH = path.join(os.homedir(), '.addom-delete-review-data')
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-delete-review-'))
const projectFolder = path.join(fixture, 'project')
for (const folder of ['build', 'dist', 'node_modules']) fs.mkdirSync(path.join(projectFolder, folder), { recursive: true })
for (let index = 0; index < 300; index += 1) {
  for (const folder of ['dist', 'node_modules']) fs.writeFileSync(path.join(projectFolder, folder, `f${index}.txt`), '')
}
after(() => fs.rmSync(fixture, { recursive: true, force: true }))

const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
const { analyzeDeleteTargets } = await import('../../src/main/tools/command-tools-delete-targets.mjs')

const MODES = ['ask', 'autonomy', 'full_access']
const home = os.homedir()
const documents = path.join(home, 'Documents')
const windowsOnly = { skip: process.platform !== 'win32' && 'Windows shells' }

const decide = async (command, permissionMode, { shell = 'auto', cwd = '.' } = {}) => {
  const toolInput = { command, cwd, shell }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode, commandSafetySettings: {} })
  const decision = resolveToolApprovalPromptDecision({ toolName: 'run_command', projectFolder, approvalPolicy: policy, permissionMode, toolInput })
  return { policy, decision }
}

const assertRefused = async (command, options, label = command) => {
  for (const mode of MODES) {
    const { policy, decision } = await decide(command, mode, options)
    assert.equal(decision.action, 'deny', `${mode} ${label}`)
    assert.equal(policy.hardRefusal, true, `${mode} ${label}`)
  }
}

const assertAsksOnce = async (command, options, label = command) => {
  for (const mode of MODES) {
    const { decision } = await decide(command, mode, options)
    assert.equal(decision.action, 'prompt', `${mode} ${label}`)
    assert.equal(decision.confirmEachTime, true, `${mode} ${label}`)
  }
}

const assertRunsOutsideAsk = async (command, options, label = command) => {
  for (const mode of ['autonomy', 'full_access']) {
    const { decision } = await decide(command, mode, options)
    assert.equal(decision.action, 'approve', `${mode} ${label}`)
  }
}

test('protected places named through braced variables, literal groups, runners and listings are refused', windowsOnly, async () => {
  for (const command of [
    'Remove-Item ${env:USERPROFILE}\\Documents -Recurse -Force',
    `Remove-Item ('${documents}') -Recurse -Force`,
    `Remove-Item @('${documents}') -Recurse -Force`,
    `npx rimraf ${documents}`,
    'cd ~; Get-ChildItem | Remove-Item -Recurse -Force',
    `Get-ChildItem "${home}\\*\\*" -Filter Local | Remove-Item -Recurse -Force`,
  ]) await assertRefused(command)
  await assertRefused('Get-ChildItem | Remove-Item -Recurse -Force', { cwd: home }, 'listing the home folder')
})

test('a command that may delete and names a protected place asks once in every mode', windowsOnly, async () => {
  const forward = documents.replace(/\\/g, '/')
  for (const [command, options] of [
    [`Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('${documents}','DeleteAllFiles')`],
    [`$t=[IO.Directory]; $t::Delete('${documents}',$true)`],
    [`python -c "import shutil as s; s.rmtree(r'${documents}')"`],
    [`python -c "import shutil; shutil.rmtree('${forward}' + '')"`],
    [`Remove-Item ('${home}' + '\\Documents') -Recurse -Force`],
    [`Start-Process cmd -ArgumentList '/c rd /s /q ${documents}'`],
    [`git -C ${home} clean -fdx`],
    ['cmd /v:on /c "rd /s /q !USERPROFILE!\\Documents"'],
    ['rd /s /q %USERPROFILE:~0%\\Documents', { shell: 'cmd' }],
    [`for %d in (${documents}) do rd /s /q "%d"`, { shell: 'cmd' }],
  ]) await assertAsksOnce(command, options)
})

test('ordinary project commands no longer ask every time', windowsOnly, async () => {
  for (const [command, options] of [
    ['Remove-Item build -Recurse -Force -Confirm:$false'],
    ['Remove-Item node_modules\\* -Recurse -Force'],
    ['rm -rf dist/*'],
    ['del /q /s dist\\*', { shell: 'cmd' }],
    ['git grep -n "fs.rename" -- src'],
    ['git commit -m "fix os.rename bug"'],
    ['git grep -n "fs.unlink(" -- src'],
    ['git commit -m "docs: fs.rm(path) is safer"'],
  ]) await assertRunsOutsideAsk(command, options)
  // An option such as --rm is not a delete; the outside mount keeps its own approval.
  const docker = await decide('docker run --rm -v "$HOME":/data alpine ls /data', 'full_access')
  assert.deepEqual(docker.policy.deleteScope.namedProtected, [])
  assert.notEqual(docker.decision.confirmEachTime, true)
})

test('a runner placeholder or quoted option value does not hide the command after it', async () => {
  const { splitCommandStatements } = await import('../../src/main/tools/command-tools-statements.mjs')
  for (const command of ['xargs -I {} rm -rf {}', 'xargs -I "{}" rm -rf "{}"']) {
    const [words] = splitCommandStatements(command, { shell: 'bash', platform: 'linux' })
    assert.equal(words.find((word) => word.token === 'rm')?.isCommand, true, command)
  }
})

test('Full access deletes the contents of the system temp folder without asking', windowsOnly, async () => {
  const { decision } = await decide('Remove-Item $env:TEMP\\* -Recurse -Force', 'full_access')
  assert.equal(decision.action, 'approve')
  for (const mode of ['ask', 'autonomy']) {
    assert.equal((await decide('Remove-Item $env:TEMP\\* -Recurse -Force', mode)).decision.confirmEachTime, true, mode)
  }
})

test('POSIX: the contents of /tmp follow the temp rule, and ${HOME} is the home folder', () => {
  const host = { platform: 'linux', homedir: '/home/example', env: { HOME: '/home/example' }, userDataPath: '/home/example/.config/addom', projectRoot: '/home/example/code/proj', cwd: '/home/example/code/proj', tmpdir: '/tmp', shell: 'bash' }
  const temp = analyzeDeleteTargets('rm -rf /tmp/*', host)
  assert.equal(temp.protectedTargets.length, 0)
  assert.equal(analyzeDeleteTargets('rm -rf /tmp', host).protectedTargets.length, 0)
  assert.ok(analyzeDeleteTargets('rm -rf ${HOME}', host).protectedTargets.length > 0)
  assert.ok(analyzeDeleteTargets('rm -rf /etc/*', host).protectedTargets.length > 0)
})

test('a delete whose target is only known when the command runs is not called "outside the project"', windowsOnly, async () => {
  const { confirmOnceWarningKind } = await import('../../src/renderer/components/tool-approval-policy-view.mjs')
  const unresolved = await decide("$p = Join-Path (Get-Location) '.addom-scratch'; New-Item -ItemType Directory $p | Out-Null; Remove-Item -Recurse -Force $p", 'ask', { shell: 'powershell' })
  assert.ok(unresolved.policy.policyReasons.includes('unresolved_delete_target'))
  assert.equal(unresolved.policy.policyReasons.includes('outside_workspace_delete'), false)
  assert.equal(confirmOnceWarningKind({ policy: unresolved.policy }), 'unresolvedDelete')
  const outside = await decide('Remove-Item -Recurse D:/zz-outside-test', 'ask', { shell: 'powershell' })
  assert.ok(outside.policy.policyReasons.includes('outside_workspace_delete'))
  assert.equal(confirmOnceWarningKind({ policy: outside.policy }), 'outsideDelete')
})

test('a slash given to a text method is a character, not the root of the drive', windowsOnly, () => {
  const host = { platform: 'win32', homedir: home, env: {}, userDataPath: path.join(home, 'addom-data'), projectRoot: projectFolder, cwd: projectFolder, shell: 'powershell' }
  const named = (text) => {
    const found = analyzeDeleteTargets(text, host)
    return [...found.namedProtected, ...found.protectedTargets]
  }
  const script = (slash) => `$n = $p.Replace('\\\\', ${slash}); node -e "db.exec('DELETE FROM t')"`
  assert.deepEqual(named(script("'/'")), [])
  assert.deepEqual(named("$n = $p -replace '\\\\', '/'; node -e \"db.exec('DELETE FROM t')\""), [])
  assert.ok(named("[IO.Directory]::Delete('/')").length > 0)
  assert.ok(named("$p.Replace('a', 'b'); [IO.Directory]::Delete('/')").length > 0)
})

test('a project delete beside an outside path is not called unresolved, and Full access runs it', async () => {
  const { confirmOnceWarningKind } = await import('../../src/renderer/components/tool-approval-policy-view.mjs')
  const command = 'cat ../README.md && rm local.tmp'
  const { policy, decision } = await decide(command, 'ask', { shell: 'bash' })
  assert.equal(decision.confirmEachTime, true)
  const reasons = policy.policyReasons || []
  assert.equal(reasons.includes('unresolved_delete_target'), false)
  assert.equal(reasons.includes('outside_workspace_delete'), false)
  assert.equal(confirmOnceWarningKind({ policy }), 'generic')
  assert.equal((await decide(command, 'full_access', { shell: 'bash' })).decision.action, 'approve')
})

test('a script that only talks about moving, or drops a property, is no removal', windowsOnly, async () => {
  const script = (body) => `@'\n${body}\n'@ | node -`
  for (const body of [
    "// Only prints a line.\nconsole.log('the dot moves again', 1 + 1)",
    'const page = 1; // the row is removed later\nconsole.log(page)',
    "for (const k of Object.keys(kept)) delete globalThis[k]\nassert.match(html, /<button disabled/)",
  ]) {
    const { policy } = await decide(script(body), 'ask')
    assert.equal(policy.policyReasons.includes('unresolved_delete_target'), false, body)
    assert.notEqual(policy.confirmEachTime, true, body)
    assert.equal(policy.policyReasons.includes('external_path_access'), false, body)
  }
  // A // given to a command is still the root of the drive.
  for (const command of ['Get-ChildItem //', 'bash <<EOF\nls // x\nEOF']) {
    assert.ok((await decide(command, 'ask')).policy.policyReasons.includes('external_path_access'), command)
  }
  // The same words beside a real removal of a protected place still ask or are refused.
  for (const body of ["require('fs').rmSync('/', { recursive: true }) // it moves", "// moves\nfs.rm('C:/Users')", "require('fs').unlinkSync('//')"]) {
    const { policy, decision } = await decide(script(body), 'full_access')
    assert.notEqual(decision.action, 'approve', body)
    assert.ok(policy.confirmEachTime || policy.hardRefusal, body)
  }
  for (const command of ['bash <<EOF\nrm -rf // \nEOF', 'bash <<EOF\n rm -rf //\nEOF']) {
    assert.notEqual((await decide(command, 'full_access')).decision.action, 'approve', command)
  }
})

test('a command over the length limit is refused before anyone is asked, with the way out', async () => {
  for (const mode of MODES) {
    const { policy, decision } = await decide(`echo ${'x'.repeat(4000)}`, mode)
    assert.equal(decision.action, 'deny', mode)
    assert.match(policy.hints[0], /exceeds max length \(4000 chars\)\. Nothing ran\. Write it to a script file/)
  }
  assert.notEqual((await decide('echo short', 'ask')).policy.reason, 'command_too_long')
})
