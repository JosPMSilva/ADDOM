import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { readBackgroundJobRecords, writeBackgroundJobRecords } from '../../src/main/tools/background-command-job-store.mjs'
import {
  describeBackgroundCommand, registerBackgroundJob, resolveBackgroundJobProgram, selectSurvivingProcesses, stopBackgroundCommand,
} from '../../src/main/tools/command-tools-background.mjs'
import { prepareToolApprovalInput } from '../../src/main/chat/chat-tool-step-approval.mjs'
import { formatBackgroundJobSummary } from '../../src/renderer/components/chat/background-job-summary.mjs'

const t = (key, { defaultValue = key, ...values } = {}) => defaultValue.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name]))

test('durable job records keep a program name and ports, never command text', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-describe-'))
  context.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'jobs.json')
  const row = {
    id: 'bg-123-1', pid: 23, processIdentity: '134000000000000001', projectRoot: root, cwd: root,
    shell: 'cmd', startedAt: 123, status: 'running', command: 'node server.js --token=super-secret',
    program: 'node', ports: [5173, 80, 5173, 70000, 'x'],
  }
  writeBackgroundJobRecords(file, [row])
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /secret|token|server\.js/)
  const [stored] = readBackgroundJobRecords(file)
  assert.equal(stored.program, 'node')
  assert.deepEqual(stored.ports, [80, 5173])
  writeBackgroundJobRecords(file, [{ ...row, program: 'node server.js --token=x' }])
  assert.equal(readBackgroundJobRecords(file)[0].program, '')
})

test('the job program is the deepest process that is not a shell or package launcher', () => {
  const tree = (...names) => names.map((executable, index) => ({ pid: index + 1, processIdentity: String(index + 1), executable }))
  assert.equal(resolveBackgroundJobProgram(tree('powershell.exe', 'node.exe')), 'node')
  assert.equal(resolveBackgroundJobProgram(tree('cmd.exe', 'npm.cmd', 'node.exe', 'conhost.exe')), 'node')
  assert.equal(resolveBackgroundJobProgram(tree('cmd.exe', 'python.exe')), 'python')
  assert.equal(resolveBackgroundJobProgram(tree('powershell.exe')), 'powershell')
  assert.equal(resolveBackgroundJobProgram([]), '')
  assert.equal(resolveBackgroundJobProgram(tree('conhost.exe'), 'node'), 'node')
  assert.equal(resolveBackgroundJobProgram(tree('powershell.exe', 'conhost.exe'), 'node'), 'node')
  assert.equal(resolveBackgroundJobProgram(tree('cmd.exe', 'python.exe'), 'node'), 'python')
  assert.equal(resolveBackgroundJobProgram([], 'node'), 'node')
})

test('a job summary names the command, or the program of a recovered job, and its ports', () => {
  assert.equal(formatBackgroundJobSummary(t, { commandPreview: 'npm run dev', ports: [5173] }), 'npm run dev · port 5173')
  assert.equal(formatBackgroundJobSummary(t, { recovered: true, command: 'Recovered background command', program: 'node', ports: [4817, 9229] }),
    'Recovered: node · port 4817, 9229')
  assert.equal(formatBackgroundJobSummary(t, { recovered: true }), 'Recovered background command')
  // A port already in the command isn't repeated; one that isn't (or only as part of a number) is.
  assert.equal(formatBackgroundJobSummary(t, { commandPreview: 'python -m http.server 8765', ports: [8765] }), 'python -m http.server 8765')
  assert.equal(formatBackgroundJobSummary(t, { commandPreview: 'node serve.js --port 87650', ports: [8765, 9229] }),
    'node serve.js --port 87650 · port 8765, 9229')
})

async function freePort() {
  const server = net.createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

test('the stop approval describes the registered job from ADDOM, not from the model arguments', { skip: process.platform !== 'win32', timeout: 60_000 }, async (context) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-approval-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-other-'))
  const port = await freePort()
  const child = spawn('powershell.exe', ['-NoProfile', '-Command', `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(${port})"`], {
    cwd: project, stdio: 'ignore', windowsHide: true,
  })
  await once(child, 'spawn')
  const job = registerBackgroundJob({ child, projectRoot: project, cwd: project, command: 'node server --secret=1', shell: 'powershell', threadId: 'thread-1' })
  context.after(async () => {
    await stopBackgroundCommand(job.id, { force: true }).catch(() => {})
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(other, { recursive: true, force: true })
  })
  await job.identityPromise
  let described = null
  for (let attempt = 0; attempt < 20 && !described?.ports?.includes(port); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    described = await describeBackgroundCommand(job.id, { projectRoot: project })
  }
  assert.equal(described.program, 'node')
  assert.deepEqual(described.ports, [port])
  assert.equal(await describeBackgroundCommand(job.id, { projectRoot: other }), null)

  const ask = (threadId, input = {}) => prepareToolApprovalInput({
    tc: { name: 'stop_background_command' },
    toolInput: { job_id: job.id, cwd: 'C:/elsewhere', ...input },
    projectFolder: project, threadId,
  })
  const { approvalToolInput, ownBackgroundJob } = await ask('thread-1')
  // Whose job it is comes from the registry too: only the chat that started it owns it.
  assert.equal(ownBackgroundJob, true)
  assert.equal((await ask('thread-2', { threadId: 'thread-2', ownBackgroundJob: true })).ownBackgroundJob, false)
  assert.equal((await ask('')).ownBackgroundJob, false)
  assert.equal(approvalToolInput.job_id, job.id)
  assert.equal(approvalToolInput.cwd, project)
  assert.equal(approvalToolInput.job.program, 'node')
  assert.deepEqual(approvalToolInput.job.ports, [port])
  assert.equal((await stopBackgroundCommand(job.id, { force: true, projectRoot: project })).stopped, true)
})

test('an identity refresh keeps processes it did not read and drops only exited or reused ones', () => {
  const rows = [
    { pid: 10, processIdentity: '100' },
    { pid: 11, processIdentity: '110' },
    { pid: 12, processIdentity: '120' },
  ]
  // 10 still matches, 11 was reused (different start time), 12 was captured after the read began.
  assert.deepEqual(selectSurvivingProcesses(rows, { 10: '100', 11: '999' }), [rows[0], rows[2]])
  assert.deepEqual(selectSurvivingProcesses(rows, { 10: null, 11: null, 12: null }), [])
})

const LAUNCHER_SOURCE = [
  "const { spawn } = require('node:child_process')",
  "const fs = require('node:fs')",
  "const serverCode = `const fs=require('node:fs');setInterval(()=>{if(fs.existsSync(process.argv[1])){fs.writeFileSync(process.argv[2],'');process.exit(0)}},25)`",
  "const server = spawn(process.execPath, ['-e', serverCode, process.argv[4], process.argv[5]], { stdio: 'ignore', windowsHide: true, detached: true })",
  "server.once('spawn', () => { fs.writeFileSync(process.argv[2], String(server.pid)); server.unref(); setInterval(() => { if(fs.existsSync(process.argv[3]) || fs.existsSync(process.argv[4])) process.exit(0) },25) })",
].join('\n')

test('after its launcher exits, a job still finds its server among the owned processes', { skip: process.platform !== 'win32', timeout: 60_000 }, async (context) => {
  const identity = await import('../../src/main/tools/background-command-process-identity.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-siblings-'))
  const marker = path.join(root, 'server.txt')
  const release = path.join(root, 'release-launcher')
  const cleanup = path.join(root, 'cleanup-fixture')
  const serverExited = path.join(root, 'server-exited')
  let launcher, tree = []
  context.after(async () => {
    fs.writeFileSync(cleanup, '')
    if (launcher && launcher.exitCode === null) launcher.kill()
    const stopped = tree.length && await identity.stopVerifiedBackgroundProcesses(tree)
    if (!stopped && fs.existsSync(marker)) {
      const deadline = Date.now() + 5000
      while (!fs.existsSync(serverExited) && Date.now() < deadline) await delay(25)
      assert.ok(fs.existsSync(serverExited), 'Fixture did not acknowledge self-stop cleanup')
    }
    const resolvedRoot = path.resolve(root)
    assert.equal(path.dirname(resolvedRoot), path.resolve(os.tmpdir()))
    assert.match(path.basename(resolvedRoot), /^addom-background-siblings-/)
    fs.rmSync(resolvedRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })
  fs.writeFileSync(path.join(root, 'launcher.cjs'), LAUNCHER_SOURCE)
  launcher = spawn(process.execPath, ['launcher.cjs', marker, release, cleanup, serverExited], { cwd: root, stdio: 'ignore', windowsHide: true })
  await once(launcher, 'spawn')
  const exited = once(launcher, 'exit')
  const launcherIdentity = (await identity.readBackgroundProcessIdentities([launcher.pid]))[launcher.pid]
  for (let attempt = 0; attempt < 20 && tree.length < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    tree = await identity.readBackgroundProcessTree(launcher.pid, launcherIdentity) || []
  }
  const serverPid = Number(fs.readFileSync(marker, 'utf8'))
  assert.equal(tree.some((row) => row.pid === serverPid), true)
  // Release only after the server's exact identity was captured while its
  // launcher was alive; compilation/query latency cannot close that window.
  fs.writeFileSync(release, '')
  await exited
  // Walking from the exited launcher alone finds nothing; walking every owned process finds the server.
  assert.deepEqual(await identity.readBackgroundProcessTree(launcher.pid, launcherIdentity), [])
  const found = await identity.readBackgroundProcessTrees(tree)
  assert.equal(found.some((row) => row.pid === serverPid), true)
  assert.equal(found.some((row) => row.pid === launcher.pid), false)
  // Quit reads every job's roots in one call and keeps each root's tree apart; an exited root is empty.
  const byRoot = await identity.readBackgroundProcessTreesByRoot(tree)
  const server = tree.find((row) => row.pid === serverPid)
  assert.equal(byRoot.size, tree.length)
  assert.deepEqual(byRoot.get(`${launcher.pid}:${launcherIdentity}`), [])
  assert.equal(byRoot.get(`${serverPid}:${server.processIdentity}`).some((row) => row.pid === serverPid), true)
})
