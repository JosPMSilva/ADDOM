import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const operations = [
  ['sc create Example binPath= calc.exe', 'service_control'],
  ['sc.exe config Example binPath= calc.exe', 'service_control'],
  ['reg add HKCU\\Software\\Example /f', 'registry_mutation'],
  ['reg.exe import example.reg', 'registry_mutation'],
  ['netsh advfirewall set allprofiles state off', 'network_stack_change'],
  ['route.exe print', 'network_stack_change'],
  ['bcdedit /set test value', 'host_configuration_change'],
  ['runas /user:example calc.exe', 'elevation_invocation'],
]

for (const shell of ['auto', 'cmd', 'powershell']) {
  test(`quoted cmd executable words retain privileged policies (${shell})`, () => {
    for (const [payload, reason] of operations) {
      const space = payload.indexOf(' ')
      for (const prefix of ['cmd /c', 'cmd /k', 'cmd /s /c', 'cmd /d /c', 'cmd.exe /c']) {
        for (const quoted of [`"${payload}"`, `""${payload.slice(0, space)}"${payload.slice(space)}"`]) {
          const command = `${prefix} ${quoted}`
          const summary = buildRunCommandPolicySummary(process.cwd(), { command, shell })
          assert.ok(summary.privilegedHostOperation.reasons.includes(reason), command)
          const decision = evaluateRunCommandPolicyDecision(summary)
          const consent = ['service_control', 'registry_mutation'].includes(reason)
          assert.equal(decision.decision, consent ? 'require_elevation' : 'deny', command)
          assert.ok(decision.reasons.includes(consent ? 'host_configuration_mutation' : 'privileged_host_operation_hard_denied'), command)
        }
      }
    }
  })
}

test('privileged operations in other shell command positions use parsed program and argument words', () => {
  for (const [command, shell, reason] of [
    ['& "sc.exe" "stop" Example', 'powershell', 'service_control'],
    ['& "reg.exe" "save" HKCU\\Software\\Example backup.reg', 'powershell', 'registry_mutation'],
    ['pwsh -Command \'& "netsh.exe" interface show interface\'', 'powershell', 'network_stack_change'],
    ['cmd /c""sc" start Example"', 'powershell', 'service_control'],
    ['cmd /c ""sc.exe" "config" Example binPath= calc.exe"', 'powershell', 'service_control'],
    ['cmd /c ""reg.exe" "import" example.reg"', 'powershell', 'registry_mutation'],
    ['cmd /c "echo ready & sc create Example binPath= calc.exe"', 'powershell', 'service_control'],
    ['cmd /c call sc stop Example', 'powershell', 'service_control'],
    ['cmd /c if exist marker sc stop Example', 'powershell', 'service_control'],
    ['env EXAMPLE=1 sudo -u root true', 'bash', 'elevation_invocation'],
    ['bash -c \'"systemctl" "restart" example\'', 'bash', 'service_control'],
    ['service "example" "stop"', 'sh', 'service_control'],
    ['"iptables" -L', 'bash', 'network_stack_change'],
    ['"diskutil" list', 'bash', 'host_configuration_change'],
  ]) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command, shell })
    assert.ok(policy.privilegedHostOperation.reasons.includes(reason), command)
  }
})

test('quoted report data and non-mutating subcommands do not become privileged invocations', () => {
  for (const [command, shell] of [
    ['Write-Output \'cmd /c ""sc" create Example binPath= calc.exe"\'', 'powershell'],
    ['git grep "sudo reg add netsh sc create systemctl stop"', 'powershell'],
    ['echo "netsh advfirewall set allprofiles state off"', 'cmd'],
    ['printf \'%s\\n\' \'sudo systemctl restart example\'', 'bash'],
    ['node --test tests/route.test.js', 'bash'],
    ['sc query create', 'cmd'],
    ['reg query HKCU\\Software\\Example /v add', 'cmd'],
    ['systemctl status start', 'bash'],
    ['service start status', 'sh'],
    ['cmd /c ""s^c" create Example binPath= calc.exe"', 'powershell'],
    ['Start-Process notepad -ArgumentList "RunAs"', 'powershell'],
  ]) assert.equal(buildRunCommandPolicySummary(process.cwd(), { command, shell }).privilegedHostOperation.detected, false, command)
})

test('cmd word escapes retain the same privileged guard', () => {
  for (const [command, shell, reason] of [
    ['cmd /c s^c cr^eate Example binPath= calc.exe', 'powershell', 'service_control'],
    ['n^etsh interface show interface', 'cmd', 'network_stack_change'],
    ['cmd /c call r^eg a^dd HKCU\\Software\\Example /f', 'powershell', 'registry_mutation'],
  ]) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command, shell })
    assert.ok(policy.privilegedHostOperation.reasons.includes(reason), command)
    assert.equal(evaluateRunCommandPolicyDecision(policy).decision, reason === 'network_stack_change' ? 'deny' : 'require_elevation', command)
  }
})

test('explicit PowerShell process elevation retains the existing elevation guard', () => {
  for (const command of ['Start-Process notepad -Verb RunAs', 'Start-Process notepad -Verb:RunAs', 'saps notepad -Verb "RunAs"']) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command, shell: 'powershell' })
    assert.ok(policy.privilegedHostOperation.reasons.includes('elevation_invocation'), command)
    assert.equal(evaluateRunCommandPolicyDecision(policy).decision, 'deny', command)
  }
})

test('approval prompts for privileged writes and still denies network-stack changes in Ask and Autonomy', async () => {
  for (const permissionMode of ['ask', 'autonomy']) {
    for (const command of ['cmd /c ""sc" create Example binPath= calc.exe"', 'cmd /c ""reg" add HKCU\\Software\\Example /f"', 'cmd /c "netsh advfirewall set allprofiles state off"']) {
      const toolInput = { command, shell: 'auto' }
      const projectFolder = process.cwd()
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode })
      const refused = command.includes('netsh')
      assert.equal(approvalPolicy.policyDecision, refused ? 'deny' : 'require_elevation', `${permissionMode}: ${command}`)
      const decision = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode, approvalPolicy })
      assert.equal(decision.action, refused ? 'deny' : 'prompt', command)
    }
  }
})

test('native local_shell uses the same privileged executable classification', async () => {
  const toolInput = { action: { type: 'exec', command: ['cmd', '/c', '""sc" create Example binPath= calc.exe"'] } }
  const policy = await buildApprovalPolicyForTool({ toolName: 'local_shell', toolInput, projectFolder: process.cwd(), permissionMode: 'autonomy' })
  assert.equal(policy.policyDecision, 'require_elevation')
  assert.ok(policy.privilegedHostOperation.reasons.includes('service_control'))
})

test('ambiguous or overly nested payloads cannot run automatically in Autonomy', async () => {
  for (const command of ['cmd /c "sc.exe "config" Example binPath= calc.exe"', 'cmd /c cmd /c cmd /c sc create Example binPath= calc.exe']) {
    const toolInput = { command, shell: 'powershell' }
    const projectFolder = process.cwd()
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy' })
    const decision = resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode: 'autonomy', approvalPolicy })
    assert.ok(['deny', 'prompt'].includes(decision.action), command)
  }
})

test('explicit privileged override and Full access retain their existing policy', async () => {
  const command = 'cmd /c ""netsh" interface show interface"'
  const summary = buildRunCommandPolicySummary(process.cwd(), { command })
  assert.equal(evaluateRunCommandPolicyDecision(summary, { allowPrivilegedHostOps: true }).decision, 'deny')
  assert.equal(evaluateRunCommandPolicyDecision(summary, { allowPrivilegedHostOps: true, hostFullAccessApproved: true }).decision, 'allow_with_warning')
  const full = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput: { command }, projectFolder: process.cwd(), permissionMode: 'full_access' })
  assert.equal(full.policyDecision, 'allow_with_warning')
})
