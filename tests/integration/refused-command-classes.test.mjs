import test from 'node:test'
import assert from 'node:assert/strict'
import { attachSubmittedTerminalCommand, buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'
import { validateCommandPolicy } from '../../src/main/tools/command-tools-policy.mjs'
import { createTrustedCommandSafetyOverride, runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { detectRefusedHostOperation } from '../../src/main/tools/command-tools-refused-operations.mjs'
import { buildRunCommandPolicySummary, evaluateRunCommandPolicyDecision } from '../../src/main/tools/command-tools-core.mjs'

const projectFolder = process.cwd()
const operations = {
  disk_formatting: ['format D: /q', 'format.com D:', 'diskpart /s commands.txt', 'Format-Volume -DriveLetter D',
    'Clear-Disk -Number 1 -RemoveData', 'Initialize-Disk -Number 1', 'Remove-Partition -DiskNumber 1',
    'mkfs.ext4 /dev/sdb1', 'diskutil eraseDisk APFS Example disk2', 'diskutil apfs deleteContainer disk2',
    'wipefs -a /dev/sdb', 'fdisk /dev/sda', 'parted /dev/sda rm 1', 'dd if=/dev/zero of=/dev/sda bs=1M',
    'dd if=image.bin of=/dev/rdisk2', 'dd if=image.bin of=/dev/disk/by-id/example', 'cmd /c ""format.com" D: /q"'],
  host_shutdown: ['shutdown /s /t 0', 'shutdown now', 'reboot', 'poweroff', 'halt',
    'systemctl poweroff', 'systemctl --host example reboot', 'loginctl suspend',
    'Stop-Computer -Force', 'Restart-Computer -Force', 'wmic os where primary=true call shutdown',
    'wmic os call Win32Shutdown 1', 'rundll32.exe powrprof.dll,SetSuspendState 0,1,0',
    'wmic path Win32_OperatingSystem call Win32Shutdown 1', 'rundll32 powrprof.dll, SetSuspendState 0,1,0',
    'cmd /s /c ""shutdown.exe" /r /t 0"', 'cmd /c """shutdown" /s /t 0"""', 'powershell -Command "Stop-Computer -Force"'],
  registry_delete: ['reg delete HKCU\\Software\\Example /f', 'reg unload HKU\\Example',
    'Remove-Item -Path HKCU:\\Software\\Example -Recurse',
    'Remove-ItemProperty -LiteralPath HKLM:\\Software\\Example -Name setting',
    'Remove-Item -Path Registry::HKEY_CURRENT_USER\\Software\\Example -Recurse',
    'rp -Path:HKCU:\\Software\\Example -Name setting',
    'cmd /c ""reg" delete HKCU\\Software\\Example /f"',
    'cmd /c "r^eg d^elete HKCU\\Software\\Example /f"',
    "$p = 'HKCU:\\Software\\Example'; Remove-Item -LiteralPath $p -Recurse",
    "$p = 'HKCU:\\Software\\Example'; Write-Output $p | Remove-Item",
    "Remove-Item -LiteralPath @('HKCU:\\Software\\Example', 'src/file') -Recurse"],
}

test('literal raw-device destination bindings stay refused', () => {
  for (const command of ['x=/dev/sda; dd if=image.bin of="$x"', 'x=/dev/sda; cat image.bin > "$x"', 'x=/dev/sda; cat image.bin>$x']) {
    assert.ok(detectRefusedHostOperation(command, { shell: 'bash', platform: 'linux' }).reasons.includes('disk_formatting'), command)
  }
})

test('literal protected deletion bindings cannot be approved in Full access', () => {
  for (const [shell, command] of [['powershell', "$p = 'C:\\'; Remove-Item $p -Recurse"],
    ['powershell', "$p = 'C:\\'; Write-Output $p | Remove-Item -Recurse"],
    ['bash', 'x=/; rm -rf "$x"'], ['bash', 'x=/; echo "$x" | xargs rm -rf']]) {
    const policy = buildRunCommandPolicySummary(projectFolder, { command, shell })
    assert.equal(evaluateRunCommandPolicyDecision(policy, { permissionMode: 'full_access' }).hardRefusal, true, command)
  }
})

for (const permissionMode of ['ask', 'autonomy', 'full_access']) for (const [reason, commands] of Object.entries(operations)) {
  test(`${reason} stays refused in ${permissionMode}, including terminal submissions`, async () => {
    for (const command of commands) {
      const toolInput = { command, shell: 'auto' }
      const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode,
        commandSafetySettings: { allowPrivilegedHostOps: true, allowHostFullAccessForThisCommand: true } })
      assert.equal(approvalPolicy.hardRefusal, true, command)
      assert.ok(approvalPolicy.policyReasons.includes(reason), command)
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'run_command', toolInput, projectFolder, permissionMode, approvalPolicy }).action, 'deny', command)
      const terminalPolicy = attachSubmittedTerminalCommand({ type: 'terminal_session_policy_v1', action: 'write', actor: 'model',
        policyDecision: 'allow', resolvedCwd: projectFolder }, { toolInput: { data: '\r' }, pendingInput: command, projectFolder, permissionMode })
      assert.equal(resolveToolApprovalPromptDecision({ toolName: 'terminal_session_write', permissionMode, approvalPolicy: terminalPolicy }).action, 'deny', command)
    }
  })
}

test('executor validation uses the same non-overridable refused classes', () => {
  for (const commands of Object.values(operations)) for (const command of commands) {
    assert.throws(() => validateCommandPolicy(command, { hostFullAccessApproved: true, allowPrivilegedHostOps: true }),
      /Refusing (disk formatting|host shutdown\/reboot|Windows registry delete) commands/, command)
  }
})

test('display formatting, reads, ordinary dd output and quoted reports are not prohibited operations', () => {
  for (const command of ['Get-Process | Format-Table', 'Get-Process | Format-List', 'npm run format',
    'git log --format=%H', 'Write-Output "shutdown now"', 'Write-Output "reg delete HKCU\\Example"',
    'Write-Output "Format-Volume"', 'rg "shutdown|reboot|diskpart" README.md',
    'Get-Content shutdown.md', 'dd if=input.bin of=output.bin', 'dd if=/dev/sda of=disk-image.bin',
    'reg query HKCU\\Software\\Example', 'Get-ItemProperty HKCU:\\Software\\Example',
    'systemctl status example', 'diskutil list', 'fdisk -l /dev/sda',
  ]) assert.doesNotThrow(() => validateCommandPolicy(command), command)
  assert.doesNotThrow(() => validateCommandPolicy("printf '%s' 'shutdown now'", { shell: 'bash' }))
})

test('runCommand rejects prohibited operations before invoking an executor even with host approval', async () => {
  let executions = 0
  for (const command of ['cmd /c ""shutdown" /s /t 0"', 'reg unload HKU\\Example', 'diskutil eraseDisk APFS Example disk2']) {
    await assert.rejects(runCommand(projectFolder, { command }, { commandSafetyOverride: createTrustedCommandSafetyOverride({ hostFullAccessApproved: true }),
      runWithCandidateImpl: async () => { executions += 1; return 'must not run' } }), /Refusing/)
  }
  assert.equal(executions, 0)
})

test('POSIX interpreter grammar preserves refused classes and quoted data on Linux and macOS', () => {
  for (const platform of ['linux', 'darwin']) for (const shell of ['bash', 'sh']) {
    for (const command of ['sudo shutdown -h now', 'shut\\down now', 're"boot"',
      'bash -c "systemctl poweroff"', 'mkfs.ext4 /dev/sdb1', 'dd if=/dev/zero of=/dev/sda',
      'diskutil eraseDisk APFS Example disk2']) {
      assert.equal(detectRefusedHostOperation(command, { platform, shell }).detected, true, command)
      assert.throws(() => validateCommandPolicy(command, { shell, hostFullAccessApproved: true }), /Refusing/, command)
    }
    for (const command of ["printf '%s' 'shutdown now'", "grep 'mkfs.ext4' README.md", 'dd if=/dev/zero of=sample.bin']) {
      assert.equal(detectRefusedHostOperation(command, { platform, shell }).detected, false, command)
    }
  }
})

test('PowerShell registry deletion through a pipeline remains prohibited without blocking reads', () => {
  for (const command of ['Get-Item HKCU:\\Software\\Example | Remove-Item',
    'Get-ChildItem Registry::HKEY_CURRENT_USER\\Software\\Example | Select-Object -First 1 | Remove-ItemProperty -Name example',
    'Write-Output HKCU:\\Software\\Example | Remove-Item']) {
    assert.ok(detectRefusedHostOperation(command, { shell: 'powershell' }).reasons.includes('registry_delete'), command)
    assert.throws(() => validateCommandPolicy(command, { shell: 'powershell', hostFullAccessApproved: true }), /registry delete/)
  }
  assert.equal(detectRefusedHostOperation('Get-Item HKCU:\\Software\\Example | Write-Output', { shell: 'powershell' }).detected, false)
})

test('nested shell payloads and concatenated program words cannot evade refusal', () => {
  for (const command of ['pwsh -Command "Stop-Computer"', 'powershell -Command "Restart-Computer"',
    'bash -c "reboot"', 'sh -c poweroff', 'bash -lc "shutdown -h now"', '"shut"down -h now',
    'pwsh -Command reg delete HKCU\\Software\\Example /f', 'bash -c true; reboot',
    'bash --rcfile /dev/null -c reboot', 'bash --init-file /dev/null -c reboot',
  ]) assert.equal(detectRefusedHostOperation(command, { shell: 'bash' }).detected, true, command)
  for (const command of ['rg -c "shutdown now" README.md', 'grep -c "reboot required" README.md',
    'echo bash -c "shutdown now"', 'bash -c true reboot', 'bash -c "echo reboot" shutdown',
    'bash -- script.sh -c reboot', 'bash script.sh -c reboot',
  ]) assert.equal(detectRefusedHostOperation(command, { shell: 'bash' }).detected, false, command)
})

test('raw-device write destinations are refused while device reads and quoted data stay readable', () => {
  for (const command of ['cat image.bin > /dev/sda', 'tee /dev/sda < image.bin', 'cp image.bin /dev/sda',
    'cat image.bin>/dev/nvme0n1', 'bash -c "tee /dev/rdisk2 < image.bin"',
    'cat image.bin >|/dev/sda', "bash -c 'cat image.bin' > /dev/sda", "bash -c 'cat image.bin'>/dev/sda",
  ]) assert.ok(detectRefusedHostOperation(command, { shell: 'bash' }).reasons.includes('disk_formatting'), command)
  for (const command of ['cp /dev/sda image.bin', 'tee report.txt < /dev/sda', 'cat /dev/sda > image.bin',
    'echo "cat image.bin > /dev/sda"', 'dd if=/dev/sda of=image.bin',
  ]) assert.equal(detectRefusedHostOperation(command, { shell: 'bash' }).detected, false, command)
})

test('native shell argv retains code and data boundaries for approval', async () => {
  for (const command of [['bash', '-lc', 'systemctl poweroff'], ['bash', '-c', 'diskutil eraseDisk APFS Example disk2'],
    ['bash', '-c', 'reg delete HKCU\\Software\\Example /f'], ['bash', '-c', 'cat image.bin > /dev/sda'],
    ['pwsh', '-Command', 'Stop-Computer'],
  ]) {
    const toolInput = { action: { type: 'exec', command } }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'local_shell', toolInput, projectFolder, permissionMode: 'full_access' })
    assert.equal(approvalPolicy.hardRefusal, true, command.join(' '))
    assert.equal(resolveToolApprovalPromptDecision({ toolName: 'local_shell', toolInput, permissionMode: 'full_access', approvalPolicy }).action, 'deny')
  }
})
