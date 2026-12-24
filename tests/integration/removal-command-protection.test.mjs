import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeDeleteTargets } from '../../src/main/tools/command-tools-delete-targets.mjs'

const windows = { platform: 'win32', homedir: 'C:/Users/example', projectRoot: 'C:/work/project', cwd: 'C:/work/project', env: {}, userDataPath: '', tmpdir: 'C:/temp', shell: 'powershell' }

test('Windows native listing filters keep their broader extensionless matches protected', () => {
  for (const pattern of ['Doc*.*', 'Documents.', 'Documents???', 'Doc*.?', 'DOCUME~?', '*1', 'Docume*1']) {
    const scope = analyzeDeleteTargets(`Get-ChildItem ~ -Filter '${pattern}' | Remove-Item -Recurse`, windows)
    assert.ok(scope.protectedTargets.length > 0, pattern)
  }
  assert.equal(analyzeDeleteTargets('Get-ChildItem ~ -Filter *.log | Remove-Item', windows).protectedTargets.length, 0)
})

test('standard other-profile folders stay protected when the current home is elsewhere', () => {
  for (const [platform, homedir, target] of [
    ['linux', '/custom/profiles/example', '/home/test/Documents'],
    ['darwin', '/custom/profiles/example', '/Users/test/Documents'],
    ['win32', 'D:/custom/profiles/example', 'C:/Users/test/Documents'],
  ]) {
    const scope = analyzeDeleteTargets(`rm -rf '${target}'`, { ...windows, platform, homedir })
    assert.ok(scope.protectedTargets.length > 0, `${platform}: ${target}`)
    const file = analyzeDeleteTargets(`rm -rf '${target}/notes.txt'`, { ...windows, platform, homedir })
    assert.equal(file.protectedTargets.length, 0)
  }
})

test('readable API removal sources remain protected across argument whitespace', () => {
  for (const command of [
    "[IO.Directory]::Move( 'C:/Users/example/Documents', 'moved')",
    "[IO.Directory]::Delete( 'C:/Users/example/Documents', $true)",
    "node -e \"require('fs').promises.rename('C:/Users/example/Documents', 'moved')\"",
    "node -e \"fs.promises.rm('C:/Users/example/Documents', { recursive: true })\"",
    "node -e \"require('node:fs/promises').rename('C:/Users/example/Documents', 'moved')\"",
  ]) {
    const scope = analyzeDeleteTargets(command, windows)
    assert.ok(scope.protectedTargets.length > 0, command)
  }
})

test('promise removal APIs preserve outside, project and unknown source classifications', () => {
  for (const api of ['fs.promises.rename', 'fs.promises.rm', "require('fs/promises').unlink"]) {
    const scopeFor = source => analyzeDeleteTargets(`node -e "${api}(${source}, 'moved')"`, windows)
    assert.equal(scopeFor("'C:/outside/notes.txt'").outsideTargets.length, 1, api)
    const project = scopeFor("'notes.txt'")
    assert.equal(project.outsideTargets.length, 0, api)
    assert.equal(project.unresolvedTargets.length, 0, api)
    assert.ok(scopeFor('source').unresolvedTargets.length > 0, api)
  }
})
