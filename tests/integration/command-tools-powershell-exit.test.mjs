import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import os from 'node:os'
import { buildShellCandidates } from '../../src/main/tools/command-tools-core.mjs'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'

const shells = process.platform === 'win32'
  ? buildShellCandidates('powershell').filter((shell) => !spawnSync(shell.bin, ['-NoProfile', '-Command', 'exit 0']).error)
  : []

// Every case starts its own shell, with its own 15 s limit. They run side by side, at most one per CPU,
// so a small machine running the rest of the suite is not starved.
async function runLimited(tasks, limit = Math.max(1, os.availableParallelism())) {
  const results = new Array(tasks.length)
  let next = 0
  const worker = async () => { while (next < tasks.length) { const index = next++; results[index] = await tasks[index]() } }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return results
}

function runShell(bin, args) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000, windowsHide: true })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => resolve({ error, status: null, stderr }))
    child.on('close', (status) => resolve({ status, stderr }))
  })
}

for (const shell of shells.filter(shell => shell.label === 'pwsh')) {
  test(`${shell.label} preserves a final native exit code and original PowerShell semantics`, async () => {
    const cases = [
      ['node -e "process.exit(3)"', 3],
      ['node -e "process.exit(7)" # trailing comment', 7],
      ['& "node" -e "process.exit(4)"', 4],
      ['Set-Alias addomNode node; addomNode -e "process.exit(5)"', 5],
      ['node -e "process.exit(3)"; Write-Output ok', 0],
      ['Write-Output ok', 0],
      ['node -e "process.exit(3)"; Write-Error failure', 1],
      ['Write-Error earlier; node -e "process.exit(3)"', 3],
      ['Write-Error failure', 1],
      ['throw "failure"', 1],
      ['exit 9', 9],
      ['node -e "process.stdout.write(\'apostrophe $ quoted\')"', 0],
      ['node -e "process.exit(3)" | Out-Null', 1],
      ['if ($true) { Write-Error failure }', 1],
    ]
    const runs = [false, true].flatMap((structuredErrors) => cases.map(([command, expected]) => async () => {
      const result = await runShell(shell.bin, shell.args(command, { structuredErrors }))
      return { command, expected, result }
    }))
    for (const { command, expected, result } of await runLimited(runs)) {
      assert.equal(result.error?.code, undefined, command)
      assert.equal(result.status, expected, `${command}\n${result.stderr}`)
    }
  })
}

test('PowerShell exit test has an available shell on Windows', () => {
  if (process.platform === 'win32') assert.ok(shells.length > 0)
})

test('runCommand reports the actual final native PowerShell exit code', { skip: process.platform !== 'win32' }, async () => {
  assert.match(await runCommand(process.cwd(), {
    command: 'node -e "process.exit(3)"', shell: 'powershell', timeout_ms: 15_000,
  }), /Command exited with code 3/)
})

test('PowerShell output with accents arrives intact from cmdlets and native programs', { skip: process.platform !== 'win32' }, async () => {
  const cmdlet = await runCommand(process.cwd(), {
    command: 'Write-Output "ação çé ñ ü"', shell: 'powershell', timeout_ms: 15_000,
  })
  assert.match(String(cmdlet.output ?? cmdlet), /ação çé ñ ü/)
  const native = await runCommand(process.cwd(), {
    command: `node -e "console.log('ligação')"`, shell: 'powershell', timeout_ms: 15_000,
  })
  assert.match(String(native.output ?? native), /ligação/)
})


test('reported PowerShell errors fail an exit-zero command; caught errors and native stderr do not', { skip: process.platform !== 'win32' }, async () => {
  for (const command of [
    `'{"": 1}' | ConvertFrom-Json; Write-Output 'later success'`,
    `Write-Error 'earlier failure'; Write-Output 'later success'`,
  ]) {
    await assert.rejects(runCommand(process.cwd(), { command, shell: 'powershell', timeout_ms: 15000 }), error => {
      assert.equal(error.code, 'powershell_error_stream')
      assert.equal(error.shellErrorStream, true)
      assert.match(error.message, /later success/)
      return true
    })
  }
  const caughtCmdlet = await runCommand(process.cwd(), { command: `try { '{"":1}' | ConvertFrom-Json -ErrorAction Stop } catch {}; Write-Output 'ok'`, shell: 'powershell' })
  assert.match(caughtCmdlet, /ok/)
  const caught = await runCommand(process.cwd(), { command: `try { throw 'handled' } catch {}; Write-Output 'ok'`, shell: 'powershell' })
  assert.match(caught, /ok/)
  const stderr = await runCommand(process.cwd(), { command: `node -e "console.error('native diagnostic')"; Write-Output 'ok'`, shell: 'powershell' })
  assert.match(stderr, /native diagnostic/)
})

test('objects PowerShell shows as a table reach the result, with what follows them', { skip: process.platform !== 'win32' }, async () => {
  for (const shell of shells) {
    for (const structuredErrors of [false, true]) {
      const args = shell.args("[pscustomobject]@{ Name = 'first-row' }; Write-Output 'after'", { structuredErrors })
      const { status, stdout } = spawnSync(shell.bin, args, { encoding: 'utf8', timeout: 15_000, windowsHide: true })
      assert.equal(status, 0, shell.label)
      assert.match(stdout, /first-row[\s\S]*after/, shell.label)
    }
  }
})
