import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { extractCommandPathRefs, resolvePathRefForPolicy } from '../../src/main/tools/command-tools-path-refs.mjs'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'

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
