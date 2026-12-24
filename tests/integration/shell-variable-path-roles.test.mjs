import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'
import { attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'

const projectFolder = process.cwd()
const reads = [
  ['powershell', '$n = 3; Write-Output $n'],
  ['powershell', "$c = Get-Content -LiteralPath 'src/cli.js'; $c.Count"],
  ['powershell', "$c = Get-Content -LiteralPath 'src/cli.js'; 'total_lines=' + $c.Count"],
  ['powershell', '$c = Get-Content src/cli.js; "total_lines=$($c.Count)"'],
  ['powershell', "$c = Get-Content src/cli.js; Write-Output ('total_lines=' + $c.Count)"],
  ['powershell', 'powershell -NoProfile -Command "$c = Get-Content src/cli.js; \'total_lines=\' + $c.Count"'],
  ['powershell', 'powershell -NoProfile -Command \'$c = Get-Content src/cli.js; "total_lines=$($c.Count)"\''],
  ['powershell', '$files = Get-ChildItem src; $files | Measure-Object'],
  ['powershell', 'foreach ($f in Get-ChildItem src) { $f.Name }'],
  ['powershell', "$p = 'src/cli.js'; Get-Content $p"],
  ['powershell', "$env:FOO = 'x'; npm test"],
  ['powershell', 'powershell -NoProfile -Command "$c = Get-Content src/cli.js; Write-Output $c.Count"'],
  ['bash', 'for f in src/*.js; do wc -l "$f"; done'],
  ['bash', 'x=src/cli.js; wc -l "$x"'],
  ['powershell', "$p='src/cli.js'; pwsh -Command 'Write-Output ok'; Get-Content $p"],
  ['bash', "x=src/cli.js; bash -c 'echo ok'; cat \"$x\""],
]

test('value variables and literal project-path bindings do not request host access', () => {
  for (const [shell, command] of reads) {
    const policy = buildRunCommandPolicySummary(projectFolder, { command, shell })
    assert.equal(policy.pathScope, 'root_only', command)
    assert.ok(['allow', 'allow_with_warning'].includes(evaluateRunCommandPolicyDecision(policy, { permissionMode: 'autonomy' }).decision), command)
    if (shell === 'bash' && process.platform === 'win32') continue // Windows terminals expose PowerShell/cmd.
    const terminal = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
      policyDecision: 'allow', resolvedCwd: projectFolder, shell }, { toolInput: { data: '\r' }, pendingInput: command,
      projectFolder, permissionMode: 'autonomy' })
    assert.notEqual(terminal.submittedCommand?.policyDecision, 'require_elevation', command)
  }
})

test('unknown and external path variables still require host review', () => {
  for (const [shell, command] of [
    ['powershell', 'Copy-Item README.md "$env:TEMP/out.txt"'],
    ['powershell', 'Add-Content $PROFILE example'],
    ['powershell', 'Get-Content $unknown'],
    ['powershell', "$p = 'src/file'; $p = Read-Host; Copy-Item README.md $p"],
    ['powershell', 'Copy-Item README.md $f.FullName'],
    ['powershell', '$c=Get-Content src/cli.js; Copy-Item README.md $c.Count'],
    ['powershell', '$c=Get-Content src/cli.js; Get-Content "$($c.Count)"'],
    ['powershell', '$c=Get-Content src/cli.js; "$($c.Count + (Read-Host))"'],
    ['bash', 'for f in src/*.js; do cp README.md "$f"; done'],
    ['bash', "bash -c 'x=src/file'; cp README.md \"$x\""],
    ['bash', 'x=/tmp/out; x=src/file true; cat "$x"'],
    ['bash', 'x=/tmp/out; if false; then\nx=src/file\nfi; cat "$x"'],
    ['bash', 'x=src/file; read x; cat "$x"'],
    ['bash', 'x=src/file; export x=/tmp/out; cat "$x"'],
    ['bash', 'x=src/file; printf -v x /tmp/out; cat "$x"'],
    ['bash', 'x=src/file; x+=suffix; cat "$x"'],
    ['bash', 'for f in src/*.js; do read f; cat "$f"; done'],
    ['powershell', "$p = 'src/file'; Microsoft.PowerShell.Utility\\Set-Variable p (Read-Host); Get-Content $p"],
    ['powershell', "$p = 'src/file'; if ($flag) { $p = Read-Host }; Get-Content $p"],
    ['powershell', "$p = 'src/file'; Set-Variable p (Read-Host); Get-Content $p"],
    ['powershell', '& $unknown.FullName'],
    ['powershell', '& $unknown'],
    ['powershell', 'rg needle $dir.FullName'],
    ['powershell', 'git -C $repo.FullName status'],
    ['bash', 'x=/tmp/external; "$x"'],
    ['bash', '$unknown'],
    ['powershell', "pwsh -Command \"$p = 'src/file'\"; Copy-Item README.md $p"],
    ['powershell', "$env:TEMP = Read-Host; Copy-Item README.md $env:TEMP"],
  ]) {
    const policy = buildRunCommandPolicySummary(projectFolder, { command, shell })
    assert.equal(evaluateRunCommandPolicyDecision(policy, { permissionMode: 'autonomy' }).decision, 'require_elevation', command)
  }
})
