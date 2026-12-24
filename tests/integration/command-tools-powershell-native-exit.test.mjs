import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { buildShellCandidates } from '../../src/main/tools/command-tools-core.mjs'

const shells = process.platform === 'win32'
  ? buildShellCandidates('powershell').filter((shell) => !spawnSync(shell.bin, ['-NoProfile', '-Command', 'exit 0']).error)
  : []

// Every case starts its own shell; they run side by side, each with its own 15 s limit.
function runShell(bin, args) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000, windowsHide: true })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => resolve({ error, status: null, stderr }))
    child.on('close', (status) => resolve({ status, stderr }))
  })
}

for (const shell of shells.filter(shell => shell.label !== 'pwsh')) {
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
    const runs = [false, true].flatMap((structuredErrors) => cases.map(async ([command, expected]) => {
      const result = await runShell(shell.bin, shell.args(command, { structuredErrors }))
      return { command, expected, result }
    }))
    for (const { command, expected, result } of await Promise.all(runs)) {
      assert.equal(result.error?.code, undefined, command)
      assert.equal(result.status, expected, `${command}\n${result.stderr}`)
    }
  })
}
