import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-command-wake-'))
process.env.ADDOM_USER_DATA_PATH = path.join(fixture, 'profile')
const projectRoot = path.join(fixture, 'project')
fs.mkdirSync(projectRoot, { recursive: true })

const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, createThread } = await import('../../src/main/workspace/workspace-store.mjs')
const { runCommand } = await import('../../src/main/tools/command-tools-runner.mjs')
const {
  appendBackgroundJobOutput,
  clearProjectBackgroundJobNotices,
  detachDeletedThreadBackgroundJobs,
  markBackgroundJobStarted,
  onWakeBackgroundCommandsChange,
  registerBackgroundJob,
  runningWakeBackgroundCommandCount,
  stopThreadWakeBackgroundCommands,
  takeBackgroundJobNotices,
  waitForBackgroundCommand,
  wakeBackgroundCommandSnapshot,
} = await import('../../src/main/tools/command-tools-background.mjs')
const { listProjectBackgroundCommands } = await import('../../src/main/tools/background-command-model-tools.mjs')
const { validateToolInput } = await import('../../src/main/tools/tool-input-validator.mjs')
const { lintToolCall, TOOL_CALL_LINT_CODES } = await import('../../src/main/chat/tool-call-linter.mjs')
const { extractRunCommandMeta, toToolEventInput } = await import('../../src/main/chat/tool-event-mapper.mjs')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const {
  deliverBackgroundJobNotices,
  renderRunningWakeBackgroundCommands,
  wakeBackgroundCommandsSource,
} = await import('../../src/main/chat/background-job-notices.mjs')
const { registerBackgroundJobTimeline } = await import('../../src/main/chat/background-job-timeline.mjs')
const { registerChatTurnMessageHandlers } = await import('../../src/main/chat/chat-turn-message-handler.mjs')

const { project } = registerProject(projectRoot)

after(async () => {
  await closeViteSsrLoader()
  closeDb()
  fs.rmSync(fixture, { recursive: true, force: true })
})

function makeSyntheticChild() {
  const child = new EventEmitter()
  child.pid = 0
  child.exitCode = null
  return child
}

async function waitUntil(predicate, timeoutMs = 8000, stepMs = 40) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return false
}

test('runCommand with wake_on_exit returns inline for quick commands without firing wake notices', async () => {
  const { thread } = createThread(project.id, 'Quick wake command')
  const events = []
  const unsubscribe = registerBackgroundJobTimeline({
    send: (channel, payload) => events.push({ channel, payload }),
  })
  try {
    const out = await runCommand(projectRoot, {
      command: 'echo fast-ok',
      shell: process.platform === 'win32' ? 'cmd' : 'sh',
      wake_on_exit: true,
    }, { threadId: thread.id })
    assert.match(out, /fast-ok/)
    assert.equal(runningWakeBackgroundCommandCount(thread.id), 0)
    assert.deepEqual(takeBackgroundJobNotices(thread.id), [])
    assert.equal(events.filter((entry) => entry.payload?.threadId === thread.id && entry.channel === 'chat:background-job-ended').length, 0)
  } finally {
    unsubscribe()
  }
})

test('runCommand with wake_on_exit detaches long commands, emits running counts, and queues a wake notice on exit', async () => {
  const { thread } = createThread(project.id, 'Long wake command')
  const events = []
  const unsubscribe = registerBackgroundJobTimeline({
    send: (channel, payload) => events.push({ channel, payload }),
  })
  try {
    const out = await runCommand(projectRoot, {
      command: 'node -e "setTimeout(() => { console.log(\'suite-complete\'); process.exit(0) }, 1900)"',
      wake_on_exit: true,
    }, { threadId: thread.id })
    assert.match(out, /Background command started \[job bg-/)
    assert.match(out, /ADDOM will notify you when it finishes/)
    assert.equal(runningWakeBackgroundCommandCount(thread.id), 1)
    assert.ok(events.some((entry) => entry.channel === 'chat:background-commands-running' && entry.payload?.threadId === thread.id && entry.payload?.count === 1))

    const finished = await waitUntil(() => events.some((entry) => (
      entry.channel === 'chat:background-job-ended'
      && entry.payload?.threadId === thread.id
      && entry.payload?.notice?.wakeOnExit === true
    )), 10000)
    assert.equal(finished, true, 'wake command should emit chat:background-job-ended when the process exits')
    assert.equal(runningWakeBackgroundCommandCount(thread.id), 0)
    assert.ok(events.some((entry) => entry.channel === 'chat:background-commands-running' && entry.payload?.threadId === thread.id && entry.payload?.count === 0))

    const ended = events.find((entry) => entry.channel === 'chat:background-job-ended' && entry.payload?.threadId === thread.id)
    assert.equal(ended.payload.notice.wakeOnExit, true)
    assert.equal(ended.payload.notice.exitCode, 0)
    assert.match(ended.payload.content, /suite-complete/)
    assert.equal(takeBackgroundJobNotices(thread.id).length, 1)
  } finally {
    unsubscribe()
  }
})

test('plain background jobs without wake_on_exit do not count as wake commands or set wakeOnExit on notices', () => {
  const { thread } = createThread(project.id, 'Plain background server')
  const events = []
  const unsubscribe = registerBackgroundJobTimeline({
    send: (channel, payload) => events.push({ channel, payload }),
  })
  try {
    const child = makeSyntheticChild()
    const job = registerBackgroundJob({
      child, projectRoot, threadId: thread.id, command: 'npm run dev', shell: 'auto', wakeOnExit: false,
    })
    markBackgroundJobStarted(job.id)
    assert.equal(runningWakeBackgroundCommandCount(thread.id), 0)
    assert.equal(wakeBackgroundCommandSnapshot().running.some((row) => row.threadId === thread.id), false)
    assert.equal(events.filter((entry) => entry.channel === 'chat:background-commands-running' && entry.payload?.threadId === thread.id).length, 0)
    child.exitCode = 0
    child.emit('close', 0, null)
    const notices = takeBackgroundJobNotices(thread.id)
    assert.equal(notices.length, 1)
    assert.equal(notices[0].wakeOnExit, undefined)
  } finally {
    unsubscribe()
  }
})

test('mid-turn delivery broadcasts delivered: true for wake commands so a turn never double-wakes', async () => {
  const { thread } = createThread(project.id, 'Mid-turn delivery')
  const events = []
  const unsubscribe = registerBackgroundJobTimeline({
    send: (channel, payload) => events.push({ channel, payload }),
  })
  try {
    const child = makeSyntheticChild()
    const job = registerBackgroundJob({
      child, projectRoot, threadId: thread.id, command: 'npm test', shell: 'auto', wakeOnExit: true,
    })
    markBackgroundJobStarted(job.id)
    appendBackgroundJobOutput(job.id, 'stderr', 'Assertion failed\n')
    child.exitCode = 1
    child.emit('close', 1, null)

    assert.ok(wakeBackgroundCommandSnapshot().finished.some((row) => row.threadId === thread.id && row.id === job.id))

    const history = [
      { role: 'user', content: 'Run the test suite.' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'c1' }] },
      { role: 'tool', toolCallId: 'c1', content: 'started' },
    ]
    const delivered = await deliverBackgroundJobNotices(history, { threadId: thread.id, turnId: 'turn_1' })
    assert.equal(delivered.length, 1)
    assert.equal(delivered[0].wakeOnExit, true)
    assert.match(history.at(-1).content, /Assertion failed/)

    const deliveredEvent = events.find((entry) => (
      entry.channel === 'chat:background-job-ended'
      && entry.payload?.threadId === thread.id
      && entry.payload?.notice?.id === job.id
      && entry.payload?.notice?.delivered === true
    ))
    assert.ok(deliveredEvent, 'deliverBackgroundJobNotices must notify renderer with delivered: true')
    assert.equal(deliveredEvent.payload.notice.wakeOnExit, true)
    assert.equal(deliveredEvent.payload.notice.outputTail, undefined)
  } finally {
    unsubscribe()
  }
})

test('stopThreadWakeBackgroundCommands stops only wakeOnExit jobs of that thread without queueing wake notices', async () => {
  const { thread } = createThread(project.id, 'Stop wake command')
  const { thread: otherThread } = createThread(project.id, 'Other thread wake command')
  const events = []
  const unsubscribe = registerBackgroundJobTimeline({
    send: (channel, payload) => events.push({ channel, payload }),
  })
  const plainChild = makeSyntheticChild()
  const otherChild = makeSyntheticChild()
  try {
    await runCommand(projectRoot, {
      command: 'node -e "setTimeout(() => {}, 20000)"',
      wake_on_exit: true,
    }, { threadId: thread.id })
    const plainJob = registerBackgroundJob({
      child: plainChild, projectRoot, threadId: thread.id, command: 'npm run dev', shell: 'auto', wakeOnExit: false,
    })
    markBackgroundJobStarted(plainJob.id)
    const otherJob = registerBackgroundJob({
      child: otherChild, projectRoot, threadId: otherThread.id, command: 'npm run build', shell: 'auto', wakeOnExit: true,
    })
    markBackgroundJobStarted(otherJob.id)

    assert.equal(runningWakeBackgroundCommandCount(thread.id), 1)
    assert.equal(runningWakeBackgroundCommandCount(otherThread.id), 1)

    const result = await stopThreadWakeBackgroundCommands(thread.id, { reason: 'Stopped by user.' })
    assert.equal(result.requested, 1)
    assert.equal(result.stopped, 1)
    assert.equal(runningWakeBackgroundCommandCount(thread.id), 0)
    assert.equal(runningWakeBackgroundCommandCount(otherThread.id), 1)
    assert.deepEqual(takeBackgroundJobNotices(thread.id), [])
    assert.equal(events.some((entry) => entry.channel === 'chat:background-job-ended' && entry.payload?.threadId === thread.id), false)
  } finally {
    plainChild.exitCode = 0
    plainChild.emit('close', 0, null)
    otherChild.exitCode = 0
    otherChild.emit('close', 0, null)
    takeBackgroundJobNotices(thread.id)
    takeBackgroundJobNotices(otherThread.id)
    unsubscribe()
  }
})

test('listProjectBackgroundCommands with wait: true waits for settlement, timeouts, and aborts cleanly', async () => {
  const { thread } = createThread(project.id, 'Wait command')
  const child = makeSyntheticChild()
  const job = registerBackgroundJob({
    child, projectRoot, threadId: thread.id, command: 'npm run verify', shell: 'auto', wakeOnExit: true,
  })
  markBackgroundJobStarted(job.id)
  appendBackgroundJobOutput(job.id, 'stdout', 'All 12 tests passed.\n')

  // Abort cancels the wait immediately without stopping the job.
  const controller = new AbortController()
  const abortedWait = waitForBackgroundCommand({ jobId: job.id, threadId: thread.id, projectRoot, timeoutMs: 60_000, signal: controller.signal })
  controller.abort()
  assert.equal((await abortedWait).outcome, 'stopped')

  // Short timeout reports timed_out while still running.
  const timedOut = await waitForBackgroundCommand({ jobId: job.id, threadId: thread.id, projectRoot, timeoutMs: 1_000 })
  assert.equal(timedOut.outcome, 'timed_out')
  assert.equal(timedOut.running, 1)

  // Waiting via model tool returns settled output as soon as the job exits.
  const waitPromise = listProjectBackgroundCommands(projectRoot, { job_id: job.id, wait: true, wait_seconds: 10 }, { threadId: thread.id })
  setTimeout(() => {
    child.exitCode = 0
    child.emit('close', 0, null)
  }, 50)
  const payload = JSON.parse(await waitPromise)
  assert.equal(payload.waited, true)
  assert.equal(payload.outcome, 'settled')
  assert.equal(payload.job.status, 'exited')
  assert.equal(payload.job.wakeOnExit, true)
  assert.equal(payload.outputIsUntrustedData, true)
  assert.match(payload.output, /All 12 tests passed/)

  // Waiting without job_id when no wake commands run returns none_running immediately.
  const emptyPayload = JSON.parse(await listProjectBackgroundCommands(projectRoot, { wait: true }, { threadId: thread.id }))
  assert.equal(emptyPayload.waited, true)
  assert.equal(emptyPayload.outcome, 'none_running')
  assert.deepEqual(emptyPayload.jobs, [])
  takeBackgroundJobNotices(thread.id)
})

test('Turn State source, tool input validator, linter, event mapper, and snapshot IPC handle wake commands', async () => {
  assert.equal(renderRunningWakeBackgroundCommands(0), '')
  assert.match(renderRunningWakeBackgroundCommands(2), /Background commands still running in this chat \(wake on exit\): 2/)
  assert.equal(wakeBackgroundCommandsSource({ threadId: 't1', mode: 'plan', runningCount: () => 2 }), null)
  const execSource = wakeBackgroundCommandsSource({ threadId: 't1', mode: 'execute', runningCount: () => 1 })
  assert.match(execSource(), /wake on exit\): 1/)

  const validRun = validateToolInput('run_command', { command: 'npm test', wake_on_exit: true })
  assert.equal(validRun.success, true)
  assert.equal(validRun.value.wake_on_exit, true)

  const clampedWait = validateToolInput('list_background_commands', { wait: true, wait_seconds: 9999 })
  assert.equal(clampedWait.success, true)
  assert.equal(clampedWait.value.wait_seconds, 600)

  const linted = lintToolCall({ toolName: 'run_command', toolInput: { command: 'npm run dev', wake_on_exit: true } })
  assert.notEqual(linted.lintCode, TOOL_CALL_LINT_CODES.RUN_COMMAND_LONG_RUNNING_FOREGROUND)

  const mapped = toToolEventInput('run_command', { command: 'npm test', wake_on_exit: true }, projectRoot)
  assert.equal(mapped.wake_on_exit, true)
  assert.equal(mapped.background, true)

  // Verify IPC handler exposes runningCommands/finishedCommands and stopWakeBackgroundCommands.
  const handlers = new Map()
  registerChatTurnMessageHandlers({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    runRegistry: { select: () => [] },
    queueFile: { read: () => ({}), write: () => ({ saved: true }) },
  })
  assert.equal(handlers.has('v1:chat:backgroundHelperSnapshot'), true)
  assert.equal(handlers.has('v1:chat:stopWakeBackgroundCommands'), true)
  const snapRes = await handlers.get('v1:chat:backgroundHelperSnapshot')({}, {})
  assert.ok(Array.isArray(snapRes.runningCommands))
  assert.ok(Array.isArray(snapRes.finishedCommands))
})

test('renderer wake store, payload resolver, aux subscriptions, notice banner, and timeline marker handle wake commands', async () => {
  const { default: store, decideHelperWake } = await ssrLoadRendererModule('/store/useBackgroundHelperWakeStore.js')
  const {
    COMMAND_WAKE_TEXT,
    COMBINED_WAKE_TEXT,
    HELPER_WAKE_TEXT,
    resolveWakeTurnPayload,
  } = await ssrLoadRendererModule('/components/chat/use-background-helper-wake.mjs')
  const { default: ChatHelperWakeNotice } = await ssrLoadRendererModule('/components/chat/ChatHelperWakeNotice.jsx')
  const { default: UserActionMarker } = await ssrLoadRendererModule('/components/chat/UserActionMarker.jsx')
  const { registerChatEventBridgeAuxSubscriptions } = await ssrLoadRendererModule('/components/chat/chat-event-bridge-aux-subscriptions.mjs')

  const wake = store.getState()
  const renderNotice = (props) => {
    // Zustand's React SSR hook reads getInitialState(); mirror live threads for static markup checks.
    store.getInitialState().threads = store.getState().threads
    return renderToStaticMarkup(React.createElement(ChatHelperWakeNotice, props))
  }
  const tid = 'thread_ui_cmd'

  // 1. Running banner renders when idle and hides while streaming.
  wake.setRunningCommands(tid, 1)
  const runningHtml = renderNotice({ threadId: tid, isStreaming: false })
  assert.match(runningHtml, /data-ui="chat-command-running"/)
  assert.match(runningHtml, /data-ui="chat-command-stop"/)
  assert.match(runningHtml, /Background command is running/)
  assert.equal(renderNotice({ threadId: tid, isStreaming: true }), '')

  // 2. Command-only wake resolves COMMAND_WAKE_TEXT + command_finished timelineAction.
  wake.setRunningCommands(tid, 0)
  wake.commandFinished(tid, 'bg-1')
  assert.equal(decideHelperWake({ thread: wake.getThread(tid) }).wake, true)
  assert.deepEqual(resolveWakeTurnPayload(wake.getThread(tid)), { text: COMMAND_WAKE_TEXT, timelineAction: 'command_finished' })

  // 3. Mixed helper + command wake resolves COMBINED_WAKE_TEXT + helpers_finished.
  wake.helperFinished(tid, 'run-1')
  assert.deepEqual(resolveWakeTurnPayload(wake.getThread(tid)), { text: COMBINED_WAKE_TEXT, timelineAction: 'helpers_finished' })

  // 4. Mid-turn delivered command does not wake when turn completes.
  const midTid = 'thread_ui_mid'
  wake.turnStarted(midTid, 'turn_mid')
  wake.commandFinished(midTid, 'bg-mid')
  wake.commandDelivered(midTid, 'bg-mid')
  wake.turnEnded(midTid, 'completed', 'turn_mid')
  assert.equal(decideHelperWake({ thread: wake.getThread(midTid) }).wake, false)
  assert.deepEqual(wake.getThread(midTid).pending, [])

  // 5. Held command-only wake shows command-specific copy; a turn ADDOM starts itself has no user row.
  const holdTid = 'thread_ui_hold'
  wake.turnStarted(holdTid, 'turn_hold')
  wake.turnEnded(holdTid, 'stopped', 'turn_hold')
  wake.commandFinished(holdTid, 'bg-hold')
  const holdHtml = renderNotice({ threadId: holdTid, isStreaming: false })
  assert.match(holdHtml, /data-ui="chat-helper-wake-notice"/)
  assert.match(holdHtml, /A background command finished/)
  assert.match(holdHtml, />Use the result</)
  // One waiting command is named; two share a sentence and a plural button.
  const namedTid = 'thread_ui_named'
  wake.turnStarted(namedTid, 'turn_named')
  wake.turnEnded(namedTid, 'stopped', 'turn_named')
  wake.commandFinished(namedTid, 'bg-named', 'npm run build')
  const namedHtml = renderNotice({ threadId: namedTid, isStreaming: false })
  assert.match(namedHtml, /<code[^>]*>npm run build<\/code> finished after you stopped the turn\./)
  wake.commandFinished(namedTid, 'bg-second', 'npm test')
  const twoHtml = renderNotice({ threadId: namedTid, isStreaming: false })
  assert.doesNotMatch(twoHtml, /npm run build/)
  assert.match(twoHtml, />Use the results</)
  assert.match(twoHtml, /Background commands finished\. Their results are waiting/)
  assert.equal(renderToStaticMarkup(React.createElement(UserActionMarker, { action: 'command_finished' })), '')

  // 6. Helper-only still resolves HELPER_WAKE_TEXT.
  assert.deepEqual(resolveWakeTurnPayload({ pending: ['h1'], pendingKinds: { h1: 'helper' } }), {
    text: HELPER_WAKE_TEXT, timelineAction: 'helpers_finished',
  })

  // 7. Aux subscriptions hydrate snapshot and route wakeOnExit delivered vs finished events.
  const subs = new Map()
  const recordedEnds = []
  const chatApi = {
    onBackgroundJobEnded: (cb) => { subs.set('ended', cb); return () => {} },
    onBackgroundHelpersRunning: (cb) => { subs.set('helpersRunning', cb); return () => {} },
    onBackgroundCommandsRunning: (cb) => { subs.set('commandsRunning', cb); return () => {} },
    getBackgroundHelperSnapshot: async () => ({
      running: [], finished: [],
      runningCommands: [{ threadId: 'snap_t', count: 2 }],
      finishedCommands: [{ threadId: 'snap_t', id: 'bg-snap' }],
    }),
    onMemoryInjected: () => () => {},
    onCostEstimate: () => () => {},
    onPromptComposition: () => () => {},
    onUsage: () => () => {},
    onRuntimeDiagnostics: () => () => {},
    onFileChange: () => () => {},
    onArtifactTracking: () => () => {},
    onWriteConflict: () => () => {},
    onMemoryCompressed: () => () => {},
    onContextCompacted: () => () => {},
    onApprovalCountdown: () => () => {},
    onApprovalTimeout: () => () => {},
    onCompressionState: () => () => {},
    onComplianceEvent: () => () => {},
    onNotice: () => () => {},
  }
  const cleanup = registerChatEventBridgeAuxSubscriptions({
    safeSub: (fn, cb) => fn(cb),
    chatApi,
    useChatStore: { getState: () => ({ recordBackgroundJobEnd: (payload) => recordedEnds.push(payload) }) },
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(wake.getThread('snap_t').runningCommands, 2)
  assert.deepEqual(wake.getThread('snap_t').pending, ['bg-snap'])
  assert.equal(wake.getThread('snap_t').pendingKinds['bg-snap'], 'command')

  subs.get('commandsRunning')({ threadId: 'snap_t', count: 0 })
  assert.equal(wake.getThread('snap_t').runningCommands, 0)

  subs.get('ended')({ threadId: 'snap_t', notice: { id: 'bg-snap', wakeOnExit: true, delivered: true } })
  assert.deepEqual(wake.getThread('snap_t').pending, [])
  assert.equal(recordedEnds.length, 0, 'delivered: true notification should not duplicate timeline end record')

  subs.get('ended')({ threadId: 'snap_t', notice: { id: 'bg-new', wakeOnExit: true } })
  assert.deepEqual(wake.getThread('snap_t').pending, ['bg-new'])
  assert.equal(recordedEnds.length, 1)
  cleanup()
})

test('Batch 1 hardening: approval policy, extractRunCommandMeta, followsToolResults, mode gating, cleanup, and snapshot races', async () => {
  // 1. wake_on_exit: true marks command policy as longRunning (background) even when background is omitted.
  const policy = await buildApprovalPolicyForTool({
    toolName: 'run_command',
    toolInput: { command: 'npm test', wake_on_exit: true },
    projectFolder: projectRoot,
    permissionMode: 'ask',
  })
  assert.equal(policy.longRunning, true)

  // 2. extractRunCommandMeta does not report exitCode 0 for a still-running wake_on_exit command.
  const startedMeta = extractRunCommandMeta(
    'Background command started [job bg-1] (pwsh, pid 123). ADDOM will notify you when it finishes.',
    { command: 'npm test', wake_on_exit: true },
    false,
  )
  assert.equal(startedMeta.background, true)
  assert.equal(startedMeta.exitCode, null)
  const quickExitMeta = extractRunCommandMeta(
    'Background command completed quickly (pwsh), exit code 0. It is not running in the background.\n\nhi',
    { command: 'echo hi', wake_on_exit: true },
    false,
  )
  assert.equal(quickExitMeta.exitCode, 0)

  // 3. list_background_commands wait: true is refused outside Execute mode.
  await assert.rejects(
    () => listProjectBackgroundCommands(projectRoot, { wait: true }, { threadId: 't_plan', mode: 'plan' }),
    /Execute mode/,
  )

  // 4. deliverBackgroundJobNotices delivers behind 2+ user messages after tool results (followsToolResults).
  const { thread: followThread } = createThread(project.id, 'Follows tool results')
  const followChild = makeSyntheticChild()
  const followJob = registerBackgroundJob({
    child: followChild, projectRoot, threadId: followThread.id, command: 'npm test', shell: 'auto', wakeOnExit: true,
  })
  assert.equal(markBackgroundJobStarted(followJob.id), true)
  followChild.exitCode = 0
  followChild.emit('close', 0, null)
  const history = [
    { role: 'user', content: 'Run tests' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'c1' }] },
    { role: 'tool', toolCallId: 'c1', content: 'done' },
    { role: 'user', content: 'steering 1' },
    { role: 'user', content: 'steering 2' },
  ]
  const delivered = await deliverBackgroundJobNotices(history, { threadId: followThread.id, turnId: 'turn_f' })
  assert.equal(delivered.length, 1)

  // 5. markBackgroundJobStarted refuses an already-stopped job.
  const stoppedChild = makeSyntheticChild()
  const stoppedJob = registerBackgroundJob({
    child: stoppedChild, projectRoot, threadId: followThread.id, command: 'sleep 10', shell: 'auto', wakeOnExit: true,
  })
  stoppedJob.stopRequested = true
  assert.equal(markBackgroundJobStarted(stoppedJob.id), false)
  stoppedChild.exitCode = 1
  stoppedChild.emit('close', 1, null)

  // 6. detachDeletedThreadBackgroundJobs detaches unstoppable running jobs and clears running count.
  const { thread: delThread } = createThread(project.id, 'Delete unstoppable')
  const delChild = makeSyntheticChild()
  const delJob = registerBackgroundJob({
    child: delChild, projectRoot, threadId: delThread.id, command: 'npm test', shell: 'auto', wakeOnExit: true,
  })
  markBackgroundJobStarted(delJob.id)
  assert.equal(runningWakeBackgroundCommandCount(delThread.id), 1)
  detachDeletedThreadBackgroundJobs(delThread.id)
  assert.equal(runningWakeBackgroundCommandCount(delThread.id), 0)
  delChild.exitCode = 0
  delChild.emit('close', 0, null)
  assert.deepEqual(takeBackgroundJobNotices(delThread.id), [])

  // 7. clearProjectBackgroundJobNotices removes queued notices belonging to a removed project.
  const { thread: projThread } = createThread(project.id, 'Project cleanup')
  const projChild = makeSyntheticChild()
  const projJob = registerBackgroundJob({
    child: projChild, projectRoot, threadId: projThread.id, command: 'npm test', shell: 'auto', wakeOnExit: true,
  })
  markBackgroundJobStarted(projJob.id)
  projChild.exitCode = 0
  projChild.emit('close', 0, null)
  assert.equal(wakeBackgroundCommandSnapshot().finished.some((row) => row.id === projJob.id), true)
  clearProjectBackgroundJobNotices(projectRoot)
  assert.equal(wakeBackgroundCommandSnapshot().finished.some((row) => row.id === projJob.id), false)

  // 8. stopThreadWakeBackgroundCommands re-emits count: 0 even when no wake jobs are running.
  const countEvents = []
  const unCount = onWakeBackgroundCommandsChange((tid, count) => countEvents.push({ tid, count }))
  try {
    await stopThreadWakeBackgroundCommands('thread_already_idle')
    assert.deepEqual(countEvents, [{ tid: 'thread_already_idle', count: 0 }])
  } finally {
    unCount()
  }

  // 9. Renderer: commandDelivered preserves kind across failed turn, coexist running+hold banner, and snapshot race guard.
  const { default: store } = await ssrLoadRendererModule('/store/useBackgroundHelperWakeStore.js')
  const { resolveWakeTurnPayload, COMMAND_WAKE_TEXT } = await ssrLoadRendererModule('/components/chat/use-background-helper-wake.mjs')
  const { default: ChatHelperWakeNotice } = await ssrLoadRendererModule('/components/chat/ChatHelperWakeNotice.jsx')
  const { registerChatEventBridgeAuxSubscriptions } = await ssrLoadRendererModule('/components/chat/chat-event-bridge-aux-subscriptions.mjs')

  const wake = store.getState()
  const retryTid = 'thread_retry_kind'
  wake.turnStarted(retryTid, 'turn_r')
  wake.commandDelivered(retryTid, 'bg-reload')
  wake.turnEnded(retryTid, 'failed', 'turn_r')
  assert.deepEqual(resolveWakeTurnPayload(wake.getThread(retryTid)), { text: COMMAND_WAKE_TEXT, timelineAction: 'command_finished' })

  wake.setRunningCommands(retryTid, 1)
  store.getInitialState().threads = store.getState().threads
  const bothHtml = renderToStaticMarkup(React.createElement(ChatHelperWakeNotice, { threadId: retryTid, isStreaming: false }))
  assert.match(bothHtml, /data-ui="chat-command-running"/)
  assert.match(bothHtml, /Automatic continuation is paused/)
  assert.match(bothHtml, /data-ui="chat-helper-wake-notice"/)
  assert.match(bothHtml, /data-ui="chat-helper-wake-continue"/)

  let resolveSnap
  const subs = new Map()
  const cleanup = registerChatEventBridgeAuxSubscriptions({
    safeSub: (fn, cb) => fn(cb),
    chatApi: {
      onBackgroundJobEnded: (cb) => { subs.set('ended', cb); return () => {} },
      onBackgroundHelpersRunning: () => () => {},
      onBackgroundCommandsRunning: (cb) => { subs.set('commandsRunning', cb); return () => {} },
      getBackgroundHelperSnapshot: () => new Promise((resolve) => { resolveSnap = resolve }),
      onMemoryInjected: () => () => {},
      onCostEstimate: () => () => {},
      onPromptComposition: () => () => {},
      onUsage: () => () => {},
      onRuntimeDiagnostics: () => () => {},
      onFileChange: () => () => {},
      onArtifactTracking: () => () => {},
      onWriteConflict: () => () => {},
      onMemoryCompressed: () => () => {},
      onContextCompacted: () => () => {},
      onApprovalCountdown: () => () => {},
      onApprovalTimeout: () => () => {},
      onCompressionState: () => () => {},
      onComplianceEvent: () => () => {},
      onNotice: () => () => {},
    },
    useChatStore: { getState: () => ({ recordBackgroundJobEnd: () => {} }) },
  })
  // Live count 0 and delivered notice arrive BEFORE slow snapshot resolves.
  subs.get('commandsRunning')({ threadId: 'race_t', count: 0 })
  subs.get('ended')({ threadId: 'race_t', notice: { id: 'bg-race', wakeOnExit: true, delivered: true } })
  resolveSnap({
    running: [], finished: [],
    runningCommands: [{ threadId: 'race_t', count: 1 }],
    finishedCommands: [{ threadId: 'race_t', id: 'bg-race' }],
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(wake.getThread('race_t').runningCommands, 0, 'stale snapshot must not overwrite live runningCommands 0')
  assert.deepEqual(wake.getThread('race_t').pending, [], 'stale snapshot must not resurrect delivered job')
  cleanup()
})

// A server started with background can keep running after its turn ends, when its start has been
// compacted away. Execute's Turn State counts such jobs.
test('Turn State counts running long background commands in Execute and asks for their teardown', async () => {
  const { renderRunningLongBackgroundCommands, runningLongBackgroundCommandCount } = await import('../../src/main/chat/background-job-notices.mjs')
  const { createTurnStateRenderer } = await import('../../src/main/chat/turn-state-block.mjs')
  assert.equal(renderRunningLongBackgroundCommands(0), '')
  assert.match(renderRunningLongBackgroundCommands(2), /^Long-running background commands still running in this chat: 2\. When you finish testing with a temporary server or watcher, stop it with stop_background_command .*unless the user asked to keep it running\. Do not leave temporary servers running when your turn ends; name any you keep\.$/)
  // No wrap-up cue while testing is still under way.
  assert.doesNotMatch(renderRunningLongBackgroundCommands(2), /final answer/)
  for (const mode of ['plan', 'thinking']) {
    assert.equal(wakeBackgroundCommandsSource({ threadId: 't1', mode, runningCount: () => 1, longRunningCount: () => 2 }), null, mode)
  }
  assert.equal(wakeBackgroundCommandsSource({ threadId: 't1', mode: 'execute', runningCount: () => 0, longRunningCount: () => 0 })(), '')

  const { thread } = createThread(project.id, 'Long background commands')
  const { thread: otherThread } = createThread(project.id, 'Other chat')
  const children = [makeSyntheticChild(), makeSyntheticChild(), makeSyntheticChild()]
  const start = (child, threadId, command, wakeOnExit) => {
    const job = registerBackgroundJob({ child, projectRoot, threadId, command, shell: 'auto', wakeOnExit })
    markBackgroundJobStarted(job.id)
  }
  try {
    start(children[0], thread.id, 'node --watch src/server.mjs', false)
    start(children[1], otherThread.id, 'npm run dev', false)
    assert.equal(runningLongBackgroundCommandCount(thread.id), 1)
    const source = wakeBackgroundCommandsSource({ threadId: thread.id, mode: 'execute' })
    assert.equal(source(), renderRunningLongBackgroundCommands(1))

    // A wake command beside it: each line keeps its own count.
    start(children[2], thread.id, 'npm test', true)
    assert.equal(runningLongBackgroundCommandCount(thread.id), 1)
    assert.equal(source(), `${renderRunningWakeBackgroundCommands(1)}\n${renderRunningLongBackgroundCommands(1)}`)

    // The change key holds while the counts hold, so earlier Turn State copies stay cached.
    const render = createTurnStateRenderer(projectRoot, { threadId: thread.id, mode: 'execute', commands: source })
    const first = render()
    const key = render.lastChangeKey
    assert.match(first, /Long-running background commands still running in this chat: 1\./)
    assert.ok(key.includes('Long-running background commands still running in this chat: 1.'))
    assert.equal(render(), first)
    assert.equal(render.lastChangeKey, key)

    children[0].exitCode = 0
    children[0].emit('close', 0, null)
    assert.equal(runningLongBackgroundCommandCount(thread.id), 0)
    render()
    assert.notEqual(render.lastChangeKey, key)
    assert.doesNotMatch(render.lastChangeKey, /Long-running background commands/)
  } finally {
    for (const child of children) {
      if (child.exitCode === null) { child.exitCode = 0; child.emit('close', 0, null) }
    }
    takeBackgroundJobNotices(thread.id)
    takeBackgroundJobNotices(otherThread.id)
  }
})
