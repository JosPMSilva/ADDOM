import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { extractCommandPathRefs, resolvePathRefForPolicy } from '../../src/main/tools/command-tools-path-refs.mjs'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'
import { analyzeCommandDataAccess } from '../../src/main/tools/command-tools-data-access.mjs'
import { resolveAddomDataGuard } from '../../src/main/tools/addom-data-paths.mjs'

for (const [platform, projectRoot, home, temp] of [
  ['win32', 'C:/work/project', 'C:/profiles/example', 'C:/temp'],
  ['linux', '/work/project', '/home/example', '/tmp'],
  ['darwin', '/work/project', '/Users/example', '/tmp'],
]) {
  test(`environment paths resolve or remain explicitly unknown on ${platform}`, () => {
    const env = { TEMP: temp, TMP: temp, APPDATA: home, LOCALAPPDATA: home, USERPROFILE: home }
    const options = { projectRoot, resolvedCwd: projectRoot, platform, env, homedir: home }
    for (const token of ['$env:TEMP/file.txt', '${env:TEMP}/file.txt', '%TEMP%/file.txt', '$TMP/file.txt', '~/file.txt', '$HOME/file.txt']) {
      const result = resolvePathRefForPolicy(token, options)
      assert.ok(result && !result.includes('$') && !result.includes('%') && !result.includes('~'), token)
      assert.ok(!result.replaceAll('\\', '/').startsWith(projectRoot), token)
    }
    for (const token of ['$PROFILE', '$env:UNDEFINED/file.txt', '%UNDEFINED%/file.txt', '$UNDEFINED/file.txt']) {
      assert.equal(resolvePathRefForPolicy(token, options), '', token)
      assert.ok(extractCommandPathRefs(`Copy-Item README.md "${token}"`, { platform }).rawRefs.includes(token), token)
    }
  })
}

test('environment and automatic-variable paths require host approval instead of project approval', () => {
  for (const command of [
    'Copy-Item README.md "$env:TEMP/file.txt"', 'Get-Content "$env:APPDATA/addom/memory.db"',
    'Copy-Item README.md "%APPDATA%/addom/advanced.toml"', 'Add-Content $PROFILE example',
    'cp README.md ~/.bashrc', 'echo hi | tee -a ~/.bashrc', 'Copy-Item README.md $env:UNKNOWN',
  ]) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command, shell: 'powershell' })
    assert.equal(evaluateRunCommandPolicyDecision(policy).decision, 'require_elevation', command)
  }
})

test('project-relative literal paths retain their project scope', () => {
  const policy = buildRunCommandPolicySummary(process.cwd(), { command: 'cp README.md docs/copy.md', shell: 'powershell' })
  assert.equal(evaluateRunCommandPolicyDecision(policy).decision, 'allow')
})


test('a project selected through a link keeps its own resolved files in project scope', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-env-scope-'))
  try {
    const project = path.join(fixture, 'project')
    const selected = path.join(fixture, 'selected')
    fs.mkdirSync(project)
    fs.symlinkSync(project, selected, process.platform === 'win32' ? 'junction' : 'dir')
    const policy = buildRunCommandPolicySummary(selected, { command: 'cp README.md docs/copy.md', shell: 'powershell' })
    assert.equal(evaluateRunCommandPolicyDecision(policy).decision, 'allow')
    const outside = path.join(fixture, 'outside')
    fs.mkdirSync(outside)
    fs.symlinkSync(outside, path.join(project, 'external'), process.platform === 'win32' ? 'junction' : 'dir')
    const escaping = buildRunCommandPolicySummary(selected, { command: 'cp README.md external/file.txt', shell: 'powershell' })
    assert.equal(evaluateRunCommandPolicyDecision(escaping).decision, 'require_elevation')
  } finally { fs.rmSync(fixture, { recursive: true, force: true }) }
})

const inPowerShell = (command) => buildRunCommandPolicySummary(process.cwd(), { command, shell: 'powershell' })

test('reading a file into a variable and printing a range of its lines is a plain read', () => {
  for (const command of [
    '$a=gc package.json; $a[2..9]', '$a = Get-Content package.json; $a[1..3]; $a[-1]; $a',
    '$lines = gc package.json | select -First 9\n$lines[0,2]', '(gc package.json)[1..3]', '$a = git status --short; $a',
  ]) {
    const policy = inPowerShell(command)
    assert.equal(policy.commandClass, 'project_readonly_shell', command)
    assert.equal(evaluateRunCommandPolicyDecision(policy).decision, 'allow', command)
  }
})

test('a variable does not hide an outside file, a change or code', () => {
  for (const command of [
    '$a=gc ../x.txt; $a[0]', '(gc ../x.txt)[0]', '$a=gc package.json; gc $a[0]', '$a=gc package.json; & $a[0]',
    '$a=gc package.json; . $a', '$a=gc package.json; iex $a[0]', '$a=gc package.json; $a[0].Delete()',
    '$a=gc package.json; $a[(rm README.md)]', '$a=gc package.json; $a[0..$(rm README.md)]', '$a=gc package.json; $a[0] > README.md',
    '$a=gc package.json > README.md', '$a=rm README.md', '(rm README.md)[0]', '$a=node x.js; $a', '$env:PATH=gc package.json',
  ]) {
    const policy = inPowerShell(command)
    const plainRead = policy.commandClass === 'project_readonly_shell' && evaluateRunCommandPolicyDecision(policy).decision === 'allow'
    assert.equal(plainRead, false, command)
  }
})

test('a link in the project that leads outside asks, however its lines are read', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'line-read-')))
  try {
    const project = path.join(root, 'project')
    fs.mkdirSync(path.join(root, 'outside'))
    fs.mkdirSync(project)
    fs.symlinkSync(path.join(root, 'outside'), path.join(project, 'linked'), 'junction')
    for (const command of ['$a=gc linked/x.txt; $a[0]', '(gc linked/x.txt)[0..9]', '(gc ./linked)[0]']) {
      const policy = buildRunCommandPolicySummary(project, { command, shell: 'powershell' })
      assert.notEqual(evaluateRunCommandPolicyDecision(policy).decision, 'allow', command)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the app data folder is recognised when it is read into a variable or by line numbers', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'data-read-')))
  try {
    const guard = resolveAddomDataGuard({ userDataPath: root })
    for (const file of ['memory.db', 'vault.json']) {
      const target = path.join(root, file).replaceAll('\\', '/')
      for (const command of [`gc ${target}`, `$a=gc ${target}; $a[0..9]`, `$a = gc ${target}; $a`, `(gc ${target})[0..9]`, `(gc '${target}')[0..9]`, `(gc "${target}")[0]`, `$p='${target}'; $a=gc $p; $a[0]`]) {
        const access = analyzeCommandDataAccess(command, { shell: 'powershell', projectRoot: process.cwd(), guard })
        assert.deepEqual(access, { dataAccess: true, vaultAccess: file === 'vault.json' }, command)
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('text that PowerShell only compares with is not a path outside the project', () => {
  const refs = (command) => buildRunCommandPolicySummary(process.cwd(), { command, shell: 'powershell' })
  for (const command of [
    String.raw`Get-ChildItem -Recurse -File | Where-Object { $_.FullName -notmatch '\\node_modules\\' }`,
    String.raw`gci | ?{$_.FullName -notmatch "\\(dist|build)\\"}`,
    String.raw`gci | Where-Object FullName -notlike '\\dist\\*'`,
    String.raw`if (($name) -match '\\a\\') { Get-Item README.md }`,
    String.raw`Select-String -Path README.md -Pattern '\\bfoo\\b'`,
  ]) assert.deepEqual(refs(command).pathRefs.resolvedExternalPaths, [], command)
  // The same words where a program opens them, and real paths beside a pattern, still count.
  for (const command of [
    String.raw`tool.exe -match '\\server\share\x'`,
    String.raw`& $tool -match '\\server\share\x'`,
    String.raw`Remove-Item $x -match '\\server\share\x'`,
    String.raw`Get-Content -Pattern '\\server\share\x'`,
    String.raw`Get-ChildItem \\server\share\x | Where-Object { $_.FullName -notmatch '\\dist\\' }`,
    String.raw`gci | ? { $_.Name -match '\\a\\' } | Copy-Item -Destination '\\server\share\x'`,
  ]) assert.ok(refs(command).pathRefs.resolvedExternalPaths.length > 0, command)
})
