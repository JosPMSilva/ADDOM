import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import os from 'node:os'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  appendBackgroundOutput, createBackgroundOutput, readBackgroundOutput, MAX_BACKGROUND_OUTPUT_CHARS,
} from '../../src/main/tools/background-command-output.mjs'
import {
  appendBackgroundJobOutput, listBackgroundCommands, markBackgroundJobStarted, readBackgroundCommandOutput,
  clearBackgroundJobNotices, registerBackgroundJob, stopBackgroundCommand, takeBackgroundJobNotices,
} from '../../src/main/tools/command-tools-background.mjs'
import { drainBackgroundJobNoticesIntoHistory } from '../../src/main/chat/background-job-notices.mjs'
import { isTurnUserMessageContent } from '../../src/common/chat/turn-user-message.mjs'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const root = path.join(os.tmpdir(), 'addom-background-thread-output')
const otherRoot = `${root}-other`
const ESC = '\u001b'

function fakeJob({ projectRoot = root, command = 'npm run dev', threadId = 'thread_a', pid = 0 } = {}) {
  const child = new EventEmitter()
  child.exitCode = null
  child.pid = pid
  const job = registerBackgroundJob({ child, projectRoot, command, cwd: projectRoot, shell: 'auto', threadId })
  const close = (code = 0) => { child.exitCode = code; child.emit('close', code, null) }
  return { child, job, close }
}

let Modal = null
before(async () => { Modal = (await ssrLoadRendererModule('/components/chat/BackgroundJobsCompanionView.jsx')).BackgroundJobsPanelBody })
after(closeViteSsrLoader)

test('output tail strips terminal escapes and controls, even when split across chunks', () => {
  const output = createBackgroundOutput()
  appendBackgroundOutput(output, 'stdout', `${ESC}[32mready${ESC}[`)
  appendBackgroundOutput(output, 'stdout', `0m on port 3000\r`)
  appendBackgroundOutput(output, 'stdout', `\nline two ${ESC}]0;title\u0007done‮\u0001\n`)
  appendBackgroundOutput(output, 'stderr', `${ESC}(Bwarn\n`)
  assert.equal(readBackgroundOutput(output).output, 'ready on port 3000\nline two done\nwarn\n')
})

test('a progress bar keeps only its last frame, and a held CR or escape is released at the end', () => {
  const output = createBackgroundOutput()
  appendBackgroundOutput(output, 'stdout', 'build 10%\rbuild 50%\rbuild 100%\n')
  appendBackgroundOutput(output, 'stdout', `tail${ESC}`)
  assert.equal(readBackgroundOutput(output).output, 'build 100%\ntail')
  appendBackgroundOutput(output, 'stdout', '', { flush: true })
  assert.equal(readBackgroundOutput(output).output, 'build 100%\ntail')
})

test('a progress frame split across chunks rewrites the line, and a reader gets the new frame', () => {
  const split = createBackgroundOutput()
  appendBackgroundOutput(split, 'stdout', 'build 10%\r')
  appendBackgroundOutput(split, 'stdout', 'build 100%\n')
  assert.equal(readBackgroundOutput(split).output, 'build 100%\n')

  const output = createBackgroundOutput()
  appendBackgroundOutput(output, 'stdout', 'line1\nbuild 10%')
  const seen = readBackgroundOutput(output).cursor
  appendBackgroundOutput(output, 'stdout', '\rbuild 50%')
  appendBackgroundOutput(output, 'stderr', 'warn\n')
  // Another stream wrote in between: the next CR no longer rewrites stdout's old line.
  appendBackgroundOutput(output, 'stdout', '\rdone\n')
  assert.equal(readBackgroundOutput(output).output, 'line1\nbuild 50%warn\ndone\n')
  assert.deepEqual(readBackgroundOutput(output, { since: seen }), {
    output: 'build 50%warn\ndone\n', cursor: readBackgroundOutput(output).cursor, omittedChars: 0, unavailable: false, closed: false,
  })
  // CR LF split across chunks is a plain newline, not a rewrite.
  const crlf = createBackgroundOutput()
  appendBackgroundOutput(crlf, 'stdout', 'kept\r')
  appendBackgroundOutput(crlf, 'stdout', '\nnext\n')
  assert.equal(readBackgroundOutput(crlf).output, 'kept\nnext\n')
})

test('a long OSC escape split across chunks never shows its payload', () => {
  const bel = createBackgroundOutput()
  appendBackgroundOutput(bel, 'stdout', `before${ESC}]0;${'x'.repeat(300)}`)
  appendBackgroundOutput(bel, 'stdout', 'HIDDEN\u0007after\n')
  assert.equal(readBackgroundOutput(bel).output, 'beforeafter\n')

  const st = createBackgroundOutput()
  appendBackgroundOutput(st, 'stdout', `before${ESC}]8;;${'y'.repeat(300)}${ESC}`)
  appendBackgroundOutput(st, 'stdout', '\\after\n')
  assert.equal(readBackgroundOutput(st).output, 'beforeafter\n')

  // An escape the stream never finishes is dropped at the end, not shown as text.
  const open = createBackgroundOutput()
  appendBackgroundOutput(open, 'stdout', `ok${ESC}]0;title`)
  appendBackgroundOutput(open, 'stdout', '', { flush: true })
  assert.equal(readBackgroundOutput(open).output, 'ok')
  const long = createBackgroundOutput()
  appendBackgroundOutput(long, 'stdout', `ok${ESC}]0;${'z'.repeat(300)}`)
  appendBackgroundOutput(long, 'stdout', 'more', { flush: true })
  assert.equal(readBackgroundOutput(long).output, 'ok')
})

test('a CR before an escape still rewrites the progress line, and escapes of any length are removed', () => {
  const read = (...chunks) => {
    const output = createBackgroundOutput()
    for (const chunk of chunks) appendBackgroundOutput(output, 'stdout', chunk)
    return readBackgroundOutput(output).output
  }
  assert.equal(read(`build 10%\r${ESC}[`, '0mbuild 100%\n'), 'build 100%\n')
  assert.equal(read(`build 10%\r${ESC}]0;title`, '\u0007build 100%\n'), 'build 100%\n')
  assert.equal(read(`build 10%\r${ESC}[K`, 'build 100%\n'), 'build 100%\n')
  assert.equal(read(`build 10%\r${ESC}`, '[Kbuild 100%\n'), 'build 100%\n')
  // Moving the cursor to the first column rewrites the line too, as spinners do.
  assert.equal(read(`spin 1${ESC}[1G${ESC}[2Kspin 2`, `${ESC}[Gdone\n`), 'done\n')
  // A CSI longer than any buffer is still removed through its final byte.
  assert.equal(read(`before${ESC}[`, '1;'.repeat(300), '31mafter\n'), 'beforeafter\n')
  // An OSC that another escape interrupts ends there, as in a terminal; one never ended stops hiding text.
  assert.equal(read(`a${ESC}]0;title${ESC}[31mb\n`), 'ab\n')
  assert.equal(read(`a${ESC}]0;`, 'x'.repeat(5000), '\nb\n').endsWith('\nb\n'), true)
  // Two-character escapes and escapes with intermediates leave nothing behind, even cut short.
  assert.equal(read(`a${ESC}7b${ESC}8c${ESC}=d${ESC}>e${ESC}cf\n`), 'abcdef\n')
  assert.equal(read(`a${ESC}#8b${ESC}%Gc${ESC}(`, `${ESC}[31md\n`), 'abcd\n')
  // ESC before a control character drops both.
  assert.equal(read(`a${ESC}\u0001b\n`), 'ab\n')
})

test('output keeps the last 32,000 characters and a cursor returns only newer output', () => {
  const output = createBackgroundOutput()
  for (let i = 0; i < 40; i += 1) appendBackgroundOutput(output, 'stdout', `${String(i).padStart(2, '0')}${'x'.repeat(998)}`)
  const full = readBackgroundOutput(output)
  assert.equal(full.output.length, MAX_BACKGROUND_OUTPUT_CHARS)
  assert.equal(full.omittedChars, 8_000)
  assert.equal(full.cursor, 40_000)
  assert.ok(full.output.startsWith('08'))
  appendBackgroundOutput(output, 'stdout', 'new line\n')
  assert.deepEqual(
    { output: readBackgroundOutput(output, { since: full.cursor }).output, omitted: readBackgroundOutput(output, { since: full.cursor }).omittedChars },
    { output: 'new line\n', omitted: 0 },
  )
  // A cursor older than what is kept reports the gap instead of pretending nothing was lost.
  assert.equal(readBackgroundOutput(output, { since: 0, maxChars: 10 }).omittedChars, 8_000 + MAX_BACKGROUND_OUTPUT_CHARS + 9 - 10)
})

test('jobs record their thread, keep output, and stay listed with their exit code after they end', () => {
  const { job, close } = fakeJob({ threadId: 'thread_a' })
  appendBackgroundJobOutput(job.id, 'stdout', 'Server ready\n')
  try {
    const running = listBackgroundCommands({ projectRoot: root }).find((row) => row.id === job.id)
    assert.equal(running.threadId, 'thread_a')
    close(3)
    assert.ok(!listBackgroundCommands({ projectRoot: root }).some((row) => row.id === job.id), 'quit and shutdown checks see running jobs only')
    const finished = listBackgroundCommands({ projectRoot: root, includeFinished: true }).find((row) => row.id === job.id)
    assert.equal(finished.status, 'exited')
    assert.equal(finished.exitCode, 3)
    assert.equal(finished.canStop, false)
    const read = readBackgroundCommandOutput(job.id)
    assert.equal(read.output, 'Server ready\n')
    assert.equal(read.closed, true)
  } finally { close(0) }
})

test('a shell that fails to start leaves no job behind', () => {
  const child = new EventEmitter()
  child.exitCode = null
  child.pid = undefined
  const job = registerBackgroundJob({ child, projectRoot: root, command: 'pwsh missing', cwd: root, shell: 'auto', threadId: 'thread_a' })
  child.emit('error', Object.assign(new Error('spawn pwsh.exe ENOENT'), { code: 'ENOENT' }))
  child.exitCode = -4058
  child.emit('close', -4058, null)
  assert.ok(!listBackgroundCommands({ includeFinished: true }).some((row) => row.id === job.id))
})

test('output reads check the job id and the project', () => {
  const { job, close } = fakeJob({ projectRoot: otherRoot })
  try {
    assert.equal(readBackgroundCommandOutput('../vault'), null)
    assert.equal(readBackgroundCommandOutput(job.id, { projectRoot: root }), null)
    assert.ok(readBackgroundCommandOutput(job.id, { projectRoot: otherRoot }))
  } finally { close(0) }
})

test('the model reads a job output incrementally, scoped to its project and marked as untrusted data', async () => {
  const own = fakeJob({ threadId: 'thread_model' })
  const other = fakeJob({ projectRoot: otherRoot, threadId: 'thread_model' })
  appendBackgroundJobOutput(own.job.id, 'stdout', 'compiled 1\n')
  try {
    const first = JSON.parse((await executeTool(root, 'list_background_commands', { job_id: own.job.id }, { threadId: 'thread_model' })).result)
    assert.equal(first.output, 'compiled 1\n')
    assert.equal(first.outputIsUntrustedData, true)
    assert.equal(first.job.ownThread, true)
    appendBackgroundJobOutput(own.job.id, 'stdout', 'compiled 2\n')
    const next = JSON.parse((await executeTool(root, 'list_background_commands', { job_id: own.job.id, since: first.cursor })).result)
    assert.equal(next.output, 'compiled 2\n')
    assert.equal(next.job.ownThread, false)
    await assert.rejects(executeTool(root, 'list_background_commands', { job_id: other.job.id }), /not found/i)
    own.close(1)
    const listed = JSON.parse((await executeTool(root, 'list_background_commands', { include_finished: true })).result)
    assert.equal(listed.jobs.find((row) => row.id === own.job.id)?.exitCode, 1)
    const runningOnly = JSON.parse((await executeTool(root, 'list_background_commands', {})).result)
    assert.ok(!runningOnly.jobs.some((row) => row.id === own.job.id))
  } finally { own.close(0); other.close(0) }
})

test('the panel stays scoped to the current thread, keeps running jobs from other threads collapsed, and drops other threads finished history', () => {
  const html = renderToStaticMarkup(React.createElement(Modal, {
    activeThreadId: 'thread_a',
    threads: [{ id: 'thread_a', title: 'Current' }, { id: 'thread_b', title: 'Docs site' }],
    jobs: [
      { id: 'bg-1-1', kind: 'command', status: 'running', threadId: 'thread_a', command: 'npm run dev', startedAt: 1, canStop: true },
      { id: 'bg-1-2', kind: 'command', status: 'exited', exitCode: 1, threadId: 'thread_a', command: 'npm test', startedAt: 1, stoppedAt: 2, canStop: false },
      { id: 'bg-1-3', kind: 'command', status: 'running', threadId: 'thread_b', command: 'hugo server', startedAt: 1, canStop: true },
      { id: 'bg-1-4', kind: 'command', status: 'exited', exitCode: 0, threadId: 'thread_b', command: 'old finished command', startedAt: 1, stoppedAt: 2, canStop: false },
    ],
    completedInitiallyOpen: true,
    onClose: () => {},
  }))
  assert.doesNotMatch(html, /data-background-jobs-scope=/)
  assert.match(html, /npm run dev/)
  assert.match(html, /Exited with code 1/)
  assert.doesNotMatch(html, /hugo server/)
  assert.doesNotMatch(html, /old finished command/)
  // Active jobs from other threads sit behind one quiet collapsed disclosure row.
  assert.match(html, /aria-expanded="false"[^>]*data-ui="background-jobs-other-threads-toggle"[\s\S]*?Running in other threads[\s\S]*?>1</)
  // A finished job has no Stop button; output is available for both rows in this thread.
  assert.equal((html.match(/data-ui="background-job-stop"/g) || []).length, 1)
  assert.equal((html.match(/aria-label="Output"/g) || []).length, 2)
})

test('finished jobs fold under Completed, and running jobs stay in view', () => {
  const html = renderToStaticMarkup(React.createElement(Modal, {
    activeThreadId: 'thread_a',
    jobs: [
      { id: 'bg-2-1', kind: 'command', status: 'running', threadId: 'thread_a', command: 'npm run dev', startedAt: 1, canStop: true },
      { id: 'bg-2-2', kind: 'command', status: 'exited', exitCode: 1, threadId: 'thread_a', command: 'npm test', startedAt: 1, stoppedAt: 2 },
      { id: 'bg-2-3', kind: 'command', status: 'exited', exitCode: 0, threadId: 'thread_a', command: 'npm run lint', startedAt: 1, stoppedAt: 2 },
    ],
  }))
  assert.match(html, /npm run dev/)
  assert.doesNotMatch(html, /npm test|npm run lint/)
  assert.match(html, /aria-expanded="false"[^>]*data-ui="background-jobs-completed-toggle"[\s\S]*?Completed[\s\S]*?>2</)
})

test('an empty thread hides other threads finished jobs, and auto-expands only running jobs elsewhere', () => {
  const html = renderToStaticMarkup(React.createElement(Modal, {
    activeThreadId: 'thread_a',
    jobs: [
      { id: 'bg-1-finished-other', kind: 'command', status: 'exited', exitCode: 0, threadId: 'thread_b', command: 'npm test', startedAt: 1, stoppedAt: 2 },
    ],
    onClose: () => {},
  }))
  assert.match(html, /No commands in this thread/)
  assert.doesNotMatch(html, /npm test/)
  assert.doesNotMatch(html, /background-jobs-other-threads-toggle/)

  const runningOnly = renderToStaticMarkup(React.createElement(Modal, {
    activeThreadId: 'thread_a',
    threads: [{ id: 'thread_a', title: 'Current' }, { id: 'thread_b', title: 'Docs site' }],
    jobs: [
      { id: 'bg-1-5', kind: 'command', status: 'running', threadId: 'thread_b', command: 'hugo server', startedAt: 1 },
    ],
    onClose: () => {},
  }))
  assert.match(runningOnly, /aria-expanded="true"[^>]*data-ui="background-jobs-other-threads-toggle"/)
  assert.match(runningOnly, /hugo server/)
  assert.match(runningOnly, /title="Docs site">Docs site</)
})

test('no scope tabs or other-threads disclosure render when nothing runs elsewhere, and a stopped job shows no exit code', () => {
  const html = renderToStaticMarkup(React.createElement(Modal, {
    activeThreadId: 'thread_a',
    jobs: [
      { id: 'bg-1-6', kind: 'command', status: 'stopped', exitCode: 1, threadId: 'thread_a', command: 'npm run dev', startedAt: 1, stoppedAt: 2 },
      { id: 'bg-1-7', kind: 'command', status: 'exited', exitCode: 2, threadId: 'thread_a', command: 'npm test', startedAt: 1, stoppedAt: 2 },
    ],
    completedInitiallyOpen: true,
    onClose: () => {},
  }))
  assert.doesNotMatch(html, /data-background-jobs-scope=/)
  assert.doesNotMatch(html, /background-jobs-other-threads-toggle/)
  assert.match(html, /npm run dev/)
  assert.doesNotMatch(html, /Exited with code 1/)
  assert.match(html, /title="Failed · Exited with code 2"/)
})

test('finished jobs stay listed until cleared, so a job that stops never pushes another out; the model reads the newest 10 of each thread', async () => {
  const other = fakeJob({ threadId: 'thread_keep' })
  other.close(0)
  const running = fakeJob({ threadId: 'thread_retain' })
  const ids = []
  for (let i = 0; i < 12; i += 1) {
    const job = fakeJob({ threadId: 'thread_retain', command: `npm test ${i}` })
    ids.push(job.job.id)
    job.close(0)
  }
  try {
    const finished = () => listBackgroundCommands({ includeFinished: true })
      .filter((row) => row.threadId === 'thread_retain' && row.status !== 'running').map((row) => row.id)
    assert.deepEqual(finished().sort(), [...ids].sort())
    assert.ok(listBackgroundCommands({ includeFinished: true }).some((row) => row.id === other.job.id))
    const listed = JSON.parse((await executeTool(root, 'list_background_commands', { include_finished: true }, { threadId: 'thread_retain', mode: 'execute' })).result)
    const modelFinished = listed.jobs.filter((row) => row.threadId === 'thread_retain' && row.status !== 'running').map((row) => row.id)
    assert.deepEqual(modelFinished.sort(), ids.slice(2).sort())
    assert.ok(listed.jobs.some((row) => row.id === running.job.id && row.status === 'running'))
    running.close(0)
    assert.deepEqual(finished().sort(), [...ids, running.job.id].sort(), 'the job that just stopped joins the rest')
  } finally { running.close(0) }
})

test('a job the agent saw start is reported to its thread when it ends on its own, once', () => {
  const reported = fakeJob({ threadId: 'thread_notice', command: 'npm test' })
  markBackgroundJobStarted(reported.job.id)
  const quickExit = fakeJob({ threadId: 'thread_notice', command: 'echo hi' })
  const stopped = fakeJob({ threadId: 'thread_notice', command: 'npm run dev' })
  markBackgroundJobStarted(stopped.job.id)
  reported.close(2)
  quickExit.close(0)
  // A job stopped through ADDOM is not news to report (a fake process cannot really be stopped).
  stopped.job.stopRequested = true
  stopped.close(0)
  const notices = takeBackgroundJobNotices('thread_notice')
  assert.deepEqual(notices.map((notice) => [notice.id, notice.command, notice.exitCode]), [[reported.job.id, 'npm test', 2]])
  assert.deepEqual(takeBackgroundJobNotices('thread_notice'), [])
})

test('job-end notices go after tool results, or just before the request at the start of a turn', () => {
  const notice = { id: 'bg-1-9', command: 'npm test', exitCode: 1, signal: null }
  const take = () => [notice]
  const start = [{ role: 'system', content: 's' }, { role: 'user', content: 'old' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'next request' }]
  assert.equal(drainBackgroundJobNoticesIntoHistory(start, { threadId: 't', turnId: 'turn_1', turnStart: true, take }).length, 1)
  assert.deepEqual(start.map((row) => row.role), ['system', 'user', 'assistant', 'user', 'user'])
  assert.equal(start[4].content, 'next request')
  assert.match(start[3].content, /^\[ADDOM notice, not a message from the user[^\n]*\n- Job bg-1-9 \(npm test\) exited with code 1\.\n.*job_id/)
  assert.deepEqual(start[3].addomHistory, { kind: 'application_notice', backgroundJobIds: [notice.id], turnId: 'turn_1' })

  const midTurn = [{ role: 'user', content: 'go' }, { role: 'assistant', content: '' }, { role: 'tool', content: 'r' }]
  drainBackgroundJobNoticesIntoHistory(midTurn, { threadId: 't', take })
  assert.deepEqual(midTurn.map((row) => row.role), ['user', 'assistant', 'tool', 'user'])

  // The notice never reads as the user's request: a later turn start still finds the real one.
  assert.equal(isTurnUserMessageContent(start[3].content), true)
  const again = [...start]
  drainBackgroundJobNoticesIntoHistory(again, { threadId: 't', turnStart: true, take })
  assert.deepEqual(again.map((row) => row.content).slice(-1), ['next request'])

  // Mid-turn, a notice waits for tool results even on the first round.
  const pending = [{ role: 'user', content: 'go' }, { role: 'assistant', content: '' }, { role: 'tool', content: 'r' }]
  drainBackgroundJobNoticesIntoHistory(pending, { threadId: 't', turnStart: false, take })
  assert.equal(pending[3].role, 'user')

  // After a plain assistant reply there is no safe place yet: the notices stay queued.
  let taken = false
  const idle = [{ role: 'user', content: 'go' }, { role: 'assistant', content: 'done' }]
  drainBackgroundJobNoticesIntoHistory(idle, { threadId: 't', take: () => { taken = true; return [notice] } })
  assert.equal(taken, false)
  assert.equal(idle.length, 2)
})

test('a compaction summary keeps the thread background jobs, so their ids survive', async () => {
  const { formatThreadBackgroundJobsForCompaction } = await import('../../src/main/chat/background-job-notices.mjs')
  const list = () => [
    { id: 'bg-1-31', threadId: 'thread_c', status: 'running', command: 'npm run dev' },
    { id: 'bg-1-32', threadId: 'thread_c', status: 'exited', exitCode: 1, command: 'npm test' },
    { id: 'bg-1-33', threadId: 'thread_other', status: 'running', command: 'hugo server' },
  ]
  const section = formatThreadBackgroundJobsForCompaction('thread_c', { list })
  assert.match(section, /^background_jobs/)
  const stamped = formatThreadBackgroundJobsForCompaction('thread_c', { list, now: () => Date.UTC(2026, 9, 11, 12) })
  assert.match(stamped, /as ADDOM saw them at 2026-10-11T12:00:00\.000Z; this may be out of date, so call list_background_commands/)
  assert.match(section, /- bg-1-31: running \(npm run dev\)/)
  assert.match(section, /- bg-1-32: exited with code 1 \(npm test\)/)
  assert.doesNotMatch(section, /hugo/)
  assert.equal(formatThreadBackgroundJobsForCompaction('thread_none', { list }), '')
})

test('a deleted thread drops its undelivered job-end notices', () => {
  const job = fakeJob({ threadId: 'thread_gone', command: 'npm test' })
  markBackgroundJobStarted(job.job.id)
  job.close(1)
  clearBackgroundJobNotices('thread_gone')
  assert.deepEqual(takeBackgroundJobNotices('thread_gone'), [])
})

test('a shell that exited while its output is still open stays running until the output closes', () => {
  const job = fakeJob({ threadId: 'thread_daemon', command: 'npm run serve' })
  job.child.exitCode = 0
  const running = () => listBackgroundCommands().some((row) => row.id === job.job.id)
  assert.equal(running(), true)
  job.close(0)
  assert.equal(running(), false)
})

test('a stop that is refused still lets the job report its end later', async () => {
  const job = fakeJob({ threadId: 'thread_refused', command: 'npm run watch' })
  markBackgroundJobStarted(job.job.id)
  job.job.recovered = true
  job.job.identityVerified = false
  await assert.rejects(stopBackgroundCommand(job.job.id), /process ownership cannot be verified/)
  assert.notEqual(job.job.stopRequested, true)
  job.close(3)
  assert.deepEqual(takeBackgroundJobNotices('thread_refused').map((notice) => notice.exitCode), [3])
})

test('a job that exits on its own while a stop fails reports its own end, once', { skip: process.platform !== 'win32' }, async () => {
  const job = fakeJob({ threadId: 'thread_stop_race', command: 'npm run watch' })
  markBackgroundJobStarted(job.job.id)
  // The job ends by itself just as the stop starts; with no process identity the stop fails.
  let requested = false
  Object.defineProperty(job.job, 'stopRequested', {
    configurable: true,
    enumerable: true,
    get: () => requested,
    set: (value) => { requested = value; if (value) queueMicrotask(() => job.close(3)) },
  })
  const result = await stopBackgroundCommand(job.job.id)
  assert.equal(result.stopped, false)
  assert.equal(result.job.status, 'exited')
  assert.equal(result.job.exitCode, 3)
  assert.deepEqual(takeBackgroundJobNotices('thread_stop_race').map((notice) => notice.exitCode), [3])
})

// Last in this file: it fills the registry up to the overall cap.
test('finished jobs across many threads stay within the overall cap, and running jobs are kept', () => {
  const running = fakeJob({ threadId: 'thread_cap_running' })
  for (let i = 0; i < 205; i += 1) fakeJob({ threadId: `thread_cap_${i}`, command: `job ${i}` }).close(0)
  try {
    const rows = listBackgroundCommands({ includeFinished: true })
    assert.ok(rows.length <= 200, `kept ${rows.length} jobs`)
    assert.ok(rows.some((row) => row.id === running.job.id && row.status === 'running'))
    assert.ok(rows.some((row) => row.command === 'job 204'))
    assert.ok(!rows.some((row) => row.command === 'job 0'))
  } finally { running.close(0) }
})
