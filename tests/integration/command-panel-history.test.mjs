import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-command-panel-'))
process.env.ADDOM_USER_DATA_PATH = scratch

const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { clearThreadCommands, listPanelCommands, listThreadCommands, readThreadCommandOutput, readToolCallCommandOutput, resetCommandHistoryForTests } = await import('../../src/main/chat/command-history.mjs')
const { listForegroundCommands, readForegroundCommandOutput, resetForegroundCommandsForTests, startForegroundCommand } = await import('../../src/main/tools/foreground-command-registry.mjs')

test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.beforeEach(() => { resetCommandHistoryForTests(); resetForegroundCommandsForTests() })

let projects = 0
const projectOf = new Map()
function thread() {
  const root = path.join(scratch, 'projects', `p${++projects}`)
  fs.mkdirSync(root, { recursive: true })
  const registration = registerProject(root)
  projectOf.set(registration.activeThread.id, registration.project.id)
  return registration.activeThread.id
}

// One recorded run_command result, written the way the chat writes it (the canonical root writer).
function recordCommand(threadId, { callId, command, reason = '', output, exitCode = 0, isError = false, decision = 'approved', background = false, startedAt = 1_000, finishedAt = 2_000 }) {
  const toolInput = { command, ...(reason ? { reason } : {}), cwd: '.', shell: 'powershell', ...(background ? { background: true } : {}) }
  const writer = createCanonicalRootEventWriter({ projectId: projectOf.get(threadId), threadId, turnId: 'turn-1', providerId: 'openai' })
  writer.persistTimelineEvent('tool_result', { role: 'assistant', content: output, meta: {
    toolName: 'run_command', toolCallId: callId, toolInput, isError, decision, startedAt, finishedAt,
    ...(Number.isSafeInteger(exitCode) ? { exitCode } : {}),
    originalToolResult: captureOriginalToolResult(output, callId, output),
  } })
}

test('finished foreground commands are listed from the timeline with the reason, exit code and no stored output', () => {
  const threadId = thread()
  recordCommand(threadId, { callId: 'call_ok', command: 'npm test', reason: 'Run the test suite', output: 'all 12 passed', exitCode: 0 })
  recordCommand(threadId, { callId: 'call_bad', command: 'git status', output: 'Command exited with code 129 (pwsh).\n\nfatal: not a git repository', exitCode: 129 })
  recordCommand(threadId, { callId: 'call_bg', command: 'npm run dev', output: 'Background command started [job bg-1-1]', background: true })
  recordCommand(threadId, { callId: 'call_denied', command: 'rm -rf build', output: 'denied', decision: 'denied' })
  recordCommand(threadId, { callId: 'call_timeout', command: 'npm run slow', output: 'Command timed out after 1000 ms', exitCode: null, isError: true })

  const rows = listThreadCommands({ threadIds: [threadId] })
  assert.deepEqual(rows.map((row) => row.toolCallId), ['call_timeout', 'call_bad', 'call_ok'])
  const ok = rows.find((row) => row.toolCallId === 'call_ok')
  assert.equal(ok.reason, 'Run the test suite')
  assert.equal(ok.command, 'npm test')
  assert.equal(ok.exitCode, 0)
  assert.equal(ok.origin, 'foreground')
  assert.equal('output' in ok, false)
  assert.equal(rows.find((row) => row.toolCallId === 'call_bad').exitCode, 129)
  const timedOut = rows.find((row) => row.toolCallId === 'call_timeout')
  assert.equal(timedOut.exitCode, null)
  assert.equal(timedOut.signal, 'error')
})

test('a row reads its full output from its tool result, and a left-running job reads it by tool call', () => {
  const threadId = thread()
  recordCommand(threadId, { callId: 'call_out', command: 'node -v', output: 'v24.22.1\n' })
  const [row] = listThreadCommands({ threadIds: [threadId] })
  const read = readThreadCommandOutput(row.id)
  assert.equal(read.output, 'v24.22.1\n')
  assert.equal(read.unavailable, false)
  assert.equal(readToolCallCommandOutput({ threadId, toolCallId: 'call_out' }).output, 'v24.22.1\n')
  assert.equal(readToolCallCommandOutput({ threadId, toolCallId: 'call_missing' }), null)
  assert.equal(readThreadCommandOutput('cmd-999999'), null)
})

test('new commands are picked up on the next list, and Clear finished hides rows without touching the timeline', () => {
  const threadId = thread()
  recordCommand(threadId, { callId: 'call_1', command: 'echo one', output: 'one' })
  assert.equal(listThreadCommands({ threadIds: [threadId] }).length, 1)
  recordCommand(threadId, { callId: 'call_2', command: 'echo two', output: 'two' })
  assert.deepEqual(listThreadCommands({ threadIds: [threadId] }).map((row) => row.toolCallId), ['call_2', 'call_1'])

  clearThreadCommands({ threadIds: [threadId] })
  assert.deepEqual(listThreadCommands({ threadIds: [threadId] }), [])
  assert.equal(readToolCallCommandOutput({ threadId, toolCallId: 'call_1' }).output, 'one')
  recordCommand(threadId, { callId: 'call_3', command: 'echo three', output: 'three' })
  assert.deepEqual(listThreadCommands({ threadIds: [threadId] }).map((row) => row.toolCallId), ['call_3'])

  // The marker outlives a restart of the panel's cache.
  resetCommandHistoryForTests()
  assert.deepEqual(listThreadCommands({ threadIds: [threadId] }).map((row) => row.toolCallId), ['call_3'])
})

test('newer commands in other threads never push the open thread out of its tab', () => {
  const open = thread()
  const busy = thread()
  for (let i = 0; i < 5; i += 1) recordCommand(open, { callId: `call_open_${i}`, command: `echo ${i}`, output: String(i) })
  for (let i = 0; i < 100; i += 1) recordCommand(busy, { callId: `call_busy_${i}`, command: `echo busy ${i}`, output: String(i) })

  const rows = listThreadCommands({ threadIds: [open, busy] })
  assert.equal(rows.filter((row) => row.threadId === open).length, 5)
  assert.equal(rows.filter((row) => row.threadId === busy).length, 100)
})

test('a running foreground command is listed with live output and gives way to its timeline row', () => {
  const threadId = thread()
  const live = startForegroundCommand({ threadId, turnId: 'turn-1', toolCallId: 'call_live', command: 'npm run build', reason: 'Build the app' })
  live.append('stdout', 'compiling...\n')
  const [running] = listPanelCommands([threadId])
  assert.equal(running.status, 'running')
  assert.equal(running.reason, 'Build the app')
  assert.equal(readForegroundCommandOutput(running.id).output, 'compiling...\n')

  live.finish()
  recordCommand(threadId, { callId: 'call_live', command: 'npm run build', reason: 'Build the app', output: 'compiling...\ndone\n' })
  const rows = listPanelCommands([threadId])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'exited')
  assert.match(rows[0].id, /^cmd-\d+$/)
})

test('the recorded run_command input keeps the reason the panel titles the row with', async () => {
  const { toToolEventInput } = await import('../../src/main/chat/tool-event-mapper.mjs')
  assert.equal(toToolEventInput('run_command', { command: 'npm test', reason: ' Run the test suite ' }).reason, 'Run the test suite')
  assert.equal('reason' in toToolEventInput('run_command', { command: 'npm test' }), false)
})

test('a command with no tool call or thread is not registered for the panel', () => {
  assert.equal(startForegroundCommand({ threadId: 't', toolCallId: '' }), null)
  assert.equal(startForegroundCommand({ threadId: '', toolCallId: 'call' }), null)
  assert.deepEqual(listForegroundCommands({ threadIds: ['t'] }), [])
})

test('a command the user stopped after it started is listed as stopped, with its command and reason', async () => {
  const { appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
  const threadId = thread()
  // The closure a cancel writes for a call left open: its meta is the event's own, not a timeline payload.
  const closure = (toolCallId, toolClosure) => appendEvent(threadId, { kind: 'tool_result', role: 'assistant', turnId: 'turn-1',
    content: JSON.stringify({ status: 'interrupted_unknown_outcome', toolCallId, toolName: 'run_command' }),
    meta: { toolCallId, toolName: 'run_command', isError: true, decision: 'cancelled', failureClass: 'interrupted_unknown_outcome',
      toolInput: { command: 'node long.js', reason: 'Run the long check', cwd: '.', shell: 'powershell' },
      toolClosure: { version: 1, status: 'interrupted_unknown_outcome', toolCallId, reason: 'turn_cancelled', ...toolClosure } } })
  closure('call_stopped', { executionStarted: true, startedAt: 5_000 })
  closure('call_never_ran', {})

  const rows = listThreadCommands({ threadIds: [threadId] })
  assert.deepEqual(rows.map((row) => row.toolCallId), ['call_stopped'])
  const [stopped] = rows
  assert.equal(stopped.status, 'stopped')
  assert.equal(stopped.signal, null)
  assert.equal(stopped.command, 'node long.js')
  assert.equal(stopped.reason, 'Run the long check')
  assert.equal(stopped.startedAt, 5_000)
  assert.ok(stopped.stoppedAt > 0)
})

test('the closure for a call left open keeps its input, its step and when it started', async () => {
  const { createHash } = await import('node:crypto')
  const { closeOpenToolCalls } = await import('../../src/main/chat/continuity/tool-turn-closure.mjs')
  const { toolCaptureMetadata } = await import('../../src/main/chat/tool-message-capture.mjs')
  const call = { type: 'tool-call', toolCallId: 'call_x', toolName: 'run_command', input: { command: 'npm run dev', reason: 'Start the server' } }
  const sources = [
    { kind: 'tool_pending', eventId: 1, meta: toolCaptureMetadata({ role: 'assistant', content: [call] }, { providerId: 'openai', model: 'm', producerId: 'model_tool_batch' }) },
    { kind: 'tool_execution_started', eventId: 2, meta: { toolCallId: 'call_x', stepId: 'turn:step:2', startedAt: 7_000 } },
  ].map((source) => { const json = JSON.stringify(source); return { source_json: json, source_hash: createHash('sha256').update(json).digest('hex') } })
  const appended = []
  closeOpenToolCalls({ db: { prepare: () => ({ all: () => sources }) }, ownerId: 't', turnId: 'u', reason: 'turn_cancelled', append: (event) => appended.push(event) })
  assert.equal(appended.length, 1)
  assert.deepEqual(appended[0].meta.toolInput, call.input)
  assert.equal(appended[0].meta.stepId, 'turn:step:2')
  assert.equal(appended[0].meta.toolClosure.executionStarted, true)
  assert.equal(appended[0].meta.toolClosure.startedAt, 7_000)
})

test('a recovered job finds its command and reason again from the call that started it', async () => {
  const { readToolCallInput } = await import('../../src/main/chat/command-history.mjs')
  const threadId = thread()
  recordCommand(threadId, { callId: 'call_srv', command: 'npm run dev', reason: 'Start the dev server', output: 'started', background: true })
  assert.deepEqual(readToolCallInput({ threadId, toolCallId: 'call_srv' }), { command: 'npm run dev', reason: 'Start the dev server' })
  assert.equal(readToolCallInput({ threadId, toolCallId: 'call_unknown' }), null)
})

test('the job store keeps call ids but never the command or the model reason', async () => {
  const { writeBackgroundJobRecords, readBackgroundJobRecords } = await import('../../src/main/tools/background-command-job-store.mjs')
  const file = path.join(scratch, 'jobs-store.json')
  const base = { pid: 4242, processIdentity: '133700000000000000', projectRoot: scratch, cwd: scratch, startedAt: 1, status: 'running', threadId: 'thread_1' }
  writeBackgroundJobRecords(file, [
    { ...base, id: 'bg-1-1', origin: 'foreground_leftover', toolCallId: 'call_ok', turnId: 'turn-1', reason: 'Start the server', command: 'npm run dev' },
    { ...base, id: 'bg-1-2', toolCallId: 'call with spaces', turnId: 'x'.repeat(300), reason: 'Background build' },
  ])
  const stored = JSON.parse(fs.readFileSync(file, 'utf8')).jobs
  assert.equal(stored.some((row) => 'reason' in row || 'command' in row), false)
  assert.equal(stored[0].toolCallId, 'call_ok')
  assert.equal(stored[0].turnId, 'turn-1')
  assert.equal('toolCallId' in stored[1] || 'turnId' in stored[1], false)
  assert.deepEqual(readBackgroundJobRecords(file).map((row) => row.toolCallId || ''), ['call_ok', ''])
})

test('a command row whose thread left the cache is still read from its event', () => {
  const threadId = thread()
  recordCommand(threadId, { callId: 'call_old', command: 'npm test', output: 'all passed' })
  const [row] = listThreadCommands({ threadIds: [threadId] })
  resetCommandHistoryForTests()
  const read = readThreadCommandOutput(row.id)
  assert.equal(read?.job.toolCallId, 'call_old')
  assert.equal(read?.job.threadId, threadId)
  assert.equal(readThreadCommandOutput('cmd-999999999'), null)
})

test('a stopped command shows no output of its own, never the closure written for the model', async () => {
  const { appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
  const threadId = thread()
  appendEvent(threadId, { kind: 'tool_result', role: 'assistant', turnId: 'turn-1', content: '{"status":"interrupted_unknown_outcome"}',
    meta: { toolCallId: 'call_s', toolName: 'run_command', isError: true, decision: 'cancelled', toolInput: { command: 'node a.js' },
      toolClosure: { version: 1, toolCallId: 'call_s', executionStarted: true, startedAt: 1 } } })
  const [row] = listThreadCommands({ threadIds: [threadId] })
  const read = readThreadCommandOutput(row.id)
  assert.equal(read.stopped, true)
  assert.equal(read.output, '')
})

test('a poll reads only events after the newest it saw, even when none of them was a command', () => {
  const threadId = thread()
  recordCommand(threadId, { callId: 'call_first', command: 'npm test', output: 'ok' })
  const writer = createCanonicalRootEventWriter({ projectId: projectOf.get(threadId), threadId, turnId: 'turn-1', providerId: 'openai' })
  const chatter = () => writer.persistTimelineEvent('assistant_commentary', { role: 'assistant', content: 'Reading files.', meta: {} })
  const real = getDb()
  const commandReads = []
  const db = { prepare(sql) {
    const statement = real.prepare(sql)
    if (!sql.includes('event_id <= ?')) return statement
    return { all: (...args) => { commandReads.push(args.slice(1, 3)); return statement.all(...args) } }
  } }
  const newest = () => real.prepare('SELECT MAX(event_id) AS id FROM chat_events WHERE thread_id = ?').get(threadId).id

  assert.equal(listThreadCommands({ threadIds: [threadId], db }).length, 1)
  chatter(); chatter()
  const afterChatter = newest()
  assert.equal(listThreadCommands({ threadIds: [threadId], db }).length, 1)
  // Nothing new since: no command read at all.
  listThreadCommands({ threadIds: [threadId], db })
  chatter()
  listThreadCommands({ threadIds: [threadId], db })
  assert.equal(commandReads.length, 3)
  assert.deepEqual(commandReads[2], [afterChatter, newest()], 'the cursor moved past events that held no command')
  recordCommand(threadId, { callId: 'call_second', command: 'git status', output: 'clean' })
  assert.deepEqual(listThreadCommands({ threadIds: [threadId], db }).map((row) => row.toolCallId), ['call_second', 'call_first'])
})
