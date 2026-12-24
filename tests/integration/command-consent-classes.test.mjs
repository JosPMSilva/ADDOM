import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { buildApprovalPolicyForTool, attachSubmittedTerminalCommand } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { recordApprovalGrant, resolveApprovalGrantOptions, resolveApprovalGrantSource } from '../../src/main/chat/approval-grants.mjs'
import { ownJobsNamedByStop, readProcessStopTargets } from '../../src/main/tools/command-tools-process-stop.mjs'

const projectFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-consent-classes-'))
fs.mkdirSync(path.join(projectFolder, '.git'))
test.after(() => fs.rmSync(projectFolder, { recursive: true, force: true }))
const classes = {
  host_configuration_mutation: [
    ['setx EXAMPLE value', 'cmd'],
    ['[Environment]::SetEnvironmentVariable("EXAMPLE", "value", "User")', 'powershell'],
    ['$scope="User"; [Environment]::SetEnvironmentVariable("EXAMPLE", "value", $scope)', 'powershell'],
    ['[Environment]::SetEnvironmentVariable("EXAMPLE", "value", [EnvironmentVariableTarget]::Machine)', 'powershell'],
    ['Set-ItemProperty -Path HKCU:\\Software\\Example -Name Value -Value x', 'powershell'],
    ['New-Item -Path:HKCU:\\Software\\Example', 'powershell'],
    ['sp HKCU:\\Software\\Example -Name Value -Value x', 'powershell'],
    ['reg add HKCU\\Software\\Example /f', 'cmd'],
    ['cmd /c ""reg" add HKCU\\Software\\Example /f"', 'powershell'],
    ['sc.exe create Example binPath= calc.exe', 'cmd'],
    ['systemctl enable example', 'bash'],
    ['systemctl --host example restart service', 'bash'],
    ['service example restart', 'sh'],
    ['net.exe start Example', 'cmd'],
    ['launchctl bootstrap gui/1000 example.plist', 'bash'],
    ['schtasks /create /tn Example /tr calc /sc once /st 00:00', 'cmd'],
    ['cmd /c ""schtasks" /delete /tn Example /f"', 'powershell'],
    ['Register-ScheduledTask -Action (New-ScheduledTaskAction -Execute calc)', 'powershell'],
    ['Unregister-ScheduledTask -TaskName Example', 'powershell'],
    ['wmic process call create calc.exe', 'cmd'],
  ],
  outward_publish: [
    ...['npm', 'pnpm', 'yarn', 'bun', 'cargo'].map(p => [`${p} publish`, 'bash']),
    ['npm --workspace example publish', 'bash'],
    ['npx --yes np', 'bash'],
    ['npm exec -- np', 'bash'],
    ['gh release create example', 'bash'],
    ['gh pr create --title example', 'bash'],
    ['docker push example', 'bash'],
    ['twine upload dist/*', 'bash'],
    ['python -m twine upload dist/*', 'bash'],
    ['python -I -m twine upload dist/*', 'bash'],
    ['pnpm dlx np', 'bash'],
    ['bash -c "npm publish"', 'bash'],
  ],
  project_wipe_or_history_rewrite: [
    ['rm -rf .', 'bash'],
    ['Remove-Item -Recurse -Force .git', 'powershell'],
    ['$p=".git"; Remove-Item -Recurse $p', 'powershell'],
    ['cmd /c "rd /s /q .git"', 'powershell'],
    ['git clean -fdx', 'bash'],
    ['git clean --force -d -x', 'bash'],
    ['git reset --hard', 'bash'],
    ['git -c color.ui=false reset --hard HEAD', 'bash'],
    ['git rebase main', 'bash'],
    ['git filter-branch --all', 'bash'],
    ['git commit --amend --no-edit', 'bash'],
    ['git reset --soft HEAD~1', 'bash'],
    ['git branch --force feature HEAD~1', 'bash'],
    ['git checkout -B feature main', 'bash'],
    ['git update-ref refs/heads/main HEAD~1', 'bash'],
    ['git push --force-with-lease', 'bash'],
  ],
  process_termination: [
    ['Stop-Process -Id 28548 -Force', 'powershell'],
    ['$listeners = Get-NetTCPConnection -LocalPort 5000 -State Listen; foreach ($listener in $listeners) { Stop-Process -Id $listener.OwningProcess -Force }', 'powershell'],
    ['Get-Process node | Stop-Process', 'powershell'],
    ['taskkill /PID 123 /T /F', 'cmd'],
    ['taskkill.exe /IM node.exe /F', 'cmd'],
    ['kill -9 123', 'bash'],
    ['pkill -f server', 'bash'],
    ['killall node', 'bash'],
    ['fuser -k 3000/tcp', 'bash'],
    ['npx kill-port 3000', 'bash'],
  ],
}

test('a process stop names literal targets and the ADDOM jobs they reach', () => {
  assert.deepEqual(readProcessStopTargets('taskkill /PID 123 /F', { shell: 'cmd' }), { stops: true, untargeted: false, pids: [123], ports: [] })
  assert.deepEqual(readProcessStopTargets('$l = Get-NetTCPConnection -LocalPort:5000; Stop-Process -Id $l.OwningProcess', { shell: 'powershell' }),
    { stops: true, untargeted: false, pids: [], ports: [5000] })
  const jobs = [{ id: 'a', pid: 10, ports: [5000] }, { id: 'b', pid: 20, ports: [] }, { id: 'c', pid: null, processIds: [40] }]
  const named = (command, shell = 'bash') => ownJobsNamedByStop(command, jobs, { shell }).map(job => job.id)
  assert.deepEqual(named('fuser -k 5000/tcp'), ['a'])
  assert.deepEqual(named('kill 20'), ['b'])
  assert.deepEqual(named('$l = Get-NetTCPConnection -LocalPort 5000; Stop-Process -Id $l.OwningProcess', 'powershell'), ['a'])
  assert.deepEqual(named('Get-NetTCPConnection -LocalPort 5000 | Stop-Process', 'powershell'), ['a'])
  // A stop on a variable counts only when that variable holds the port lookup, or loops over it.
  assert.deepEqual(named('Get-NetTCPConnection -LocalPort 5000; $p = Get-Process chrome; Stop-Process -Id $p.Id', 'powershell'), [])
  assert.deepEqual(named('$l = Get-NetTCPConnection -LocalPort 5000; foreach ($c in $l) { Stop-Process -Id $c.OwningProcess }', 'powershell'), ['a'])
  // Only the port lookup itself fills the variable, and any later assignment replaces it.
  assert.deepEqual(named('$p = Get-NetTCPConnection -LocalPort 5000; $p = Get-Process explorer; Stop-Process -Id $p.Id', 'powershell'), [])
  assert.deepEqual(named('$p=Get-NetTCPConnection -LocalPort 5000; $p += Get-Process explorer; Stop-Process -Id $p.Id', 'powershell'), [])
  assert.deepEqual(named('$p = Get-Process explorer -LocalPort 5000; Stop-Process -Id $p.Id', 'powershell'), [])
  assert.deepEqual(named('$p=Get-NetTCPConnection -LocalPort 5000; Stop-Process -Id $p.OwningProcess', 'powershell'), ['a'])
  // A server under the job's shell is the job's too.
  assert.deepEqual(named('Stop-Process -Id 40', 'powershell'), ['c'])
  assert.deepEqual(named('kill 30'), [])
})

test('a stop that may also reach a process ADDOM did not start names no ADDOM job', () => {
  const jobs = [{ id: 'a', pid: 10, ports: [5000] }, { id: 'c', pid: null, ports: [] }]
  for (const [command, shell] of [
    ['kill 10 99999', 'bash'],
    ['kill 10; pkill node', 'bash'],
    ['Get-NetTCPConnection -LocalPort 5000; Stop-Process -Id 99999', 'powershell'],
    ['kill 0', 'bash'],
    ['Stop-Process -Name node', 'powershell'],
  ]) {
    assert.deepEqual(ownJobsNamedByStop(command, jobs, { shell }), [], command)
  }
})

test('asking about a process is not stopping one', () => {
  for (const [command, shell] of [['kill -l', 'bash'], ['kill -0 123', 'bash'], ['Stop-Process -Id 1 -WhatIf', 'powershell'], ['taskkill /?', 'cmd'],
    ['fuser 3000/tcp', 'bash'], ['Get-Process node', 'powershell'], ['Write-Output "taskkill /F"', 'powershell']]) {
    assert.equal(readProcessStopTargets(command, { shell }).stops, false, command)
  }
})

for (const [reason, commands] of Object.entries(classes)) {
  test(`${reason} asks on each call, including terminal submissions and existing grants`, async () => {
    const ordinaryInput = { command: 'node -e "console.log(1)"' }
    const ordinary = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: ordinaryInput, projectFolder, permissionMode: 'ask' })
    const grantBase = { toolName: 'run_command', projectFolder, threadId: reason, turnId: 'turn' }
    await recordApprovalGrant({ ...grantBase, policy: ordinary, toolInput: ordinaryInput, approvalMeta: { grant: { scope: 'rest_of_turn' } } })
    for (const [command, shell] of commands) {
      for (const permissionMode of ['ask', 'autonomy']) {
        const toolInput = { command, shell }
        const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
        assert.notEqual(approvalPolicy.policyDecision, 'deny', command)
        assert.ok(approvalPolicy.policyReasons.includes(reason), command)
        assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, approvalPolicy, permissionMode, projectFolder }).action, 'prompt', command)
        assert.deepEqual(resolveApprovalGrantOptions({ ...grantBase, policy: approvalPolicy, toolInput }), { restOfTurn: false, alwaysAllowCommand: false }, command)
        assert.equal(resolveApprovalGrantSource({ ...grantBase, policy: approvalPolicy, toolInput, settings: {} }), '', command)
        const terminal = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model', policyDecision: 'allow', resolvedCwd: projectFolder }, { toolInput: { data: command, submit: true }, projectFolder, permissionMode })
        assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', approvalPolicy: terminal, permissionMode, projectFolder }).action, 'prompt', command)
      }
      if (reason !== 'project_wipe_or_history_rewrite') {
        const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command, shell }, projectFolder, permissionMode: 'full_access' })
        assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', approvalPolicy, permissionMode: 'full_access', projectFolder }).action, 'approve', command)
      }
    }
  })
}

test('a refused command class still wins over host-configuration consent in every mode', async () => {
  for (const permissionMode of ['ask', 'autonomy', 'full_access']) {
    for (const command of ['reg delete HKCU\\Software\\Example /f', 'reg unload HKCU\\Example', 'Remove-Item HKCU:\\Software\\Example', 'shutdown /s', 'format C:']) {
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command }, projectFolder, permissionMode })
      assert.equal(approvalPolicy.hardRefusal, true, command)
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', approvalPolicy, projectFolder, permissionMode }).action, 'deny', command)
    }
  }
})

test('report data, non-mutating subcommands and process-local environment do not acquire consent classes', async () => {
  for (const [command, shell] of [
    ['Write-Output "npm publish; sc create; reg add"', 'powershell'],
    ['git status', 'bash'], ['git clean -ndx', 'bash'], ['git reset -- src/file.js', 'bash'],
    ['schtasks /query', 'cmd'], ['sc.exe query Example', 'cmd'], ['reg query HKCU\\Software\\Example', 'cmd'],
    ['$env:EXAMPLE="x"; Write-Output $env:EXAMPLE', 'powershell'],
    ['[Environment]::SetEnvironmentVariable("EXAMPLE", "x", "Process")', 'powershell'],
    ['[Environment]::SetEnvironmentVariable("EXAMPLE", "x,y")', 'powershell'],
    ['gh pr view 1', 'bash'], ['docker pull example', 'bash'], ['npm run publish', 'bash'],
    ['rm -f *.txt', 'bash'],
  ]) {
    const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command, shell }, projectFolder, permissionMode: 'autonomy' })
    for (const reason of Object.keys(classes)) assert.ok(!policy.policyReasons.includes(reason), command)
  }
})
