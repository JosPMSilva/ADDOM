import test from 'node:test'
import assert from 'node:assert/strict'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { normalizeShellPreference } from '../../src/main/tools/command-tools-policy.mjs'
import { buildShellCandidates, buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'

test('run_command accepts pwsh, the name its results use, as PowerShell', () => {
  assert.equal(validateToolInput('run_command', { command: 'Write-Output ok', shell: 'pwsh' }).success, true)
  assert.equal(validateToolInput('run_command', { command: 'Write-Output ok', shell: 'fish' }).success, false)
  assert.equal(normalizeShellPreference('pwsh'), 'powershell')
  assert.equal(normalizeShellPreference(' PWSH '), 'powershell')
  assert.deepEqual(
    buildShellCandidates(normalizeShellPreference('pwsh')).map((candidate) => candidate.label),
    buildShellCandidates('powershell').map((candidate) => candidate.label),
  )
})

test('pwsh preserves PowerShell path and refusal policy', () => {
  for (const command of [
    "$c = Get-Content -LiteralPath 'README.md'; Write-Output $c.Count",
    "Remove-Item -LiteralPath '../pwsh-outside-fixture.txt'",
    "Set-Content -LiteralPath '.git/config' -Value 'x'",
    'Restart-Computer',
  ]) {
    const alias = buildRunCommandPolicySummary(process.cwd(), { command, shell: 'pwsh' })
    const canonical = buildRunCommandPolicySummary(process.cwd(), { command, shell: 'powershell' })
    assert.deepEqual(alias, canonical, command)
    assert.deepEqual(evaluateRunCommandPolicyDecision(alias), evaluateRunCommandPolicyDecision(canonical), command)
    if (command.startsWith('Remove-Item')) {
      assert.equal(evaluateRunCommandPolicyDecision(alias).decision, 'require_elevation')
    }
    if (command === 'Restart-Computer') {
      assert.equal(evaluateRunCommandPolicyDecision(alias).decision, 'deny')
    }
  }
})

test('pwsh reaches the runner with the canonical preference and unchanged command', async () => {
  const command = 'Write-Output alias-control'
  let calls = 0
  const output = await runCommand(process.cwd(), { command, shell: 'pwsh' }, {
    runWithCandidateImpl: async (candidate, options) => {
      calls += 1
      assert.equal(candidate.label, buildShellCandidates('powershell')[0].label)
      assert.equal(options.shellPreference, 'powershell')
      assert.equal(options.command, command)
      return 'stdout:\nalias-control'
    },
  })
  assert.equal(output, 'stdout:\nalias-control')
  assert.equal(calls, 1)
})

test('pwsh executes a read-only PowerShell command on Windows', { skip: process.platform !== 'win32' }, async () => {
  const output = await runCommand(process.cwd(), {
    command: 'Write-Output $PSVersionTable.PSEdition', shell: 'pwsh', timeout_ms: 15000,
  })
  assert.match(output, /\b(Core|Desktop)\b/)
})
