import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { once, EventEmitter } from 'node:events'
import { normalizeBackgroundCommandMetadata, formatBackgroundCommandDisplay } from '../../src/common/background-command-display.mjs'
import { readBackgroundJobRecords, writeBackgroundJobRecords } from '../../src/main/tools/background-command-job-store.mjs'
import { readBackgroundProcessIdentities, readBackgroundProcessMetadata } from '../../src/main/tools/background-command-process-identity.mjs'
import { registerBackgroundJob } from '../../src/main/tools/command-tools-background.mjs'
import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'
import { extractToolIdentityDetail } from '../../src/common/chat/tool-identity.mjs'

test('background display metadata is bounded and cannot contain paths or command arguments', () => {
  assert.deepEqual(normalizeBackgroundCommandMetadata({ program: 'node', ports: [3000, 3000, 65536, -1, '123', 0] }), { program: 'node', ports: [3000] })
  for (const program of ['node --token=secret', 'C:\\private\\node.exe', '/private/node', 'node\nsecret', 'x'.repeat(97)]) {
    assert.equal(normalizeBackgroundCommandMetadata({ program }).program, '')
  }
  assert.equal(formatBackgroundCommandDisplay({ program: 'node', ports: [9000, 3000] }), 'node · :3000, :9000')
  assert.equal(formatBackgroundCommandDisplay({ ports: [3000] }), '')
})

test('durable job display contains program and observed ports, never arguments or output', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-background-label-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'jobs.json')
  const row = { id: 'bg-123-1', pid: 23, processIdentity: '134000000000000001', projectRoot: root, cwd: root, startedAt: 123, status: 'running', program: 'node', ports: [3000, 3000], command: 'node --token=private', stdout: 'private' }
  writeBackgroundJobRecords(file, [row])
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /private|token|stdout|command/)
  const recovered = readBackgroundJobRecords(file)[0]
  assert.equal(formatBackgroundCommandDisplay(recovered), 'node · :3000')
})

test('stop event labels come from project-scoped observed registry metadata, never submitted labels', () => {
  const child = new EventEmitter()
  child.exitCode = null
  child.pid = 0
  const root = path.join(os.tmpdir(), 'background-display-project')
  const job = registerBackgroundJob({ child, projectRoot: root, cwd: root, command: 'private command arguments' })
  job.program = 'node'
  job.ports = [3000]
  try {
    const input = toToolEventInput('stop_background_command', { job_id: job.id, program: 'spoofed', ports: [8888] }, root)
    assert.deepEqual(input, { job_id: job.id, program: 'node', ports: [3000] })
    assert.equal(extractToolIdentityDetail({ toolInput: input, toolKind: 'command' }), `node · :3000 (${job.id})`)
    assert.deepEqual(toToolEventInput('stop_background_command', { job_id: job.id }, `${root}-other`), { job_id: job.id })
    assert.deepEqual(toToolEventInput('stop_background_command', { job_id: job.id }), { job_id: job.id })
  } finally { child.exitCode = 0; child.emit('close', 0) }
})

test('native observation identifies only the verified process and its actual TCP listener', { skip: process.platform !== 'win32', timeout: 35_000 }, async (t) => {
  const start = async () => {
    const child = spawn(process.execPath, ['-e', `require('net').createServer().listen(0,'127.0.0.1',function(){console.log(this.address().port)})`], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    t.after(() => { if (child.exitCode === null) child.kill() })
    const [data] = await once(child.stdout, 'data')
    return { child, port: Number(data.toString().trim()) }
  }
  const owned = await start(), unrelated = await start()
  const identities = await readBackgroundProcessIdentities([owned.child.pid])
  const rows = await readBackgroundProcessMetadata([{ pid: owned.child.pid, processIdentity: identities[owned.child.pid] }])
  assert.equal(rows.length, 1)
  assert.match(rows[0].program, /^node(?:\.exe)?$/)
  assert.deepEqual(rows[0].ports, [owned.port])
  assert.ok(!rows[0].ports.includes(unrelated.port))
  assert.deepEqual(await readBackgroundProcessMetadata([{ pid: owned.child.pid, processIdentity: (BigInt(identities[owned.child.pid]) + 1n).toString() }]), [])
  assert.doesNotThrow(() => process.kill(unrelated.child.pid, 0))
})

test('a server is named after the process with the port open, not a helper it started', async () => {
  const { resolveBackgroundJobProgram } = await import('../../src/main/tools/command-tools-background.mjs')
  const server = [{ program: 'cmd.exe', ports: [] }, { program: 'node.exe', ports: [] }, { program: 'node.exe', ports: [4179] }, { program: 'esbuild.exe', ports: [] }]
  assert.equal(resolveBackgroundJobProgram(server), 'node')
  // Without a port, the deepest program still names the job, and a launcher never does.
  assert.equal(resolveBackgroundJobProgram([{ program: 'pwsh.exe', ports: [] }, { program: 'node.exe', ports: [] }, { program: 'esbuild.exe', ports: [] }]), 'esbuild')
  assert.equal(resolveBackgroundJobProgram([{ program: 'pwsh.exe', ports: [4179] }, { program: 'node.exe', ports: [] }]), 'node')
})
