import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { after, before, describe, test } from 'node:test'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { refreshBackgroundCommands, stopBackgroundCommand, takeBackgroundJobNotices } from '../../src/main/tools/command-tools-background.mjs'
import { disposeForegroundJobSupervisor } from '../../src/main/tools/windows-foreground-job-supervisor.mjs'

// Two windowed (GUI subsystem) programs: one only prints, the other opens a window off screen.
const BUILD = String.raw`
param($dir)
$silent = 'using System;using System.Threading;class P{static int Main(string[] a){Console.WriteLine("begin");Console.Out.Flush();Thread.Sleep(int.Parse(a[0]));Console.WriteLine("result line");return int.Parse(a[1]);}}'
Add-Type -TypeDefinition $silent -OutputAssembly "$dir\silent.exe" -OutputType WindowsApplication
$shown = 'using System;using System.Windows.Forms;class W{[STAThread]static void Main(){var f=new Form();f.ShowInTaskbar=false;f.StartPosition=FormStartPosition.Manual;f.Location=new System.Drawing.Point(-9000,-9000);Application.Run(f);}}'
Add-Type -TypeDefinition $shown -ReferencedAssemblies System.Windows.Forms,System.Drawing -OutputAssembly "$dir\shown.exe" -OutputType WindowsApplication
`

describe('windowed programs started from PowerShell', { skip: process.platform !== 'win32', concurrency: true, timeout: 60_000 }, () => {
  let root = ''
  const run = (command, options = {}) => runCommand(root, { command, shell: 'powershell', timeout_ms: 20_000, ...options }, { commandSafety: {}, threadId: 'windowed' })

  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-windowed-'))
    fs.writeFileSync(path.join(root, 'build.ps1'), BUILD)
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'build.ps1'), root], { windowsHide: true })
  })

  after(async () => {
    takeBackgroundJobNotices('windowed')
    await disposeForegroundJobSupervisor()
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 150 })
  })

  test('the command waits for the program, keeps its last output and reports its failure', async () => {
    const output = await run('.\\silent.exe 2500 7')
    assert.match(output, /^Command exited with code 7/)
    assert.match(output, /result line/)
    assert.doesNotMatch(output, /still running/)
  })

  test('a program that succeeds adds nothing to the result', async () => {
    const output = await run('.\\silent.exe 2500 0')
    assert.match(output, /result line/)
    assert.doesNotMatch(output, /exited with code|Note:/)
  })

  test('a failure before the shell finished is named beside the result', async () => {
    const output = await run('.\\silent.exe 0 7; Start-Sleep -Milliseconds 1200')
    assert.match(output, /Note: silent exited with code 7\./)
  })

  test('Start-Process still returns at once and lists what it left running', async () => {
    // The program outlives the command's time limit, so a job still running means nothing waited for it.
    const output = await run("Start-Process .\\silent.exe '60000 7'")
    const jobId = /\[job (bg-\d+-\d+)\]/.exec(output)?.[1]
    assert.ok(jobId, output)
    await stopBackgroundCommand(jobId, { projectRoot: root })
  })

  test('a background command reports the failure when it finishes', async () => {
    const threadId = 'windowed-background'
    await runCommand(root, { command: '.\\silent.exe 3500 7', shell: 'powershell', wake_on_exit: true }, { commandSafety: {}, threadId })
    let notices = []
    for (const deadline = Date.now() + 20_000; !notices.length && Date.now() < deadline;) {
      await delay(100)
      await refreshBackgroundCommands()
      notices = takeBackgroundJobNotices(threadId)
    }
    assert.equal(notices[0]?.exitCode, 7)
    assert.match(notices[0].outputTail, /result line/)
  })

  test('a program that opens a window is left to the user', async () => {
    const output = await run('.\\shown.exe')
    const jobId = /\[job (bg-\d+-\d+)\]/.exec(output)?.[1]
    assert.ok(jobId, output)
    await stopBackgroundCommand(jobId, { projectRoot: root })
  })

  test('the time limit still ends a program that never finishes', async () => {
    await assert.rejects(run('.\\silent.exe 60000 0', { timeout_ms: 3_000 }), /timed out after 3000 ms/)
  })
})
