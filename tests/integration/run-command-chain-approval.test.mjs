import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-chain-approval-'))
const projectFolder = path.join(root, 'project')
const generatedImage = path.join(root, 'profile', 'openai-account', 'codex-home', 'generated_images', 'thread', 'exec-1.png')
fs.mkdirSync(projectFolder)
fs.mkdirSync(path.dirname(generatedImage), { recursive: true })
fs.writeFileSync(generatedImage, 'png')
after(() => fs.rmSync(root, { recursive: true, force: true }))

const decide = async (command, permissionMode, extra = {}) => {
  const toolInput = { command, cwd: '.', shell: 'auto', ...extra }
  const policy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder, permissionMode, commandSafetySettings: {} })
  return { policy, decision: resolveToolApprovalPromptDecision({ toolName: 'run_command', projectFolder, approvalPolicy: policy, permissionMode, toolInput }) }
}

const actions = async (command) => {
  const out = {}
  for (const mode of ['ask', 'autonomy', 'full_access']) out[mode] = (await decide(command, mode)).decision.action
  return out
}

// An outside delete or move asks every time and offers Allow once only.
const assertAsksOnce = async (command, modes, extra = {}, label = command) => {
  for (const mode of modes) {
    const { decision } = await decide(command, mode, extra)
    assert.equal(decision.action, 'prompt', `${mode} ${label}`)
    assert.equal(decision.confirmEachTime, true, `${mode} ${label}`)
  }
}

// The test folders live in the system temp folder, where Full access deletes without asking.
const assertAsksOnceOutsideFullAccess = async (command, extra = {}, label = command) => {
  await assertAsksOnce(command, ['ask', 'autonomy'], extra, label)
  assert.equal((await decide(command, 'full_access', extra)).decision.action, 'approve', `full_access ${label}`)
}

test('copying an image from outside the project asks in Ask and Autonomy and runs in Full access', async () => {
  for (const command of [
    `New-Item -ItemType Directory -Force -Path assets; Copy-Item -LiteralPath '${generatedImage}' -Destination 'assets\\hero.png' -Force`,
    `New-Item -ItemType Directory -Path assets -Force | Out-Null; Copy-Item -LiteralPath '${generatedImage}' -Destination 'assets\\logo.png'`,
  ]) {
    const { policy } = await decide(command, 'ask')
    assert.equal(policy.commandClass, 'project_mutation', command)
    assert.deepEqual(await actions(command), { ask: 'prompt', autonomy: 'prompt', full_access: 'approve' }, command)
  }
})

test('an unrecognised command naming an outside path asks instead of being refused', async () => {
  for (const command of [
    `$source = '${generatedImage}'; $targetDir = Join-Path (Get-Location) 'assets'; New-Item -ItemType Directory -Force -Path $targetDir | Out-Null; Copy-Item -LiteralPath $source -Destination (Join-Path $targetDir 'logo.png') -Force`,
    `Get-ChildItem '${path.dirname(generatedImage)}' | ForEach-Object { $_.Name }`,
  ]) {
    assert.deepEqual(await actions(command), { ask: 'prompt', autonomy: 'prompt', full_access: 'approve' }, command)
  }
})

test('deleting outside the project asks once in every mode, and Full access skips only the temp folder', async () => {
  const elsewhere = path.join(root, 'elsewhere')
  for (const command of [`Remove-Item -Recurse -Force '${elsewhere}'`, `del '${path.join(elsewhere, 'notes.txt')}'`, 'rm -rf ../elsewhere']) {
    assert.ok((await decide(command, 'ask')).policy.deleteIntent, command)
    await assertAsksOnceOutsideFullAccess(command)
  }
  for (const command of ['Remove-Item -Recurse -Force /canary', 'rm -rf /canary']) {
    await assertAsksOnce(command, ['ask', 'autonomy', 'full_access'])
  }
})

test('quoted, module-qualified, background, chained and outside-folder deletes ask once too', async () => {
  const elsewhere = path.join(root, 'elsewhere')
  const notes = path.join(elsewhere, 'notes.txt')
  fs.mkdirSync(elsewhere, { recursive: true })
  for (const [command, extra] of [
    [`& 'Remove-Item' '${notes}' -Force`, {}],
    [`Microsoft.PowerShell.Management\\Remove-Item '${notes}' -Force`, {}],
    [`Remove-Item '${notes}'`, { background: true }],
    [`npm install --offline; Remove-Item '${notes}'`, {}],
    ['Remove-Item notes.txt', { cwd: elsewhere }],
  ]) {
    await assertAsksOnceOutsideFullAccess(command, extra)
  }
})

test('a drive-root path is a path unless a native Windows program takes it as a switch', async () => {
  assert.deepEqual(await actions('Get-Content /canary'), { ask: 'prompt', autonomy: 'prompt', full_access: 'approve' })
  for (const command of ['Remove-Item /canary -Force', 'del /canary']) await assertAsksOnce(command, ['ask', 'autonomy', 'full_access'])
  for (const command of ['tasklist /V /FO CSV', 'timeout /t 3', 'cmd /c dir /s /b', 'cmd /c rd /s /q build']) {
    assert.equal((await decide(command, 'autonomy')).decision.action, 'approve', command)
  }
  assert.equal((await decide('rd /s /q build', 'autonomy', { shell: 'cmd' })).decision.action, 'approve')
  assert.equal((await decide('del /q /s build\\*', 'autonomy', { shell: 'cmd' })).decision.action, 'approve')
})

test('a native program keeps its switches to its own statement, line or group', async () => {
  for (const command of [
    'tasklist /V\nRemove-Item /canary -Force',
    'tasklist /V\r\nRemove-Item /canary -Force',
    'tasklist /V; Remove-Item /canary -Force',
    'taskkill /PID 1 (Remove-Item /canary)',
    'tasklist /V | ForEach-Object { Remove-Item /canary }',
  ]) {
    await assertAsksOnce(command, ['ask', 'autonomy', 'full_access'], {}, JSON.stringify(command))
  }
  assert.equal((await decide('tasklist /V\ntasklist /FO CSV', 'autonomy')).decision.action, 'approve')
})

test('a nested interpreter uses its own path and switch rules, including inside cmd', async () => {
  for (const shell of ['auto', 'powershell', 'cmd']) {
    for (const command of [
      'cmd /c powershell -Command "del /canary -Force"',
      'cmd /c pwsh -Command "rd /canary -Force"',
      'powershell.exe -Command "del /canary -Force"',
    ]) {
      await assertAsksOnce(command, ['ask', 'autonomy', 'full_access'], { shell }, `${shell} ${command}`)
    }
    for (const command of ['cmd /c "rd /s /q build"', 'cmd /c powershell -Command "tasklist /V"']) {
      assert.equal((await decide(command, 'autonomy', { shell })).decision.action, 'approve', `${shell} ${command}`)
    }
  }
})

test('multiline quoted data stays data but a command after its closing quote is inspected', async () => {
  for (const quote of ['"', "'"]) {
    for (const newline of ['\n', '\r\n']) {
      const command = `Write-Output ${quote}Instructions:${newline}Remove-Item /canary -Force${newline}Do not run this.${quote}`
      const { policy, decision } = await decide(command, 'ask')
      assert.equal(policy.deleteIntent, false, JSON.stringify(command))
      assert.notEqual(decision.action, 'deny', JSON.stringify(command))
      assert.equal((await decide(command, 'autonomy')).decision.action, 'approve', JSON.stringify(command))
      const actualDelete = `${command}; Remove-Item /canary -Force`
      await assertAsksOnce(actualDelete, ['ask', 'autonomy'], {}, JSON.stringify(actualDelete))
    }
  }
  // A trailing Windows path backslash does not escape PowerShell's closing quote.
  await assertAsksOnce('Write-Output "C:\\gen\\"; Remove-Item /canary -Force', ['ask', 'autonomy'])
})

test('cmd apostrophes and backticks cannot hide a later outside delete', async () => {
  const notes = path.join(root, 'elsewhere', 'notes.txt')
  for (const prefix of ["echo don't &", 'echo `&']) {
    for (const [command, shell] of [
      [`${prefix} del /q "${notes}"`, 'cmd'],
      [`cmd /c "${prefix} del /q ${notes}"`, 'auto'],
      [`cmd /k "${prefix} del /q ${notes}"`, 'powershell'],
      [`cmd /c "${prefix} del /q ${notes}"`, 'cmd'],
    ]) {
      assert.equal((await decide(command, 'ask', { shell })).policy.deleteIntent, true, `${shell}: ${command}`)
      await assertAsksOnceOutsideFullAccess(command, { shell }, `${shell}: ${command}`)
    }
  }
  // A quoted interpreter run with the call operator is still an interpreter.
  for (const shell of ['auto', 'powershell']) {
    await assertAsksOnceOutsideFullAccess(`& 'cmd.exe' /c "echo don't & del /q ../outside.txt"`, { shell })
  }
})

test('launched, conditional, looped and .NET deletes outside the project ask once', async () => {
  const elsewhere = path.join(root, 'elsewhere')
  const notes = path.join(elsewhere, 'notes.txt')
  for (const [command, shell] of [
    [`start /b cmd /c "del /q ${notes}"`, 'cmd'],
    [`start /b cmd /c "del /q ${notes}"`, 'auto'],
    [`call del /q ${notes}`, 'cmd'],
    [`if exist ${notes} del /q ${notes}`, 'cmd'],
    [`if not exist x (echo x) else del /q ${notes}`, 'cmd'],
    [`for %f in (${notes}) do del /q %f`, 'cmd'],
    [`if true; then rm -f "${notes}"; fi`, 'bash'],
    [`[IO.File]::Delete("${notes}")`, 'auto'],
    [`[System.IO.Directory]::Delete('${elsewhere}', $true)`, 'powershell'],
    [`Remove-Item -LiteralPath:'${notes}'`, 'auto'],
  ]) {
    await assertAsksOnceOutsideFullAccess(command, { shell }, `${shell}: ${command}`)
  }
})

test('under auto a cmd-only built-in is read as cmd, as it runs', { skip: process.platform !== 'win32' }, async () => {
  const notes = path.join(root, 'elsewhere', 'notes.txt')
  for (const command of [`vol & del /q ${notes}`, `ver & echo don't & del /q ${notes}`]) {
    await assertAsksOnceOutsideFullAccess(command)
  }
})

test('each shell keeps its quoted and escaped separators as ordinary data', async () => {
  for (const [command, shell] of [
    ['echo "don\'t & del /q /canary"', 'cmd'],
    ['echo done ^& del /q /canary', 'cmd'],
    ['Write-Output "don\'t & del /canary"', 'powershell'],
    ["Write-Output 'done; Remove-Item /canary'", 'powershell'],
    ['Write-Output done `& del /canary', 'powershell'],
    ['echo done \\& rm /canary', 'bash'],
    ['echo "done \\"; rm /canary"', 'bash'],
  ]) {
    const { policy, decision } = await decide(command, 'autonomy', { shell })
    assert.equal(policy.deleteIntent, false, `${shell}: ${command}`)
    assert.notEqual(decision.action, 'deny', command)
  }
})

test('a path that ends in rm or del is an argument, not a delete', async () => {
  const elsewhere = path.join(root, 'elsewhere')
  fs.mkdirSync(elsewhere, { recursive: true })
  for (const name of ['rm', 'del']) fs.writeFileSync(path.join(elsewhere, name), 'input')
  for (const command of [
    `Get-Content '${path.join(elsewhere, 'rm')}'`,
    `Copy-Item '${path.join(elsewhere, 'rm')}' notes.txt`,
    `Get-Content ${path.join(elsewhere, 'del')}`,
    `Write-Output 'rm' '${path.join(elsewhere, 'notes.txt')}'`,
  ]) {
    const { policy } = await decide(command, 'ask')
    assert.equal(policy.deleteIntent, false, command)
    assert.deepEqual(await actions(command), { ask: 'prompt', autonomy: 'prompt', full_access: 'approve' }, command)
  }
  const notes = path.join(elsewhere, 'notes.txt')
  for (const command of [`cmd /c "del /q ${notes}"`, `cmd /c del /q ${notes}`, `Get-ChildItem '${elsewhere}' | xargs rm`, `pwsh -Command "Remove-Item '${notes}'"`]) {
    await assertAsksOnce(command, ['ask', 'autonomy'])
  }
})

test('protected places are refused in every mode, Full access included', async () => {
  const home = os.homedir()
  const commands = [
    'rm -rf ~',
    'rm -rf /',
    `Remove-Item -Recurse -Force '${home}'`,
    `Remove-Item -Recurse -Force '${path.dirname(home)}'`,
    `cd '${home}'; Remove-Item -Recurse -Force *`,
  ]
  if (process.platform === 'win32') commands.push('Remove-Item -Recurse -Force C:\\', 'Remove-Item -Recurse $env:USERPROFILE', 'cmd /c "rd /s /q %USERPROFILE%"')
  else commands.push('rm -rf "$HOME"', 'rm -rf /usr')
  for (const command of commands) {
    for (const mode of ['ask', 'autonomy', 'full_access']) {
      const { policy, decision } = await decide(command, mode)
      assert.equal(decision.action, 'deny', `${mode} ${command}`)
      assert.equal(policy.hardRefusal, true, `${mode} ${command}`)
      assert.ok(policy.policyReasons.includes('protected_place_delete'), `${mode} ${command}`)
    }
  }
})

test('a delete in the system temp folder asks in Ask and Autonomy and runs in Full access', async () => {
  const variable = process.platform === 'win32' ? '$env:TEMP' : '$TMPDIR'
  const tempTarget = path.join(os.tmpdir(), 'addom-chain-approval-scratch')
  for (const command of [`Remove-Item -Recurse -Force '${tempTarget}'`, `rm -rf "${variable}/addom-chain-approval-scratch"`]) {
    if (command.includes('$TMPDIR') && !process.env.TMPDIR) continue
    await assertAsksOnceOutsideFullAccess(command)
  }
})

test('code that cannot be read before it runs asks in Autonomy and runs in Full access', async () => {
  for (const command of [
    'powershell -EncodedCommand ZQBjAGgAbwA=',
    'iex $payload',
    "[scriptblock]::Create($text).Invoke()",
    'echo ZWNobyBoaQ== | base64 -d | sh',
  ]) {
    const { policy, decision } = await decide(command, 'autonomy')
    assert.equal(decision.action, 'prompt', command)
    assert.ok(policy.unclearCode.length > 0, command)
    assert.equal((await decide(command, 'full_access')).decision.action, 'approve', command)
  }
})

test('a delete whose target is known only when it runs asks once in every mode', async () => {
  for (const command of ['node -e "require(\'fs\').rmSync(process.env.HOME, { recursive: true })"', 'cd /tmp; cd -; rm -rf x']) {
    await assertAsksOnce(command, ['ask', 'autonomy', 'full_access'])
  }
})

test('a safe first command does not carry an unsafe later one past Ask', async () => {
  for (const command of [
    'dir; Remove-Item -Recurse -Force src',
    'mkdir a; Start-Process notepad',
    'git status; Start-Process x',
    'npm test; Start-Process x',
    'dir | ForEach-Object { Remove-Item $_ }',
    'Get-Content $(Remove-Item x)',
  ]) {
    assert.equal((await decide(command, 'ask')).decision.action, 'prompt', command)
  }
})

test('chains made only of safe project commands run without a prompt', async () => {
  for (const command of [
    'git status; git diff',
    'npm test && npm run lint',
    'mkdir a && copy x a',
    'Get-ChildItem | Select-Object Name',
    'New-Item -ItemType File -Path notes.txt',
  ]) {
    assert.equal((await decide(command, 'ask')).decision.action, 'approve', command)
  }
})
