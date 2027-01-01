import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { formatBackgroundCommandDisplay } from '../../src/common/background-command-display.mjs'
import { readBackgroundJobRecords, writeBackgroundJobRecords } from '../../src/main/tools/background-command-job-store.mjs'
import { readBackgroundProcessIdentities, readBackgroundProcessMetadata, stopVerifiedBackgroundProcess, stopVerifiedBackgroundProcesses } from '../../src/main/tools/background-command-process-identity.mjs'

test('durable background records contain only validated ownership and location metadata', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-store-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'jobs.json')
  const row = {
    id: 'bg-123-1', pid: 23, processIdentity: '134000000000000001', projectRoot: root, cwd: root,
    shell: 'cmd', startedAt: 123, status: 'running', command: 'node server.js --token=super-secret',
    stdout: 'secret output', env: { OPENAI_API_KEY: 'private key' }, child: {},
  }
  writeBackgroundJobRecords(file, [row, { ...row, id: 'unregistered' }, { ...row, pid: -1 }, { ...row, processIdentity: '' }, { ...row, projectRoot: '..' }])
  const content = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(content, /secret|token|OPENAI|stdout|child|command/)
  assert.equal(readBackgroundJobRecords(file).length, 1)
  assert.equal(readBackgroundJobRecords(file)[0].processIdentity, row.processIdentity)
  writeBackgroundJobRecords(file, [{ ...row, status: 'stopped' }])
  assert.deepEqual(readBackgroundJobRecords(file), [])
  fs.writeFileSync(file, '{invalid')
  assert.deepEqual(readBackgroundJobRecords(file), [])
})

test('verified process termination rejects invalid and reused identities without touching a live fixture', { skip: process.platform !== 'win32' }, async (t) => {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
  await once(child, 'spawn')
  t.after(() => { if (child.exitCode === null) child.kill() })
  const identities = await readBackgroundProcessIdentities([child.pid])
  assert.match(identities[child.pid], /^\d+$/)
  assert.equal(await stopVerifiedBackgroundProcess(child.pid, 'invalid'), false)
  assert.equal(await stopVerifiedBackgroundProcess(child.pid, (BigInt(identities[child.pid]) + 1n).toString()), false)
  assert.doesNotThrow(() => process.kill(child.pid, 0))
  const exited = once(child, 'exit')
  assert.equal(await stopVerifiedBackgroundProcess(child.pid, identities[child.pid]), true)
  await exited
})

test('a relaunched registry recovers, scopes, lists and safely stops its earlier command', { skip: process.platform !== 'win32', timeout: 30_000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-recovery-'))
  const project = path.join(root, 'project')
  fs.mkdirSync(project)
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const code = `import {spawn} from 'node:child_process'; import {once} from 'node:events'; import {registerBackgroundJob} from ${JSON.stringify(moduleUrl)};
    const child=spawn(process.execPath,['-e',"require('net').createServer().listen(0,'127.0.0.1',function(){console.log(this.address().port)})"],{stdio:['ignore','pipe','ignore'],windowsHide:true,detached:true}); const [data]=await once(child.stdout,'data'); const port=Number(data.toString().trim());
    const job=registerBackgroundJob({child,projectRoot:${JSON.stringify(project)},cwd:${JSON.stringify(project)},command:'node server.js --token=never-persist-this',shell:'cmd'});
    await job.identityPromise; child.stdout.destroy(); child.unref(); console.log(JSON.stringify({id:job.id,pid:child.pid,identity:job.processIdentity,port}));`
  const manager = spawn(process.execPath, ['--input-type=module', '-e', code], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), env: { ...process.env, ADDOM_USER_DATA_PATH: root }, windowsHide: true,
  })
  let output = '', errors = ''
  manager.stdout.on('data', (chunk) => { output += chunk })
  manager.stderr.on('data', (chunk) => { errors += chunk })
  const [exitCode] = await once(manager, 'close')
  assert.equal(exitCode, 0, errors)
  const owned = JSON.parse(output.trim())
  t.after(async () => {
    await stopVerifiedBackgroundProcess(owned.pid, owned.identity)
    fs.rmSync(root, { recursive: true, force: true })
  })
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'background-command-jobs.json'), 'utf8'), /never-persist/)
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => { if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous })
  const registry = await import(`${moduleUrl}?recovery-test`)
  await registry.refreshBackgroundCommands()
  const jobs = registry.listBackgroundCommands({ projectRoot: project })
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].id, owned.id)
  assert.equal(jobs[0].canStop, true)
  assert.equal(jobs[0].recovered, true)
  assert.equal(jobs[0].program, 'node')
  assert.deepEqual(jobs[0].ports, [owned.port])
  assert.equal(formatBackgroundCommandDisplay(jobs[0]), `node · :${owned.port}`)
  assert.deepEqual(registry.listBackgroundCommands({ projectRoot: root }), [])
  await assert.rejects(registry.stopBackgroundCommand(owned.id, { projectRoot: root }), /not found/)
  assert.equal((await registry.stopBackgroundCommand(owned.id, { projectRoot: project })).stopped, true)
  assert.deepEqual(registry.listBackgroundCommands({ projectRoot: project }), [])
  assert.deepEqual(readBackgroundJobRecords(path.join(root, 'background-command-jobs.json')), [])
})

test('recovery drops a reused PID record without granting authority over the current process', { skip: process.platform !== 'win32' }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-stale-'))
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
  await once(child, 'spawn')
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => {
    if (child.exitCode === null) child.kill()
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(root, { recursive: true, force: true })
  })
  const identities = await readBackgroundProcessIdentities([child.pid])
  writeBackgroundJobRecords(path.join(root, 'background-command-jobs.json'), [{
    id: 'bg-123-1', pid: child.pid, processIdentity: (BigInt(identities[child.pid]) + 1n).toString(),
    projectRoot: root, cwd: root, shell: 'auto', startedAt: 123, status: 'running',
  }])
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const registry = await import(`${moduleUrl}?stale-test`)
  await registry.refreshBackgroundCommands()
  assert.deepEqual(registry.listBackgroundCommands({ projectRoot: root }), [])
  assert.doesNotThrow(() => process.kill(child.pid, 0))
  assert.equal((await registry.stopBackgroundCommand('bg-123-1', { projectRoot: root })).alreadyStopped, true)
  assert.doesNotThrow(() => process.kill(child.pid, 0))
})

test('verified stop terminates owned descendants while leaving an unrelated fixture running', { skip: process.platform !== 'win32', timeout: 20_000 }, async (t) => {
  const root = spawn(process.execPath, ['-e', `const {spawn}=require('node:child_process'); const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true}); child.once('spawn',()=>console.log(child.pid)); setInterval(()=>{},1000);`], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
  const unrelated = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, stdio: 'ignore' })
  await once(unrelated, 'spawn')
  const [data] = await once(root.stdout, 'data')
  const descendant = Number(data.toString('utf8').trim())
  assert.ok(Number.isSafeInteger(descendant) && descendant > 0)
  const identities = await readBackgroundProcessIdentities([root.pid, descendant])
  t.after(async () => {
    await stopVerifiedBackgroundProcess(root.pid, identities[root.pid])
    await stopVerifiedBackgroundProcess(descendant, identities[descendant])
    if (unrelated.exitCode === null) unrelated.kill()
  })
  const exited = once(root, 'exit')
  assert.equal(await stopVerifiedBackgroundProcess(root.pid, identities[root.pid]), true)
  await exited
  const remaining = await readBackgroundProcessIdentities([descendant, unrelated.pid])
  assert.equal(remaining[descendant], null)
  assert.match(remaining[unrelated.pid], /^\d+$/)
})

test('relaunch recovers a captured server after its Windows shell and intermediate parent exit', { skip: process.platform !== 'win32', timeout: 90_000 }, async (t) => {
  // Native ownership queries share the machine with the other integration workers.
  const fixtureDeadline = Date.now() + 60_000
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-shell-exit-'))
  const marker = path.join(root, 'server.json')
  const release = path.join(root, 'release-parent')
  const cleanup = path.join(root, 'cleanup-fixture')
  const exited = path.join(root, 'server-exited')
  const store = path.join(root, 'background-command-jobs.json')
  let manager
  let confirmedStopped = false
  // Register cleanup before launching or asserting. The fixture's self-stop
  // marker also covers failure before verified ownership can be persisted.
  t.after(async () => {
    fs.writeFileSync(cleanup, '')
    if (manager && manager.exitCode === null) manager.kill()
    const server = fs.existsSync(marker) ? JSON.parse(fs.readFileSync(marker, 'utf8')) : null
    const records = readBackgroundJobRecords(store)
    for (const record of records) {
      const stopped = await stopVerifiedBackgroundProcesses(record.processes)
      if (stopped && record.processes.some((row) => row.pid === server?.pid)) confirmedStopped = true
    }
    if (!confirmedStopped && server) {
      const deadline = Date.now() + 15_000
      while (!fs.existsSync(exited) && Date.now() < deadline) await delay(25)
      assert.ok(fs.existsSync(exited), 'Fixture did not acknowledge self-stop cleanup')
    }
    const resolvedRoot = path.resolve(root)
    assert.equal(path.dirname(resolvedRoot), path.resolve(os.tmpdir()))
    assert.match(path.basename(resolvedRoot), /^addom-background-shell-exit-/)
    fs.rmSync(resolvedRoot, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
  })
  const serverCode = `const fs=require('node:fs');setInterval(()=>{if(fs.existsSync(${JSON.stringify(cleanup)})){fs.writeFileSync(${JSON.stringify(exited)},'');process.exit(0)}},25)`
  fs.writeFileSync(path.join(root, 'parent.cjs'), `const {spawn}=require('node:child_process'); const fs=require('node:fs'); const child=spawn(process.execPath,['-e',${JSON.stringify(serverCode)}],{stdio:'ignore',windowsHide:true,detached:true}); child.once('spawn',()=>{fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify({pid:child.pid,parentPid:process.pid}));child.unref();setInterval(()=>{if(fs.existsSync(${JSON.stringify(release)})||fs.existsSync(${JSON.stringify(cleanup)}))process.exit(0)},25)});`)
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const code = `import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import {setTimeout as delay} from 'node:timers/promises';import {registerBackgroundJob,refreshBackgroundCommands,listBackgroundCommands} from ${JSON.stringify(moduleUrl)};
    const child=spawn('cmd.exe',['/d','/s','/c','"node parent.cjs"'],{cwd:${JSON.stringify(root)},stdio:'ignore',windowsHide:true,windowsVerbatimArguments:true});await once(child,'spawn');const closed=once(child,'close');
    const job=registerBackgroundJob({child,projectRoot:${JSON.stringify(root)},cwd:${JSON.stringify(root)},command:'node parent.cjs',shell:'cmd'});await job.identityPromise;
    const deadline=${fixtureDeadline};while(!fs.existsSync(${JSON.stringify(marker)})){if(Date.now()>deadline)throw new Error('Fixture server did not start before its deadline');await delay(25)}
    const server=JSON.parse(fs.readFileSync(${JSON.stringify(marker)},'utf8'));await job.refreshOwnership();const shell={pid:job.pid,identity:job.processIdentity};
    const saved=JSON.parse(fs.readFileSync(${JSON.stringify(store)},'utf8')).jobs.find(row=>row.id===job.id);
    if(!saved?.processes.some(row=>row.pid===server.pid)||!saved.processes.some(row=>row.pid===server.parentPid))throw new Error('Live descendants were not durably captured before release');
    const parent=saved.processes.find(row=>row.pid===server.parentPid);fs.writeFileSync(${JSON.stringify(release)},'');
    await closed;await refreshBackgroundCommands();console.log(JSON.stringify({shell,parent,jobs:listBackgroundCommands({projectRoot:${JSON.stringify(root)}}),records:JSON.parse(fs.readFileSync(${JSON.stringify(store)},'utf8')).jobs}));`
  manager = spawn(process.execPath, ['--input-type=module', '-e', code], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), env: { ...process.env, ADDOM_USER_DATA_PATH: root }, windowsHide: true,
  })
  let output = '', errors = ''
  manager.stdout.on('data', (data) => { output += data })
  manager.stderr.on('data', (data) => { errors += data })
  const [exitCode] = await once(manager, 'close')
  assert.equal(exitCode, 0, errors)
  const result = JSON.parse(output.trim())
  const server = JSON.parse(fs.readFileSync(marker, 'utf8'))
  assert.equal(result.jobs.length, 1)
  assert.equal(result.jobs[0].pid, server.pid)
  assert.equal(result.records[0].processes.some((row) => row.pid === server.pid), true)
  // Pipe close can precede Windows process teardown. Check live held handles
  // for these exact recorded identities, rather than treating StartTime as liveness.
  const departing = [{ pid: result.shell.pid, processIdentity: result.shell.identity }, result.parent]
  const departureDeadline = Math.min(fixtureDeadline, Date.now() + 15_000)
  let active
  do {
    active = await readBackgroundProcessMetadata(departing)
    assert.notEqual(active, null, 'Could not verify fixture process exit')
    if (!active.length) break
    await delay(25)
  } while (Date.now() < departureDeadline)
  assert.deepEqual(active, [], 'The released shell and intermediate parent must exit')
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => { if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous })
  const registry = await import(`${moduleUrl}?shell-exit-test`)
  await registry.refreshBackgroundCommands()
  const recovered = registry.listBackgroundCommands({ projectRoot: root })
  assert.equal(recovered.length, 1)
  assert.equal(recovered[0].recovered, true)
  assert.equal(recovered[0].pid, server.pid)
  const stopped = await registry.stopBackgroundCommand(recovered[0].id, { projectRoot: root })
  confirmedStopped = stopped.stopped === true
  assert.equal(stopped.stopped, true)
  assert.deepEqual(registry.listBackgroundCommands({ projectRoot: root }), [])
})

test('one refresh names every recovered job, and a status-only refresh still drops one that exited', { skip: process.platform !== 'win32', timeout: 30_000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-batch-'))
  const children = await Promise.all([1, 2, 3].map(async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
    await once(child, 'spawn')
    return child
  }))
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => {
    for (const child of children) if (child.exitCode === null) child.kill()
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(root, { recursive: true, force: true })
  })
  const identities = await readBackgroundProcessIdentities(children.map((child) => child.pid))
  writeBackgroundJobRecords(path.join(root, 'background-command-jobs.json'), children.map((child, index) => ({
    id: `bg-123-${index + 1}`, pid: child.pid, processIdentity: identities[child.pid],
    projectRoot: root, cwd: root, shell: 'auto', startedAt: 123, status: 'running',
  })))
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const registry = await import(`${moduleUrl}?batch-test`)
  await registry.refreshBackgroundCommands()
  const named = registry.listBackgroundCommands({ projectRoot: root })
  assert.equal(named.length, 3)
  assert.deepEqual(named.map((job) => job.program), ['node', 'node', 'node'])

  children[1].kill()
  await once(children[1], 'exit')
  await registry.refreshBackgroundCommands({ statusOnly: true })
  assert.deepEqual(registry.listBackgroundCommands({ projectRoot: root }).map((job) => job.id).sort(), ['bg-123-1', 'bg-123-3'])
  assert.equal((await registry.stopBackgroundCommand('bg-123-3', { projectRoot: root })).stopped, true)
})

test('stopping several jobs together ends each owned tree and leaves an unrelated process running', { skip: process.platform !== 'win32', timeout: 40_000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-stop-many-'))
  const childCode = "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});setInterval(()=>{},1000)"
  const parents = await Promise.all([1, 2, 3].map(async () => {
    const child = spawn(process.execPath, ['-e', childCode], { stdio: 'ignore', windowsHide: true })
    await once(child, 'spawn')
    return child
  }))
  const unrelated = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
  await once(unrelated, 'spawn')
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => {
    for (const child of [...parents, unrelated]) if (child.exitCode === null) child.kill()
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(root, { recursive: true, force: true })
  })
  await delay(800)
  const identities = await readBackgroundProcessIdentities(parents.map((child) => child.pid))
  writeBackgroundJobRecords(path.join(root, 'background-command-jobs.json'), parents.map((child, index) => ({
    id: `bg-456-${index + 1}`, pid: child.pid, processIdentity: identities[child.pid],
    projectRoot: root, cwd: root, shell: 'auto', startedAt: 456, status: 'running',
  })))
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const registry = await import(`${moduleUrl}?stop-many-test`)
  await registry.refreshBackgroundCommands()
  const result = await registry.stopBackgroundCommands(['bg-456-1', 'bg-456-2', 'bg-456-3', 'bg-456-1', 'missing'])
  assert.deepEqual(result, { requested: 3, stopped: 3 })
  assert.deepEqual(registry.listBackgroundCommands({ projectRoot: root }), [])
  const [record] = registry.listBackgroundCommands({ projectRoot: root, includeFinished: true }).filter((job) => job.id === 'bg-456-1')
  assert.equal(record.status, 'stopped')
  await Promise.all(parents.map((child) => (child.exitCode === null ? once(child, 'exit') : null)))
  const owned = parents.map((child) => child.pid)
  const left = await readBackgroundProcessIdentities(owned)
  // Windows may already have given an ended job's number to a new process, so its start time decides.
  assert.ok(owned.every((pid) => identities[pid] && left[pid] !== identities[pid]), 'every job root ended')
  assert.doesNotThrow(() => process.kill(unrelated.pid, 0))
})

test('jobs started in this session stop together as stopped, with no end notice for their thread', { skip: process.platform !== 'win32', timeout: 40_000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-stop-live-'))
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const registry = await import(`${moduleUrl}?stop-live-test`)
  const children = []
  t.after(() => {
    for (const child of children) if (child.exitCode === null) child.kill()
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(root, { recursive: true, force: true })
  })
  const jobs = []
  for (const index of [1, 2]) {
    const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true })
    await once(child, 'spawn')
    children.push(child)
    jobs.push(registry.registerBackgroundJob({ child, projectRoot: root, cwd: root, command: `node server-${index}.js`, shell: 'auto', threadId: 'thread_stop' }))
  }
  await Promise.all(jobs.map((job) => job.ownershipReady ?? job.identityPromise))
  const result = await registry.stopBackgroundCommands(jobs.map((job) => job.id))
  assert.deepEqual(result, { requested: 2, stopped: 2 })
  await Promise.all(children.map((child) => (child.exitCode === null && child.signalCode === null ? once(child, 'close') : null)))
  await delay(100)
  const finished = registry.listBackgroundCommands({ projectRoot: root, includeFinished: true })
  assert.deepEqual(finished.map((job) => job.status), ['stopped', 'stopped'])
  assert.deepEqual(registry.takeBackgroundJobNotices('thread_stop'), [])
})
