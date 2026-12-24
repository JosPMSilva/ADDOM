import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runCommand } from '../../src/main/tools/command-tools.mjs'
import { listBackgroundCommands, stopBackgroundCommand, takeBackgroundJobNotices } from '../../src/main/tools/command-tools-background.mjs'
import { readBackgroundProcessIdentities } from '../../src/main/tools/background-command-process-identity.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { windowsBackgroundJobLaunch } from '../../src/main/tools/windows-background-job.mjs'

const storePwshAlias = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'pwsh.exe') : ''
const storeAliasExists = storePwshAlias && (() => { try { fs.lstatSync(storePwshAlias); return true } catch { return false } })()

test('WindowsApps PowerShell alias starts inside the owned job and preserves its exit status', { skip: !storeAliasExists, timeout: 20_000 }, async () => {
  const probe = 'using System;using System.Runtime.InteropServices;public class AliasJobProbe { [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool member);public static bool Check(){bool member;if(!IsProcessInJob(System.Diagnostics.Process.GetCurrentProcess().Handle,IntPtr.Zero,out member))throw new System.ComponentModel.Win32Exception();return member;}}'
  const command = `Add-Type -TypeDefinition '${probe}'; Write-Output STORE_ALIAS_READY; Write-Output ([AliasJobProbe]::Check()); exit 7`
  const launch = windowsBackgroundJobLaunch(storePwshAlias, ['-NoProfile', '-NonInteractive', '-Command', command], { cwd: process.cwd() })
  const child = spawn(launch.bin, launch.args, { env: { ...process.env, ...launch.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.on('data', bytes => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 7, err)
  assert.deepEqual(out.trim().split(/\r?\n/), ['STORE_ALIAS_READY', 'True'])
})

test('Constrained Language Mode refuses the holder clearly without running the target', { skip: process.platform !== 'win32', timeout: 10_000 }, async () => {
  const launch = windowsBackgroundJobLaunch(process.execPath, ['-e', 'console.log("TARGET_RAN")'], { cwd: process.cwd() })
  const script = Buffer.from(launch.args.at(-1), 'base64').toString('utf16le')
  launch.args[launch.args.length - 1] = Buffer.from(`$ExecutionContext.SessionState.LanguageMode='ConstrainedLanguage'; ${script}`, 'utf16le').toString('base64')
  const child = spawn(launch.bin, launch.args, { env: { ...process.env, ...launch.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.on('data', bytes => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 1)
  assert.doesNotMatch(out, /TARGET_RAN/)
  assert.match(err, /Background command cannot start.*ConstrainedLanguage.*command did not run/s)
})

test('normal Windows launches assign the job atomically via PROC_THREAD_ATTRIBUTE_JOB_LIST without CREATE_SUSPENDED', { skip: process.platform !== 'win32', timeout: 10_000 }, async () => {
  const launch = windowsBackgroundJobLaunch(process.execPath, ['-e', 'console.log("ATOMIC_JOB_OK")'], { cwd: process.cwd() })
  const original = Buffer.from(launch.env.ADDOM_BACKGROUND_JOB_SOURCE, 'base64').toString('utf8')
  // Poison the suspended fallback path: if atomic job-list creation works, it must never be reached.
  const script = original.replace('Check(AssignProcessToJobObject(job,process.process));', 'if(job!=IntPtr.Zero) throw new Exception("UNEXPECTED_SUSPENDED_FALLBACK"); Check(AssignProcessToJobObject(job,process.process));')
  assert.notEqual(script, original)
  launch.env.ADDOM_BACKGROUND_JOB_SOURCE = Buffer.from(script, 'utf8').toString('base64')
  const child = spawn(launch.bin, launch.args, { env: { ...process.env, ...launch.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.on('data', bytes => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 0, err)
  assert.equal(out.trim(), 'ATOMIC_JOB_OK')
})

test('fallback assignment failure terminates the suspended process without running any target code', { skip: process.platform !== 'win32', timeout: 10_000 }, async () => {
  const launch = windowsBackgroundJobLaunch(process.execPath, ['-e', 'console.log("TARGET_RAN")'], { cwd: process.cwd() })
  const original = Buffer.from(launch.env.ADDOM_BACKGROUND_JOB_SOURCE, 'base64').toString('utf8')
  const script = original
    .replace('started=CreateProcess(null,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x00080010,IntPtr.Zero,cwd,ref startupEx,out process);', 'started=false;')
    .replace('Check(AssignProcessToJobObject(job,process.process));', 'Console.WriteLine("SUSPENDED_PID="+process.pid+" STARTED="+System.Diagnostics.Process.GetProcessById((int)process.pid).StartTime.ToUniversalTime().ToFileTimeUtc()); Check(AssignProcessToJobObject(IntPtr.Zero,process.process));')
  assert.notEqual(script, original, 'Inject failure at the native assignment boundary, not in a test-only production path')
  launch.env.ADDOM_BACKGROUND_JOB_SOURCE = Buffer.from(script, 'utf8').toString('base64')
  const child = spawn(launch.bin, launch.args, { env: { ...process.env, ...launch.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.resume()
  const [code] = await once(child, 'close')
  assert.equal(code, 1)
  assert.doesNotMatch(out, /TARGET_RAN/)
  const [, pid, started] = out.match(/SUSPENDED_PID=(\d+) STARTED=(\d+)/) || []
  assert.ok(Number(pid) > 0)
  // Windows can give the freed PID to a new process at once; only the same start time is the same process.
  const identities = await readBackgroundProcessIdentities([Number(pid)])
  assert.ok(identities && pid in identities, 'the PID was looked up')
  assert.notEqual(identities[pid], started)
})

test('a missing background shell retains ENOENT so the existing shell fallback works', { skip: process.platform !== 'win32' }, () => {
  assert.throws(() => windowsBackgroundJobLaunch('addom-missing-shell.exe', [], { cwd: process.cwd() }), { code: 'ENOENT' })
})

test('large Unicode commands fit Windows launch limits and keep holder settings out of user processes', { skip: process.platform !== 'win32', timeout: 10_000 }, async () => {
  const value = '界'.repeat(3900)
  const launch = windowsBackgroundJobLaunch(process.execPath, ['-e', 'console.log(process.argv[1].length,process.env.ADDOM_BACKGROUND_JOB_REQUEST||process.env.ADDOM_BACKGROUND_JOB_SOURCE||"clean",process.env.ELECTRON_RUN_AS_NODE||"clean")', value], { cwd: process.cwd() })
  assert.ok(launch.args.join(' ').length < 30_000, 'Wrapper must not multiply the user command into an oversized Windows command line')
  assert.ok(Object.values(launch.env).every(value => value.length < 32_000), 'Windows limits one environment variable to 32,767 characters')
  const child = spawn(launch.bin, launch.args, { env: { ...process.env, ...launch.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.on('data', bytes => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 0, err)
  assert.equal(out.trim(), '3900 clean clean')
})

test('Windows keeps ownership of a server after its intermediate launcher exits and stops the whole job', { skip: process.platform !== 'win32', timeout: 35_000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-server-lifecycle-'))
  const marker = path.join(root, 'ready.json'), cleanup = path.join(root, 'cleanup')
  let jobId, server
  t.after(async () => {
    fs.writeFileSync(cleanup, '')
    if (jobId) await stopBackgroundCommand(jobId).catch(() => {})
    for (let i = 0; i < 100 && server; i++) {
      const identities = await readBackgroundProcessIdentities([server.pid])
      if (!identities?.[server.pid]) break
      await delay(25)
    }
    takeBackgroundJobNotices('server-lifecycle')
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    assert.match(path.basename(root), /^addom-server-lifecycle-/)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  fs.writeFileSync(path.join(root, 'server.cjs'), `const fs=require('node:fs'); const net=require('node:net'); const server=net.createServer().listen(0,'127.0.0.1',()=>{fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:process.pid,port:server.address().port}));console.log('READY')}); setInterval(()=>{if(fs.existsSync(${JSON.stringify(cleanup)}))process.exit(0)},25);`)
  fs.writeFileSync(path.join(root, 'launcher.cjs'), `const {spawn}=require('node:child_process'); const child=spawn(process.execPath,['server.cjs'],{stdio:'inherit',windowsHide:true,detached:true});child.unref();`)
  const result = await runCommand(root, { command: 'node launcher.cjs', shell: 'cmd', background: true }, { threadId: 'server-lifecycle' })
  jobId = String(result).match(/\[job (bg-\d+-\d+)\]/)?.[1]
  assert.ok(jobId, String(result))
  const deadline = Date.now() + 10_000
  while (!fs.existsSync(marker) && Date.now() < deadline) await delay(25)
  server = JSON.parse(fs.readFileSync(marker, 'utf8'))
  const job = listBackgroundCommands({ projectRoot: root }).find(row => row.id === jobId)
  assert.equal(job?.canStop, true, 'Ownership must outlive the short-lived launcher')
  const stopped = await stopBackgroundCommand(jobId, { projectRoot: root })
  assert.equal(stopped.stopped, true)
  assert.equal(stopped.job.status, 'stopped')
  assert.deepEqual(takeBackgroundJobNotices('server-lifecycle'), [], 'A deliberate stop is not a failed job')
  assert.equal((await readBackgroundProcessIdentities([server.pid]))[server.pid], null, 'Server process must be gone')
  const net = await import('node:net')
  const replacement = net.createServer()
  await new Promise((resolve, reject) => { replacement.once('error', reject); replacement.listen(server.port, '127.0.0.1', resolve) })
  await new Promise(resolve => replacement.close(resolve))
})

test('Windows job holder preserves exact arguments, stdout/stderr and exit status', { skip: process.platform !== 'win32', timeout: 10_000 }, async () => {
  const value = 'spaces "quoted" \\ tail\\ 日本語'
  const launch = windowsBackgroundJobLaunch(process.execPath, ['-e', 'console.log(process.argv[1]);console.error("ERR");process.exit(7)', value], { cwd: process.cwd() })
  const child = spawn(launch.bin, launch.args, { env: { ...process.env, ...launch.env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.on('data', bytes => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 7)
  assert.equal(out.trim(), value)
  assert.equal(err.trim(), 'ERR')
})

test('Windows job holder survives its controller exiting and remains stoppable by verified identity', { skip: process.platform !== 'win32', timeout: 20_000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-server-lifecycle-'))
  const marker = path.join(root, 'pid'), cleanup = path.join(root, 'cleanup')
  let holder
  t.after(async () => {
    fs.writeFileSync(cleanup, '')
    if (holder) {
      const { stopVerifiedBackgroundProcess } = await import('../../src/main/tools/background-command-process-identity.mjs')
      await stopVerifiedBackgroundProcess(holder.pid, holder.identity)
    }
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    assert.match(path.basename(root), /^addom-server-lifecycle-/)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const childCode = `const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(marker)},String(process.pid));setInterval(()=>{if(fs.existsSync(${JSON.stringify(cleanup)}))process.exit(0)},25)`
  const module = new URL('../../src/main/tools/windows-background-job.mjs', import.meta.url).href
  const identityModule = new URL('../../src/main/tools/background-command-process-identity.mjs', import.meta.url).href
  const code = `import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import {setTimeout as delay} from 'node:timers/promises';import {windowsBackgroundJobLaunch} from ${JSON.stringify(module)};import {readBackgroundProcessIdentities} from ${JSON.stringify(identityModule)};
    const launch=windowsBackgroundJobLaunch(process.execPath,['-e',${JSON.stringify(childCode)}],{cwd:${JSON.stringify(root)}});
    const child=spawn(launch.bin,launch.args,{env:{...process.env,...launch.env},windowsHide:true,detached:true,stdio:['ignore','pipe','pipe']});await once(child,'spawn');
    const until=Date.now()+10000;while(!fs.existsSync(${JSON.stringify(marker)})){if(Date.now()>until)throw new Error('Child did not start');await delay(25)}
    const identities=await readBackgroundProcessIdentities([child.pid]);console.log(JSON.stringify({pid:child.pid,identity:identities[child.pid]}));child.stdout.destroy();child.stderr.destroy();child.unref();`
  const controller = spawn(process.execPath, ['--input-type=module', '-e', code], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  controller.stdout.on('data', bytes => { out += bytes.toString() })
  controller.stderr.on('data', bytes => { err += bytes.toString() })
  const [exit] = await once(controller, 'close')
  assert.equal(exit, 0, err)
  holder = JSON.parse(out.trim())
  const workerPid = Number(fs.readFileSync(marker, 'utf8'))
  const identities = await readBackgroundProcessIdentities([holder.pid, workerPid])
  assert.equal(identities[holder.pid], holder.identity)
  assert.match(identities[workerPid], /^\d+$/)
  const { stopVerifiedBackgroundProcess } = await import('../../src/main/tools/background-command-process-identity.mjs')
  assert.equal(await stopVerifiedBackgroundProcess(holder.pid, holder.identity), true)
  assert.equal((await readBackgroundProcessIdentities([workerPid]))[workerPid], null)
})

test('Windows background ownership also works through the real Electron utility runner', { skip: process.platform !== 'win32', timeout: 50_000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-server-lifecycle-'))
  t.after(() => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    assert.match(path.basename(root), /^addom-server-lifecycle-/)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  fs.writeFileSync(path.join(root, 'live.cjs'), 'console.log("UTILITY_READY",process.env.ELECTRON_RUN_AS_NODE||"clean");setTimeout(()=>{},30000)')
  const runner = new URL('../../src/main/tools/command-tools.mjs', import.meta.url).href
  const registry = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  fs.mkdirSync(path.join(root, 'profile'))
  const main = path.join(root, 'main.cjs')
  fs.writeFileSync(main, `const {app}=require('electron');app.disableHardwareAcceleration();app.setPath('userData',${JSON.stringify(path.join(root, 'profile'))});
    app.whenReady().then(async()=>{const {runCommand}=await import(${JSON.stringify(runner)});const {listBackgroundCommands,stopBackgroundCommand}=await import(${JSON.stringify(registry)});let id;
      try {const output=await runCommand(${JSON.stringify(root)},{command:'node live.cjs',shell:${JSON.stringify(storeAliasExists ? 'powershell' : 'cmd')},background:true});id=output.match(/\\[job (bg-\\d+-\\d+)\\]/)?.[1];if(!id)throw new Error(output);const job=listBackgroundCommands({projectRoot:${JSON.stringify(root)}}).find(row=>row.id===id);if(!job?.canStop)throw new Error('Not owned');const stopped=await stopBackgroundCommand(id);if(!stopped.stopped)throw new Error('Not stopped');console.log('ELECTRON_OWNERSHIP_OK');app.exit(0)}catch(error){console.error(error);if(id)await stopBackgroundCommand(id).catch(()=>{});app.exit(1)}
    }).catch(error=>{console.error(error);app.exit(1)});`)
  const electron = path.resolve('node_modules/electron/dist/electron.exe')
  assert.ok(fs.existsSync(electron))
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(electron, [main, '--no-sandbox', '--disable-gpu'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { if (child.exitCode === null) child.kill() })
  let out = '', err = ''
  child.stdout.on('data', bytes => { out += bytes.toString() })
  child.stderr.on('data', bytes => { err += bytes.toString() })
  const [code] = await once(child, 'close')
  assert.equal(code, 0, err)
  assert.match(out, /ELECTRON_OWNERSHIP_OK/)
})
