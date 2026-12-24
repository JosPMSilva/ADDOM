import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequestApprovalHandler, openApprovalRequestsFor } from '../../src/main/chat/approval-flow.mjs'
import { reattachLiveTurns } from '../../src/main/chat/chat-live-turn-reattach.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { createTurnLifecycle } from '../../src/main/chat/turn-lifecycle.mjs'
import { submitTurnUserMessage } from '../../src/main/chat/chat-turn-user-messages.mjs'
import { isAwaitingReattach, reattachLiveTurnsAfterLoad, threadHistoryLoaded } from '../../src/renderer/store/chat/live-turn-reattach.mjs'
import queueStore from '../../src/renderer/store/useTurnMessageQueueStore.js'

function createSender(id) {
  const sender = new EventEmitter()
  sender.id = id
  sender.sent = []
  sender.isDestroyed = () => false
  sender.send = (channel, payload) => sender.sent.push({ channel, payload })
  return sender
}

function createLiveRun(registry, sender, { threadId = 'thread', turnId = 'turn' } = {}) {
  const run = { loopKey: `${threadId}:${turnId}`, windowId: String(sender.id), threadId, turnId, abortController: new AbortController() }
  registry.register(run)
  const { sendTurnState } = createTurnLifecycle({ send: () => {}, persistTimelineEvent: () => {}, loop: run, threadId, turnId })
  return { run, sendTurnState }
}

const takeSent = (sender) => sender.sent.splice(0).map(({ channel, payload }) => [channel.replace(/^v\d+:/, ''), payload.state || payload.approvalId])

test('a reloaded window gets its waiting approvals and live turns first, then each turn state once its history is loaded', async () => {
  const ipcMain = new EventEmitter()
  const sender = createSender(7)
  const other = createSender(8)
  const registry = createChatRunRegistry({ appendEvent: () => {} })
  const { run, sendTurnState } = createLiveRun(registry, sender)
  createLiveRun(registry, other, { threadId: 'other-thread', turnId: 'other-turn' })
  sendTurnState('started', { providerId: 'openai', model: 'gpt-6-luna' })
  sendTurnState('waiting_for_approval', { status: 'waiting_for_approval', approvalId: 'a1' })
  await submitTurnUserMessage(run, { clientMessageId: 'm1', text: 'Use metric units' })

  const requestApproval = createRequestApprovalHandler({ ipcMainRef: ipcMain, recordDecisionFn: () => {} })
  const decision = requestApproval(sender, 'a1', 'run_command', { command: 'npm test' }, process.cwd(), null, run, () => {}, { threadId: 'thread', turnId: 'turn' })
  assert.equal(openApprovalRequestsFor('7').length, 1)
  assert.equal(openApprovalRequestsFor('8').length, 0)

  sender.sent.length = 0
  const result = reattachLiveTurns({ sender, runRegistry: registry })
  assert.deepEqual(result, { turns: [{ threadId: 'thread', turnId: 'turn', unreadMessages: [{ clientMessageId: 'm1', text: 'Use metric units' }] }], approvals: 1 })
  assert.deepEqual(takeSent(sender), [['tool:approval-request', 'a1']])
  assert.equal(reattachLiveTurns({ sender, runRegistry: registry, threadId: 'thread' }).approvals, 0)
  assert.deepEqual(takeSent(sender), [['chat:turn-state', 'started'], ['chat:turn-state', 'waiting_for_approval']])
  assert.equal(reattachLiveTurns({ sender, runRegistry: registry, threadId: 'other-thread' }).turns.length, 0, 'another window owns that turn')

  // Once answered, the approval is no longer sent again.
  ipcMain.emit('tool:approval-response:a1', { sender }, { decision: 'approved' })
  assert.equal((await decision).decision, 'approved')
  assert.equal(openApprovalRequestsFor('7').length, 0)
  assert.equal(reattachLiveTurns({ sender, runRegistry: registry }).approvals, 0)
  assert.equal(takeSent(sender).length, 0)
})

test('a finished or stopped turn is not sent again', () => {
  const sender = createSender(9)
  const registry = createChatRunRegistry({ appendEvent: () => {} })
  const finished = createLiveRun(registry, sender, { turnId: 'finished' })
  finished.sendTurnState('started')
  finished.sendTurnState('completed', { status: 'ok' })
  const stopped = createLiveRun(registry, sender, { threadId: 'thread-2', turnId: 'stopped' })
  stopped.sendTurnState('started')
  stopped.run.cancelled = true
  sender.sent.length = 0
  assert.deepEqual(reattachLiveTurns({ sender, runRegistry: registry }), { turns: [], approvals: 0 })
  assert.deepEqual(reattachLiveTurns({ sender, runRegistry: registry, threadId: 'thread' }), { turns: [], approvals: 0 })
  assert.deepEqual(sender.sent, [])
})

test('after a reload, unread messages go back to the card and the open thread reloads its history before its turn returns', async () => {
  queueStore.setState({ threads: { thread: { queued: [
    { id: 'm1', text: 'Use metric units', returned: true },
    { id: 'q2', text: 'Then update the docs' },
  ], inTurn: [], paused: true, pausedReason: 'restart', flushSeq: 0 } } })
  const calls = []
  const reloaded = []
  const chatApi = { reattachLiveTurns: async (payload) => {
    calls.push(payload)
    return payload.threadId ? { turns: [], approvals: 0 }
      : { turns: [{ threadId: 'thread', turnId: 'turn', unreadMessages: [{ clientMessageId: 'm1', text: 'Use metric units' }] }], approvals: 0 }
  } }
  // The thread opens while the turns are read: it is the one reloaded.
  let open = ''
  const result = await reattachLiveTurnsAfterLoad({ chatApi, queueStore, queueReady: async () => { open = 'thread' },
    getActiveThreadId: () => open, reloadTimeline: async (threadId) => { reloaded.push(threadId) } })
  assert.equal(result.turns.length, 1)
  const thread = queueStore.getState().getThread('thread')
  assert.deepEqual(thread.inTurn.map((item) => [item.id, item.status]), [['m1', 'pending']])
  assert.deepEqual(thread.queued.map((item) => item.id), ['q2'])
  assert.equal(thread.paused, false, 'the queue waits for the live turn, not for the user')
  assert.deepEqual(reloaded, ['thread'], 'the open thread loads its history again')
  assert.equal(isAwaitingReattach('thread'), true)
  assert.equal(threadHistoryLoaded('thread', chatApi), true)
  assert.equal(threadHistoryLoaded('thread', chatApi), false, 'only once')
  assert.equal(isAwaitingReattach('thread'), false)
  await new Promise(setImmediate)
  assert.deepEqual(calls, [{}, { threadId: 'thread' }])
  assert.equal(await reattachLiveTurnsAfterLoad({ chatApi: {} }), null)
})

test('a reloaded live thread whose stored history is empty still gets its turn back', async () => {
  const previousWindow = globalThis.window
  const calls = []
  const chatApi = { reattachLiveTurns: async (payload) => {
    calls.push(payload)
    return payload.threadId ? { turns: [], approvals: 0 } : { turns: [{ threadId: 'thread_empty', turnId: 'turn_live', unreadMessages: [] }], approvals: 0 }
  } }
  globalThis.window = { addEventListener() {}, removeEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addom: { chat: chatApi, workspace: { listTimeline: async () => [] } } }
  try {
    const { default: workspaceStore } = await import('../../src/renderer/store/useWorkspaceStore.js')
    await reattachLiveTurnsAfterLoad({ chatApi, queueReady: async () => {} })
    assert.equal(isAwaitingReattach('thread_empty'), true)
    await workspaceStore.getState().loadTimeline('thread_empty')
    assert.equal(isAwaitingReattach('thread_empty'), false, 'an empty history still counts as loaded')
    await new Promise(setImmediate)
    assert.deepEqual(calls.at(-1), { threadId: 'thread_empty' })
  } finally {
    globalThis.window = previousWindow
  }
})
