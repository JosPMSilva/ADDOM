import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createUtilityCommandProcess } from '../../src/main/tools/command-process.mjs'
import { shouldTryNextShellCandidate } from '../../src/main/tools/command-tools-core.mjs'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'

function fixture() {
  const worker = new EventEmitter()
  const sent = []
  worker.postMessage = payload => sent.push(payload)
  const options = { env: { Path: 'fixture-path' }, cwd: 'fixture-root', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
  const child = createUtilityCommandProcess({ fork: (_file, _args, config) => {
    assert.deepEqual(config.env, options.env)
    return worker
  } }, 'cmd.exe', ['/c', 'fixture'], options)
  return { worker, sent, child, options }
}

test('utility command preserves actual PID, ordered output lanes and exit status', async () => {
  const {worker, sent, child, options} = fixture()
  const output = []
  child.stdout.on('data', chunk => output.push(['stdout', String(chunk)]))
  child.stderr.on('data', chunk => output.push(['stderr', String(chunk)]))
  worker.emit('spawn')
  assert.deepEqual(sent[0], { type: 'start', bin: 'cmd.exe', args: ['/c', 'fixture'], options })
  worker.emit('message', { type: 'spawn', pid: 12345 })
  assert.equal(child.pid, 12345)
  worker.emit('message', { type: 'output', stream: 'stdout', data: Buffer.from('result') })
  worker.emit('message', { type: 'output', stream: 'stderr', data: Buffer.from('warning') })
  assert.deepEqual(output, [['stdout','result'],['stderr','warning']])
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({code, signal})))
  worker.emit('message', { type: 'exit', code: 7, signal: null })
  worker.emit('message', { type: 'close', code: 7, signal: null })
  worker.emit('exit', 0)
  assert.deepEqual(await closed, { code: 7, signal: null })
  assert.equal(child.exitCode, 7)
  assert.equal(child.kill(), false)
})

test('pre-spawn cancellation is delivered to the owned worker and closed output releases inherited pipes', async () => {
  const {worker, sent, child} = fixture()
  assert.equal(child.kill('SIGKILL'), true)
  assert.equal(child.killed, true)
  assert.deepEqual(sent[0], { type: 'kill', signal: 'SIGKILL' })
  const released = new Promise(resolve => child.stdout.once('close', resolve))
  child.stdout.destroy()
  await released
  assert.deepEqual(sent[1], { type: 'release_output', stream: 'stdout' })
  worker.emit('message', { type: 'spawn', pid: 999 })
  worker.emit('message', { type: 'close', code: null, signal: 'SIGKILL' })
})

test('an unexpected command worker exit is a failure rather than a successful shell result', () => {
  const {worker, child} = fixture()
  let error
  let code = 'unset'
  child.on('error', value => { error = value })
  child.once('close', value => { code = value })
  worker.emit('exit', 0)
  assert.match(error.message, /before the command completed/)
  assert.equal(code, null)
})

test('real worker spawn errors survive transport and allow only missing-shell fallback', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-worker-spawn-'))
  const previousPort = process.parentPort
  try {
    const worker = new EventEmitter()
    const parentPort = new EventEmitter()
    parentPort.postMessage = message => worker.emit('message', message)
    worker.postMessage = message => { if (message.type !== 'close_ack') parentPort.emit('message', { data: message }) }
    process.parentPort = parentPort
    await import('../../src/main/tools/command-process-worker.mjs')
    const child = createUtilityCommandProcess({ fork: () => worker }, 'addom-nonexistent-shell-test', [], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let error
    child.on('error', value => { error = value })
    const closed = new Promise(resolve => child.once('close', resolve))
    worker.emit('spawn')
    await closed
    assert.equal(error.code, 'ENOENT')
    assert.match(error.syscall, /^spawn\b/)
    assert.equal(shouldTryNextShellCandidate({ err: error }), true)
    let attempts = 0
    await runCommand(root, { command: 'echo safe', shell: 'auto' }, {
      runWithCandidateImpl: async () => { if (++attempts === 1) throw error; return 'safe' },
    })
    assert.equal(attempts, 2)
    assert.equal(shouldTryNextShellCandidate({ err: Object.assign(new Error('ENOENT from an application'), { code: 'ENOENT' }) }), false)
  } finally {
    process.parentPort = previousPort
    fs.rmSync(root, { recursive: true, force: true })
  }
})
