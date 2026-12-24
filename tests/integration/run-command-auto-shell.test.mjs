import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildShellCandidates, classifyShellDialectMistake, shouldTryNextShellCandidate } from '../../src/main/tools/command-tools-core.mjs'
import { resolveAutoCommandShell } from '../../src/main/tools/command-tools-command-classifier.mjs'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { windowsBackgroundJobLaunch } from '../../src/main/tools/windows-background-job.mjs'

const labels = (command, options = {}) => buildShellCandidates('auto', { commandText: command, ...options }).map((shell) => shell.label)

test('auto picks one interpreter before approval and reads cmd-only built-ins as cmd', { skip: process.platform !== 'win32' }, () => {
  assert.deepEqual(labels("notacmd ' & del /q x & rem '"), ['pwsh', 'powershell'])
  assert.deepEqual(labels('Get-ChildItem'), ['pwsh', 'powershell'])
  for (const command of ['mklink /D link target', 'assoc .txt', 'ver', 'vol C:']) {
    assert.deepEqual(labels(command), ['cmd'], command)
    assert.equal(resolveAutoCommandShell(command), 'cmd', command)
  }
  assert.equal(resolveAutoCommandShell('Get-Content version.txt'), 'powershell')
  // A plain background Python server runs in cmd, one interpreter as for any other command; anything more is PowerShell.
  assert.deepEqual(labels('python -m http.server 8000 --bind 127.0.0.1', { background: true }), ['cmd'])
  assert.deepEqual(labels("python -m http.server 8000 ' & del /q x & rem '", { background: true }), ['pwsh', 'powershell'])
  assert.equal(resolveAutoCommandShell('ver', { platform: 'linux' }), 'bash')
})

test('only a missing shell moves auto to the next shell', () => {
  const next = (message) => shouldTryNextShellCandidate({ err: new Error(message) })
  const spawnError = (fields) => Object.assign(new Error(`${fields.syscall} ${fields.code}`), fields)
  assert.equal(shouldTryNextShellCandidate({ err: spawnError({ code: 'ENOENT', syscall: 'spawn pwsh.exe' }) }), true)
  // A missing file or folder the command itself names is not a missing shell.
  assert.equal(shouldTryNextShellCandidate({ err: spawnError({ code: 'ENOENT', syscall: 'open' }) }), false)
  assert.equal(shouldTryNextShellCandidate({ err: spawnError({ code: 'EACCES', syscall: 'spawn pwsh.exe' }) }), false)
  for (const message of [
    'spawn pwsh.exe ENOENT',
    "notacmd : The term 'notacmd' is not recognized as the name of a cmdlet, function, script file, or operable program.",
    "'notacmd' is not recognized as an internal or external command,",
    'bash: notacmd: command not found',
  ]) assert.equal(next(message), false, message)
  // Windows PowerShell says "as the name", PowerShell 7 "as a name".
  for (const stderr of ["The term 'notacmd' is not recognized as the name of a cmdlet", "The term 'notacmd' is not recognized as a name of a cmdlet"]) {
    assert.equal(classifyShellDialectMistake('notacmd', { shell: 'powershell', stderr }).code, 'powershell_command_not_recognized', stderr)
  }
})

test('a background command also moves on when its shell is not installed', { skip: process.platform !== 'win32' }, () => {
  assert.throws(() => windowsBackgroundJobLaunch('addom-missing-shell.exe', [], { cwd: os.tmpdir() }), (err) => shouldTryNextShellCandidate({ err }))
})

test('a command that started and failed runs once, even when its output mentions ENOENT', { skip: process.platform !== 'win32' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-auto-shell-'))
  try {
    const result = await runCommand(root, {
      command: "Add-Content -LiteralPath replay.txt -Value ran; Write-Error 'ENOENT from the application'; exit 1",
      shell: 'auto', timeout_ms: 60000,
    })
    assert.match(result, /Command exited with code 1/)
    assert.match(result, /ENOENT from the application/)
    assert.deepEqual(fs.readFileSync(path.join(root, 'replay.txt'), 'utf8').split(/\r?\n/).filter(Boolean), ['ran'])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a command PowerShell does not recognize is not run again in cmd', { skip: process.platform !== 'win32' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-auto-shell-'))
  try {
    // cmd would read ' as text and run the echo; PowerShell reads it as one quoted argument.
    const result = await runCommand(root, { command: "notacmd ' & echo ran> marker.txt & rem '", shell: 'auto', timeout_ms: 60000 })
    assert.match(result, /shell set to "cmd"/)
    assert.match(result, /Command exited with code/)
    assert.equal(fs.existsSync(path.join(root, 'marker.txt')), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
