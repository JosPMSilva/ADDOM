import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { appendBackgroundOutput, createBackgroundOutput, readBackgroundOutput } from '../../src/main/tools/background-command-output.mjs'
import { MAX_SAVED_OUTPUT_CHARS, readBackgroundJobHistory, writeBackgroundJobHistory } from '../../src/main/tools/background-command-history.mjs'

const finished = (root, patch = {}) => {
  const output = createBackgroundOutput()
  appendBackgroundOutput(output, 'stdout', 'FAILED test_invoice\n')
  return {
    id: 'bg-1-1', status: 'exited', exitCode: 1, command: 'python -m pytest -q', projectRoot: root, cwd: root,
    threadId: 'thread_a', shell: 'auto', startedAt: 10, stoppedAt: 20, output, pid: 123, processIdentity: '999', processes: [{ pid: 123 }],
    ...patch,
  }
}

test('a finished job returns with its outcome and output, and with no process to stop', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-job-history-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'history.json')
  writeBackgroundJobHistory(file, [finished(root), finished(root, { id: 'bad', status: 'running' })])
  const content = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(content, /processIdentity|"pid"/)
  const rows = readBackgroundJobHistory(file)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].command, 'python -m pytest -q')
  assert.equal(rows[0].exitCode, 1)
  assert.equal(rows[0].processIdentity, undefined)
  assert.equal(readBackgroundOutput(rows[0].output).output, 'FAILED test_invoice\n')
  assert.equal(readBackgroundOutput(rows[0].output).closed, true)
})

test('saved output is capped and a reader is told what was cut', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-job-history-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'history.json')
  const output = createBackgroundOutput()
  appendBackgroundOutput(output, 'stdout', `${'x'.repeat(20_000)}END`)
  writeBackgroundJobHistory(file, [finished(root, { output })])
  const read = readBackgroundOutput(readBackgroundJobHistory(file)[0].output)
  assert.equal(read.output.length, MAX_SAVED_OUTPUT_CHARS)
  assert.ok(read.output.endsWith('END'))
  assert.equal(read.omittedChars, 20_003 - MAX_SAVED_OUTPUT_CHARS)
})

test('a damaged history file loads as empty', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-job-history-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'history.json')
  fs.writeFileSync(file, '{broken')
  assert.deepEqual(readBackgroundJobHistory(file), [])
})

test('finished jobs survive a relaunch and leave with their thread', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-job-history-'))
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => {
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH
    else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(root, { recursive: true, force: true })
  })
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const first = await import(`${moduleUrl}?history-first`)
  const child = new EventEmitter()
  child.exitCode = null
  child.pid = 0
  const job = first.registerBackgroundJob({ child, projectRoot: root, command: 'npm test', cwd: root, shell: 'auto', threadId: 'thread_a',
    toolCallId: 'call_1', reason: 'Run the invoice tests' })
  first.appendBackgroundJobOutput(job.id, 'stdout', 'one failure\n')
  child.exitCode = 2
  child.emit('close', 2, null)
  await first.persistBackgroundCommandsForShutdown()

  const second = await import(`${moduleUrl}?history-second`)
  await second.recoverBackgroundCommands()
  const [row] = second.listBackgroundCommands({ includeFinished: true })
  assert.equal(row.id, job.id)
  assert.equal(row.exitCode, 2)
  assert.equal(row.reason, 'Run the invoice tests')
  assert.equal(row.canStop, false)
  assert.equal(second.readBackgroundCommandOutput(job.id).output, 'one failure\n')
  assert.deepEqual(second.listBackgroundCommands(), [])
  second.forgetFinishedBackgroundJobs({ threadId: 'thread_a' })
  assert.deepEqual(second.listBackgroundCommands({ includeFinished: true }), [])
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'background-command-history.json'), 'utf8'), /one failure/)
})

test('jobs follow their project to the folder it was located in, and leave with it from there', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-job-history-'))
  const previous = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = root
  t.after(() => {
    if (previous === undefined) delete process.env.ADDOM_USER_DATA_PATH
    else process.env.ADDOM_USER_DATA_PATH = previous
    fs.rmSync(root, { recursive: true, force: true })
  })
  const oldProject = path.join(root, 'old-project')
  const newProject = path.join(root, 'new-project')
  const moduleUrl = new URL('../../src/main/tools/command-tools-background.mjs', import.meta.url).href
  const jobs = await import(`${moduleUrl}?history-relocate`)
  await jobs.recoverBackgroundCommands()
  const child = new EventEmitter()
  child.exitCode = null
  child.pid = 0
  const job = jobs.registerBackgroundJob({ child, projectRoot: oldProject, command: 'npm test', cwd: path.join(oldProject, 'web'), shell: 'auto', threadId: 'thread_b' })
  jobs.appendBackgroundJobOutput(job.id, 'stdout', 'located output\n')
  child.exitCode = 0
  child.emit('close', 0, null)

  assert.equal(jobs.relocateBackgroundJobs(oldProject, newProject), 1)
  const [row] = jobs.listBackgroundCommands({ projectRoot: newProject, includeFinished: true })
  assert.equal(row.id, job.id)
  assert.equal(row.cwd, path.join(newProject, 'web'))
  assert.deepEqual(jobs.listBackgroundCommands({ projectRoot: oldProject, includeFinished: true }), [])
  jobs.forgetFinishedBackgroundJobs({ projectRoot: newProject })
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'background-command-history.json'), 'utf8'), /located output/)
})
