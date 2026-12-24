import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { resolveTurnEndOutcome, registerTurnMessageEventBridgeHandlers } from '../../src/renderer/components/chat/chat-event-bridge-turn-messages.mjs'
import { decideQueueFlush, isTurnMessageCandidate, providerTakesTurnMessages, startQueuedTurnMessage, withdrawTurnMessageFromTurn } from '../../src/renderer/components/chat/use-turn-message-composer.mjs'
import queueStore, { connectTurnMessageQueueStorage, restoreQueuedThreads } from '../../src/renderer/store/useTurnMessageQueueStore.js'
import { toTurnMessageQueueSnapshot } from '../../src/common/chat/turn-message-queue-snapshot.mjs'
import { reduceCanonicalExecutionEvent } from '../../src/renderer/store/chat/live-execution-canonical-reducer.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'
import { applyPersistedToolHistory } from '../../src/main/chat/persisted-tool-history.mjs'
import { MAX_QUEUED_TURN_MESSAGES, MAX_TURN_MESSAGE_CHARS, TURN_USER_MESSAGE_MODEL_LABEL } from '../../src/common/chat/turn-user-message.mjs'
import { executeSendMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'

let ssr
before(async () => {
  ssr = {
    useActions: (await ssrLoadRendererModule('/components/chat/use-chat-panel-composer-actions.mjs')).useChatPanelComposerActions,
    chatStore: (await ssrLoadRendererModule('/store/useChatStore.js')).default,
    appStore: (await ssrLoadRendererModule('/store/useAppStore.js')).default,
    queueStore: (await ssrLoadRendererModule('/store/useTurnMessageQueueStore.js')).default,
    Queue: (await ssrLoadRendererModule('/components/chat/ChatTurnMessageQueue.jsx')).default,
    Stream: (await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')).default,
  }
})
after(closeViteSsrLoader)
beforeEach(() => { queueStore.setState({ threads: {} }) })

test('the queue holds five messages and sends them one turn each after a completed turn', () => {
  const store = queueStore.getState()
  for (let index = 0; index < 5; index += 1) assert.ok(store.enqueue('t', { text: `note ${index}` }))
  assert.equal(store.enqueue('t', { text: 'sixth' }), null)
  assert.equal(store.enqueue('t', { text: '   ' }), null)
  const before = queueStore.getState().getThread('t').flushSeq
  queueStore.getState().turnEnded('t', { outcome: 'completed' })
  const thread = queueStore.getState().getThread('t')
  assert.equal(thread.paused, false)
  assert.equal(thread.flushSeq, before + 1)
  assert.equal(queueStore.getState().removeQueued('t', thread.queued[0].id).text, 'note 0')
  assert.equal(queueStore.getState().getThread('t').queued.length, 4)
})

test('messages the turn never read go back to the front of the queue; a stopped turn pauses it', () => {
  const store = queueStore.getState()
  store.enqueue('t', { text: 'queued first' })
  store.trackInTurn('t', { id: 'a', text: 'sent into the turn', status: 'pending' })
  store.trackInTurn('t', { id: 'b', text: 'read by the turn', status: 'pending' })
  store.markConsumed('t', 'b')
  store.turnEnded('t', { outcome: 'stopped' })
  const thread = queueStore.getState().getThread('t')
  assert.deepEqual(thread.queued.map((item) => item.text), ['sent into the turn', 'queued first'])
  assert.equal(thread.queued[0].returned, true)
  assert.equal(thread.inTurn.length, 0)
  assert.equal(thread.paused, true)
  assert.equal(thread.pausedReason, 'stopped')
  // A later completed turn does not release a paused queue on its own.
  queueStore.getState().turnEnded('t', { outcome: 'completed' })
  assert.equal(queueStore.getState().getThread('t').paused, true)
  queueStore.getState().resume('t')
  assert.equal(queueStore.getState().getThread('t').paused, false)
})

test('pressing Stop never releases the queue; only a completed turn does', () => {
  const queued = [{ id: 'q1', text: 'next' }]
  // First sight of the thread while its turn runs.
  let decision = decideQueueFlush({ handledSeq: undefined, thread: { flushSeq: 0, queued, paused: false }, isStreaming: true })
  assert.deepEqual(decision, { handledSeq: 0, send: false })
  // Stop clears the streaming state before the cancelled event pauses the queue.
  decision = decideQueueFlush({ handledSeq: decision.handledSeq, thread: { flushSeq: 0, queued, paused: false }, isStreaming: false })
  assert.equal(decision.send, false)
  // A thread first seen idle with a queue does not send on its own either.
  assert.equal(decideQueueFlush({ handledSeq: undefined, thread: { flushSeq: 3, queued, paused: false } }).send, false)
  // The completed turn bumps the count: the next message goes.
  assert.equal(decideQueueFlush({ handledSeq: 0, thread: { flushSeq: 1, queued, paused: false } }).send, true)
  assert.equal(decideQueueFlush({ handledSeq: 0, thread: { flushSeq: 1, queued, paused: true } }).send, false)
  assert.equal(decideQueueFlush({ handledSeq: 0, thread: { flushSeq: 1, queued, paused: false }, isStreaming: true }).send, false)
})

test('queued messages survive a restart and wait for the user instead of sending', () => {
  const store = queueStore.getState()
  store.enqueue('t', { id: 'q1', text: 'Then update the docs' })
  store.trackInTurn('t', { id: 'i1', text: 'Use metric units', status: 'pending' })
  store.enqueue('stopped', { id: 's1', text: 'After the stop' })
  store.turnEnded('stopped', { outcome: 'stopped' })
  store.trackInTurn('empty', { id: 'e1', text: 'read', status: 'pending' })
  store.markConsumed('empty', 'e1')

  const saved = JSON.parse(JSON.stringify(toTurnMessageQueueSnapshot(queueStore.getState().threads)))
  assert.deepEqual(Object.keys(saved).sort(), ['stopped', 't'])
  const restored = restoreQueuedThreads(saved)
  assert.deepEqual(restored.t.queued.map(({ id, text, returned }) => ({ id, text, returned: returned === true })), [
    { id: 'i1', text: 'Use metric units', returned: true },
    { id: 'q1', text: 'Then update the docs', returned: false },
  ])
  assert.deepEqual(restored.t.inTurn, [])
  assert.equal(restored.t.paused, true)
  assert.equal(restored.t.pausedReason, 'restart')
  assert.equal(restored.stopped.pausedReason, 'stopped')
  assert.deepEqual(restoreQueuedThreads({ bad: { queued: [{ id: '', text: 'x' }, { id: 'y', text: '  ' }] } }), {})
  assert.deepEqual(restoreQueuedThreads(undefined), {})

  // The restored queue does not start a turn on its own after the app opens.
  queueStore.setState({ threads: restored })
  const first = decideQueueFlush({ handledSeq: undefined, thread: queueStore.getState().getThread('t'), isStreaming: false })
  assert.equal(first.send, false)
  assert.equal(decideQueueFlush({ handledSeq: -1, thread: queueStore.getState().getThread('t'), isStreaming: false }).send, false)
  queueStore.getState().forgetThread('t')
  assert.equal(queueStore.getState().threads.t, undefined)
  assert.equal(queueStore.getState().getThread('stopped').queued.length, 1)
})

test('the saved queue loads before anything is saved, merges with new messages, and saves each change', async () => {
  const saves = []
  let finishLoad
  const disconnect = connectTurnMessageQueueStorage({
    load: () => new Promise((resolve) => { finishLoad = resolve }),
    save: (payload) => { saves.push(payload) },
  })
  // A message queued before the saved queue arrives is kept, and nothing is saved yet.
  queueStore.getState().enqueue('t', { id: 'new', text: 'Queued just after opening' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(saves.length, 0)
  finishLoad({ threads: { t: { queued: [{ id: 'old', text: 'Saved before the restart', createdAt: 1 }], inTurn: [] }, gone: { queued: [] } } })
  await disconnect.ready
  const thread = queueStore.getState().getThread('t')
  assert.deepEqual(thread.queued.map((item) => item.id), ['old', 'new'])
  assert.equal(thread.paused, true)
  assert.equal(thread.pausedReason, 'restart')
  assert.deepEqual(saves.at(-1).threads.t.queued.map((item) => item.id), ['old', 'new'])
  const count = saves.length
  queueStore.getState().removeQueued('t', 'old')
  assert.deepEqual(saves.at(-1).threads.t.queued.map((item) => item.id), ['new'])
  assert.equal(saves.length, count + 1)
  queueStore.getState().turnEnded('other', { outcome: 'completed' })
  assert.equal(saves.length, count + 1, 'an unchanged snapshot is not saved again')
  queueStore.getState().forgetThread('t')
  assert.deepEqual(saves.at(-1).threads, {})
  disconnect()
  queueStore.getState().enqueue('t', { text: 'after disconnect' })
  assert.equal(saves.length, count + 2)
})

test('turn end outcomes: stopped, failed, question, away and completed', () => {
  assert.equal(resolveTurnEndOutcome({ state: 'cancelled', threadId: 't' }, { activeThreadId: 't' }), 'stopped')
  assert.equal(resolveTurnEndOutcome({ state: 'interrupted', threadId: 't' }, { activeThreadId: 't' }), 'stopped')
  assert.equal(resolveTurnEndOutcome({ state: 'completed', status: 'interrupted', threadId: 't' }, { activeThreadId: 't' }), 'stopped')
  assert.equal(resolveTurnEndOutcome({ state: 'completed', status: 'error', threadId: 't' }, { activeThreadId: 't' }), 'failed')
  assert.equal(resolveTurnEndOutcome({ state: 'completed', stopReason: 'question_user', threadId: 't' }, { activeThreadId: 't' }), 'question')
  assert.equal(resolveTurnEndOutcome({ state: 'completed', threadId: 't' }, { activeThreadId: 'other' }), 'away')
  assert.equal(resolveTurnEndOutcome({ state: 'completed', status: 'completed', threadId: 't' }, { activeThreadId: 't' }), 'completed')
  assert.equal(resolveTurnEndOutcome({ state: 'started', threadId: 't' }, { activeThreadId: 't' }), '')
})

test('failed queue snapshots are retried on an unchanged subsequent state update', async () => {
  const saves = []
  const disconnect = connectTurnMessageQueueStorage({
    load: async () => ({ threads: {} }),
    save: (payload) => { saves.push(payload); return { saved: saves.length > 1 } },
  })
  await disconnect.ready
  try {
    queueStore.getState().enqueue('t', { id: 'q', text: 'Keep this message' })
    await new Promise((resolve) => setImmediate(resolve))
    queueStore.getState().turnEnded('other', { outcome: 'completed' })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(saves.length, 2)
    assert.deepEqual(saves[1], saves[0])
  } finally { disconnect() }
})

test('a rejected queued turn keeps its original text, order and paused state', async () => {
  const store = queueStore.getState()
  store.enqueue('t', { id: 'q1', text: 'First message' })
  store.enqueue('t', { id: 'q2', text: 'Second message' })
  store.turnEnded('t', { outcome: 'stopped' })
  const before = structuredClone(queueStore.getState().getThread('t'))
  for (const sendMessage of [() => false, () => { throw new Error('Cannot start') }, async () => false]) {
    assert.equal(await startQueuedTurnMessage({ threadId: 't', messageId: 'q1', sendMessage, store }), false)
    assert.deepEqual(queueStore.getState().getThread('t'), before)
  }
  let submitted
  assert.equal(await startQueuedTurnMessage({ threadId: 't', messageId: 'q1', sendMessage: (text) => { submitted = text; return true }, store }), true)
  assert.equal(submitted, 'First message')
  assert.deepEqual(queueStore.getState().getThread('t').queued.map((item) => item.id), ['q2'])
  assert.equal(queueStore.getState().getThread('t').paused, false)
})

test('sending queued plain text leaves unrelated draft attachments and pending context untouched', async () => {
  const store = queueStore.getState()
  store.enqueue('t', { id: 'q', text: 'Queued request' })
  const attachments = [{ type: 'image', data: 'fixture image data', mediaType: 'image/png' }]
  let clearCount = 0
  let contextCount = 0
  const calls = []
  const accepted = await startQueuedTurnMessage({ threadId: 't', messageId: 'q', store,
    sendMessage: (rawContent, modeOverride, options) => executeSendMessage({
      rawContent, modeOverride, options, selectedProvider: 'openai', selectedModel: 'fixture-model', activeThreadId: 't',
      attachedImagesRef: { current: attachments }, setAttachedImages: () => { clearCount++ },
      consumePendingContextPrefix: () => { contextCount++; return 'Context for a different draft' },
      chatStream: (...args) => calls.push(args),
    }),
  })
  assert.equal(accepted, true)
  assert.equal(clearCount, 0)
  assert.equal(contextCount, 0)
  assert.deepEqual(calls[0][2], [{ role: 'user', content: 'Queued request' }])
})

test('a question pause ends with the answered turn', () => {
  queueStore.getState().forgetThread('qa')
  queueStore.getState().enqueue('qa', { text: 'after the answer' })
  queueStore.getState().turnEnded('qa', { outcome: 'question' })
  const asked = queueStore.getState().getThread('qa')
  assert.equal(asked.pausedReason, 'question')
  queueStore.getState().turnEnded('qa', { outcome: 'completed' })
  const answered = queueStore.getState().getThread('qa')
  assert.equal(answered.paused, false)
  assert.equal(answered.flushSeq, asked.flushSeq + 1, 'the answered turn releases the queue')
  queueStore.getState().turnEnded('qa', { outcome: 'question' })
  queueStore.getState().turnEnded('qa', { outcome: 'away' })
  assert.equal(queueStore.getState().getThread('qa').pausedReason, 'away', 'the heading follows the answered turn')
  queueStore.getState().turnEnded('qa', { outcome: 'completed' })
  assert.equal(queueStore.getState().getThread('qa').pausedReason, 'away', 'other pauses still wait for the user')
  queueStore.getState().forgetThread('qa')
})

test('the event bridge records a consumed message and ends the queue turn', () => {
  const subscriptions = {}
  const recorded = []
  const chatApi = {
    onTurnUserMessage: (cb) => { subscriptions.message = cb; return () => {} },
    onTurnState: (cb) => { subscriptions.state = cb; return () => {} },
  }
  const chatStore = { getState: () => ({ activeThreadId: 't', recordTurnUserMessage: (payload) => recorded.push(payload) }) }
  const unsubscribe = registerTurnMessageEventBridgeHandlers({ safeSub: (fn, cb) => fn(cb), chatApi, useChatStore: chatStore, queueStore })
  queueStore.getState().trackInTurn('t', { id: 'm1', text: 'hello', status: 'pending' })
  queueStore.getState().trackInTurn('t', { id: 'm2', text: 'unread', status: 'pending' })
  subscriptions.message({ threadId: 't', turnId: 'turn', clientMessageId: 'm1', text: 'hello' })
  assert.equal(recorded.length, 1)
  subscriptions.state({ state: 'completed', status: 'completed', threadId: 't', turnId: 'turn' })
  const thread = queueStore.getState().getThread('t')
  assert.deepEqual(thread.queued.map((item) => item.id), ['m2'])
  assert.equal(thread.paused, false)
  unsubscribe()
})

test('a delayed terminal event cannot return messages belonging to a replacement turn', () => {
  const subscriptions = {}
  const store = queueStore.getState()
  store.trackInTurn('t', { id: 'new-message', text: 'For the replacement', status: 'pending' })
  const unsubscribe = registerTurnMessageEventBridgeHandlers({
    safeSub: (handler, callback) => { subscriptions[handler] = callback; return () => {} },
    chatApi: { onTurnState: 'state' }, queueStore,
    useChatStore: { getState: () => ({ activeThreadId: 't', messages: [{ id: 'new', role: 'user', streamMeta: { turnId: 'new' } }] }) },
  })
  try {
    subscriptions.state({ threadId: 't', turnId: 'old', state: 'cancelled' })
    assert.equal(queueStore.getState().getThread('t').inTurn.length, 1)
    assert.equal(queueStore.getState().getThread('t').queued.length, 0)
    subscriptions.state({ threadId: 't', turnId: 'new', state: 'interrupted' })
    assert.equal(queueStore.getState().getThread('t').inTurn.length, 0)
    assert.equal(queueStore.getState().getThread('t').queued[0].id, 'new-message')
    assert.equal(queueStore.getState().getThread('t').paused, true)
  } finally { unsubscribe() }
})

test('plain text and staged attachments join a turn, and a provider that runs the whole turn itself takes none', () => {
  assert.equal(isTurnMessageCandidate('Use metric units'), true)
  assert.equal(isTurnMessageCandidate('/compact'), false)
  assert.equal(isTurnMessageCandidate('Look at this', { attachmentCount: 1 }), true)
  assert.equal(isTurnMessageCandidate('', { attachmentCount: 1 }), true)
  assert.equal(isTurnMessageCandidate('', { attachmentCount: 0 }), false)
  assert.equal(providerTakesTurnMessages({ id: 'anthropic', capabilities: {} }), true)
  assert.equal(providerTakesTurnMessages({ id: 'example-runtime', providerClass: 'agent_runtime', capabilities: { agentRuntime: true } }), false)
})

test('queued and mid-turn messages preserve staged attachments through snapshot, execution stream, and replay', () => {
  const imageAttachment = {
    id: 'att-1',
    attachmentId: 'staged-img-1',
    kind: 'image',
    mediaType: 'image/png',
    fileName: 'screen.png',
    previewUrl: 'addom-attachment://attachment/staged-img-1',
  }
  const store = queueStore.getState()
  const queued = store.enqueue('t', { id: 'q-img', text: '', attachments: [imageAttachment] })
  assert.ok(queued)
  assert.equal(queued.attachments.length, 1)
  assert.equal(queued.attachments[0].attachmentId, 'staged-img-1')

  const saved = JSON.parse(JSON.stringify(toTurnMessageQueueSnapshot(queueStore.getState().threads)))
  const restored = restoreQueuedThreads(saved)
  assert.equal(restored.t.queued.length, 1)
  assert.equal(restored.t.queued[0].attachments[0].fileName, 'screen.png')

  // Execution stream & reload hydration carry attachments even when text is empty.
  const events = [
    { eventId: 1, kind: 'turn_started', turnId: 'turn', createdAt: 1, meta: { threadId: 't', turnId: 'turn' } },
    { eventId: 2, kind: 'user_message', turnId: 'turn', createdAt: 2, role: 'user', content: 'Review UI', meta: { threadId: 't' } },
    {
      eventId: 3,
      kind: 'midturn_user_message',
      turnId: 'turn',
      createdAt: 3,
      role: 'user',
      content: '',
      meta: {
        threadId: 't',
        turnId: 'turn',
        clientMessageId: 'm-img',
        delivery: 'next_step',
        emittedAt: 3,
        userContentParts: [{ type: 'image', attachmentId: 'staged-img-1', kind: 'image', mediaType: 'image/png', filename: 'screen.png', previewUrl: 'addom-attachment://attachment/staged-img-1' }],
      },
    },
    { eventId: 4, kind: 'assistant_message', turnId: 'turn', createdAt: 4, role: 'assistant', content: 'Checked.', meta: { threadId: 't', turnId: 'turn' } },
  ]
  const mapped = mapTimelineFromPersistedEvents(events)
  const items = buildExecutionStreamItems(mapped.liveExecution.turnsById.turn)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'user_message')
  assert.equal(items[0].attachments.length, 1)
  const html = renderToStaticMarkup(React.createElement(ssr.Stream, { items, live: false }))
  assert.match(html, /screen\.png/)

  // SQLite replay emits multipart content with TURN_USER_MESSAGE_MODEL_LABEL + attachment part.
  const sanitized = mapped.messages.map((message) => ({
    ...sanitizeHistoryMessageForModel(message),
    addomHistory: { turnId: message.streamMeta?.turnId || message.id },
  }))
  const replayed = applyPersistedToolHistory([...sanitized, { role: 'user', content: 'Next', addomHistory: { turnId: 'next' } }], events)
  assert.equal(replayed[1].role, 'user')
  assert.ok(Array.isArray(replayed[1].content))
  assert.equal(replayed[1].content[0].text, TURN_USER_MESSAGE_MODEL_LABEL)
  assert.equal(replayed[1].content[1].attachmentId, 'staged-img-1')
})

test('a consumed message shows inside the turn and survives a reload with its request', () => {
  let state = { turnsById: {}, turnOrder: [] }
  state = reduceCanonicalExecutionEvent(state, {
    kind: 'user_message', threadId: 't', turnId: 'turn', eventId: 'turn_message:m1', messageId: 'm1', detail: 'Use metric units', emittedAt: 5,
  })
  const items = buildExecutionStreamItems(state.turnsById.turn)
  assert.deepEqual(items.map(({ kind, label }) => ({ kind, label })), [{ kind: 'user_message', label: 'Use metric units' }])

  const events = [
    { eventId: 1, kind: 'turn_started', turnId: 'turn', createdAt: 1, meta: { threadId: 't', turnId: 'turn' } },
    { eventId: 2, kind: 'user_message', turnId: 'turn', createdAt: 2, role: 'user', content: 'Convert the table', meta: { threadId: 't' } },
    { eventId: 3, kind: 'midturn_user_message', turnId: 'turn', createdAt: 3, role: 'user', content: 'Use metric units',
      meta: { threadId: 't', turnId: 'turn', clientMessageId: 'm1', delivery: 'next_step', emittedAt: 3 } },
    { eventId: 4, kind: 'assistant_message', turnId: 'turn', createdAt: 4, role: 'assistant', content: 'Done.', meta: { threadId: 't', turnId: 'turn' } },
  ]
  const mapped = mapTimelineFromPersistedEvents(events)
  assert.equal(mapped.messages.filter((message) => message.role === 'user').length, 1)
  assert.equal(mapped.liveExecution.turnsById.turn.userMessagesById.m1.text, 'Use metric units')
  // The opening request stays unchanged for prefix-cache stability; mid-turn steering replays chronologically.
  const sanitized = mapped.messages.map((message) => ({
    ...sanitizeHistoryMessageForModel(message),
    addomHistory: { turnId: message.streamMeta?.turnId || message.id },
  }))
  assert.equal(sanitized[0].content, 'Convert the table')
  const replayed = applyPersistedToolHistory([...sanitized, { role: 'user', content: 'Next turn', addomHistory: { turnId: 'next' } }], events)
  assert.equal(replayed[0].content, 'Convert the table')
  assert.equal(replayed[1].role, 'user')
  assert.equal(replayed[1].content, `${TURN_USER_MESSAGE_MODEL_LABEL}\nUse metric units`)
  assert.equal(replayed[2].role, 'assistant')
  assert.equal(replayed[2].content, 'Done.')
})

function renderComposer({ manifest = null, draft = 'Use metric units', windowChat = {}, pushNotice } = {}) {
  const drafts = []
  const streams = []
  globalThis.window = { addom: { chat: { stream: (...args) => streams.push(args), ...windowChat } } }
  ssr.chatStore.setState({ activeThreadId: 'thread-example', chatMode: 'execute' })
  let actions
  function Probe() {
    actions = ssr.useActions({
      activeThreadId: 'thread-example', isStreaming: true, canSend: true,
      selectedProvider: 'example-provider', selectedModel: 'example-model', selectedProviderManifest: manifest,
      composerBlocksRef: { current: [] }, composerDraftTextRef: { current: draft }, attachedImagesRef: { current: [] },
      setComposerDraftText: (value) => drafts.push(value), ...(pushNotice ? { pushNotice } : {}),
    })
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  return { actions, drafts, streams }
}

test('Enter during a turn sends plain text into it without the stop-and-send dialog', async () => {
  const originalWindow = globalThis.window
  ssr.queueStore.setState({ threads: {} })
  try {
    const delivered = []
    const { actions, drafts, streams } = renderComposer({
      windowChat: { sendTurnMessage: async (payload) => { delivered.push(payload); return { status: 'pending', turnId: 'turn' } } },
    })
    await actions.send()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(ssr.appStore.getState().confirmDialog, null)
    assert.equal(streams.length, 0)
    assert.deepEqual(drafts, [''])
    assert.equal(delivered.length, 1)
    assert.equal(delivered[0].threadId, 'thread-example')
    assert.equal(delivered[0].text, 'Use metric units')
    const thread = ssr.queueStore.getState().getThread('thread-example')
    assert.deepEqual(thread.inTurn.map((item) => item.status), ['pending'])
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('a message the turn cannot take, Tab, and agent runtimes all go to the queue', async () => {
  const originalWindow = globalThis.window
  ssr.queueStore.setState({ threads: {} })
  try {
    const declined = renderComposer({
      draft: 'Too late for this turn',
      windowChat: { sendTurnMessage: async () => ({ status: 'not_accepted', reason: 'turn_ending' }) },
    })
    await declined.actions.send()
    await new Promise((resolve) => setImmediate(resolve))
    const queued = renderComposer({ draft: 'Queued with Tab', windowChat: { sendTurnMessage: async () => { throw new Error('unused') } } })
    let prevented = false
    queued.actions.handleKeyDown({ key: 'Tab', preventDefault: () => { prevented = true } }, { editorKind: 'draft' })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(prevented, true)
    const cursor = renderComposer({
      draft: 'For Cursor',
      manifest: { id: 'cursor', providerClass: 'agent_runtime', capabilities: { agentRuntime: true } },
      windowChat: { sendTurnMessage: async () => { throw new Error('unused') } },
    })
    await cursor.actions.send()
    const thread = ssr.queueStore.getState().getThread('thread-example')
    assert.deepEqual(thread.queued.map((item) => item.text), ['Too late for this turn', 'Queued with Tab', 'For Cursor'])
    assert.equal(thread.inTurn.length, 0)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('a message too long for the running turn is queued whole with a notice, and cannot be sent into the turn', async () => {
  const originalWindow = globalThis.window
  ssr.queueStore.setState({ threads: {} })
  try {
    const long = 'x'.repeat(MAX_TURN_MESSAGE_CHARS + 500)
    const notices = [], delivered = []
    const { actions } = renderComposer({
      draft: long, pushNotice: (notice) => notices.push(notice),
      windowChat: { sendTurnMessage: async (payload) => { delivered.push(payload); return { status: 'pending' } } },
    })
    await actions.send()
    await new Promise((resolve) => setImmediate(resolve))
    const thread = ssr.queueStore.getState().getThread('thread-example')
    assert.deepEqual(thread.queued.map((item) => item.text.length), [long.length])
    assert.equal(delivered.length, 0)
    assert.equal(notices.length, 1)
    assert.match(notices[0].text, /starts its own turn/)

    const html = renderToStaticMarkup(React.createElement(ssr.Queue, {
      queue: { queued: [{ id: 'q1', text: long }, { id: 'q2', text: 'Short' }], inTurn: [], paused: false, isStreaming: true, supportsTurnMessages: true, actions: {} },
    }))
    assert.equal((html.match(/data-ui="chat-turn-message-too-long"/g) || []).length, 1)
    assert.equal((html.match(/title="Send into this turn"/g) || []).length, 1)
    const idle = renderToStaticMarkup(React.createElement(ssr.Queue, {
      queue: { queued: [{ id: 'q1', text: long }], inTurn: [], paused: true, pausedReason: 'stopped', isStreaming: false, supportsTurnMessages: true, actions: {} },
    }))
    assert.doesNotMatch(idle, /chat-turn-message-too-long/)
    assert.match(idle, /aria-label="Send now \(1\)"[^>]*title="Send now"/)
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('the queue panel says when queued messages are sent and offers edit, send and remove', () => {
  const html = renderToStaticMarkup(React.createElement(ssr.Queue, {
    queue: {
      queued: [{ id: 'q1', text: 'Then update the docs' }],
      inTurn: [{ id: 'i1', text: 'Use metric units', status: 'pending' }],
      paused: false, isStreaming: true, supportsTurnMessages: true, actions: {},
    },
  }))
  assert.match(html, /Sent to this turn\. Read at its next step, or sent after the turn if it ends first\./)
  assert.match(html, /Queued\. Sent when this turn is over, one turn each\./)
  assert.match(html, /1\/5/)
  // Remove, edit and send are icons on one pill, send rightmost, each named for screen readers.
  assert.match(html, /aria-label="Send into this turn \(1\)"[^>]*title="Send into this turn"/)
  assert.match(html, /data-ui="chat-turn-message-actions"[^>]*>(?:(?!<\/div>).)*chat-turn-message-remove(?:(?!<\/div>).)*chat-turn-message-edit(?:(?!<\/div>).)*chat-turn-message-send-now/s)
  assert.doesNotMatch(html, />Send into this turn<|>Send now</)
  // A two-line message keeps its controls centred on the whole item.
  assert.match(html, /class="[^"]*\bself-center\b[^"]*" data-ui="chat-turn-message-actions"/)
  assert.match(html, /data-ui="chat-turn-message-edit"/)
  assert.match(html, /aria-label="Edit queued message 1"[^>]*title="Edit"/)
  assert.match(html, /aria-label="Remove queued message 1"[^>]*title="Remove"/)
  assert.doesNotMatch(html, />Edit<|>Remove</)

  const paused = renderToStaticMarkup(React.createElement(ssr.Queue, {
    queue: { queued: [{ id: 'q1', text: 'Next' }], inTurn: [], paused: true, pausedReason: 'failed', isStreaming: false, supportsTurnMessages: false, actions: {} },
  }))
  assert.match(paused, /Paused because the turn failed\./)
  assert.match(paused, /data-ui="chat-turn-message-send-next"/)
  assert.match(paused, /aria-label="Send now \(1\)"/)
  assert.equal(renderToStaticMarkup(React.createElement(ssr.Queue, { queue: { queued: [], inTurn: [] } })), '')

  const restarted = renderToStaticMarkup(React.createElement(ssr.Queue, {
    queue: { queued: [{ id: 'q1', text: 'Next' }], inTurn: [], paused: true, pausedReason: 'restart', isStreaming: false, supportsTurnMessages: true, actions: {} },
  }))
  assert.match(restarted, /Paused because ADDOM was restarted before the turn finished\./)
  assert.match(restarted, /data-ui="chat-turn-message-send-next"/)
})

test('the message sent during a turn uses the tool-row size, an indent and selectable text', () => {
  const html = renderToStaticMarkup(React.createElement(ssr.Stream, {
    items: [{ id: 'turn_message:m1', kind: 'user_message', label: 'Answer in French instead.' }],
  }))
  const row = html.match(/<div class="([^"]*)" data-ui="execution-user-message">.*?<div class="([^"]*)">[^<]*<\/div><div class="([^"]*)">Answer in French instead\.<\/div>/)
  assert.ok(row, html)
  assert.match(row[2], /chat-typo-exec-row-label/)
  assert.doesNotMatch(row[2], /pl-5/)
  assert.match(row[3], /chat-typo-exec-row-label/)
  assert.match(row[3], /text-text-primary/)
  assert.match(row[3], /pl-5/)
  assert.match(row[3], /select-text/)
})

test('messages sent to the turn share one status line, can be edited or removed until read, and the card scrolls', () => {
  const html = renderToStaticMarkup(React.createElement(ssr.Queue, {
    queue: {
      queued: [],
      inTurn: [
        { id: 'a', text: 'Use metric units\nand round to two places', status: 'pending' },
        { id: 'b', text: 'Also check totals', status: 'pending' },
        { id: 'c', text: 'Being taken back', status: 'withdrawing' },
        { id: 'd', text: 'Still sending', status: 'sending' },
        { id: 'e', text: 'Runtime took it', status: 'delivered' },
      ],
      isStreaming: true, supportsTurnMessages: true, actions: {},
    },
  }))
  assert.equal(html.match(/Sent to this turn\. Read at its next step/g)?.length, 1, 'one status line for the group')
  assert.equal(html.match(/data-ui="chat-turn-message-in-turn-edit"/g)?.length, 3)
  assert.equal(html.match(/data-ui="chat-turn-message-in-turn-remove"/g)?.length, 3)
  assert.match(html, /aria-label="Edit message 1 sent to this turn"/)
  assert.match(html, /aria-label="Remove message 2 sent to this turn"/)
  assert.equal(html.match(/<button[^>]*disabled=""[^>]*data-ui="chat-turn-message-in-turn-/g)?.length, 2, 'a message being taken back cannot be clicked again')
  assert.equal(html.match(/Sending to this turn…/g)?.length, 1, 'only the message still sending is marked')
  assert.doesNotMatch(html, /whitespace-pre-wrap/, 'the preview reads line breaks as spaces')
  assert.match(html, /data-ui="chat-turn-message-list"[^>]*class="[^"]*max-h-\[min\(11rem,25dvh\)\][^"]*overflow-y-auto[^"]*overscroll-contain/)
  // The sticky offset counts from inside the list's p-2, so -top-2 keeps the heading off the first message.
  assert.match(html, /data-ui="chat-turn-message-list"[^>]*class="[^"]*\bp-2\b/)
  assert.match(html, /class="sticky -top-2[^"]*"[^>]*data-turn-message-heading/)
})

function withdrawFixture(statusFromMain) {
  queueStore.setState({ threads: {} })
  queueStore.getState().trackInTurn('t', { id: 'm', text: 'Use metric units', status: 'pending' })
  const calls = { composer: [], edit: [], remove: [], notice: [], withdraw: 0 }
  const run = (options = {}) => withdrawTurnMessageFromTurn({
    threadId: 't', id: 'm', store: () => queueStore.getState(),
    withdraw: async () => { calls.withdraw += 1; return statusFromMain() },
    toComposer: (text) => calls.composer.push(text), edit: (id) => calls.edit.push(id), remove: (id) => calls.remove.push(id),
    notice: (text) => calls.notice.push(text), ...options,
  })
  return { calls, run }
}

test('a message the turn has not read is taken back before it leaves the list or goes to the composer', async () => {
  const { calls, run } = withdrawFixture(() => ({ withdrawn: true }))
  assert.equal(await run({ toEdit: true }), 'withdrawn')
  assert.deepEqual(queueStore.getState().getThread('t').inTurn, [])
  assert.deepEqual(calls.composer, ['Use metric units'])
  const removed = withdrawFixture(() => ({ withdrawn: true }))
  assert.equal(await removed.run(), 'withdrawn')
  assert.deepEqual(removed.calls.composer, [])
})

test('a message the turn read first stays as sent, and a second click does nothing', async () => {
  let release
  const { calls, run } = withdrawFixture(() => new Promise((resolve) => { release = resolve }))
  const first = run({ toEdit: true })
  assert.equal(queueStore.getState().getThread('t').inTurn[0].status, 'withdrawing')
  assert.equal(await run({ toEdit: true }), 'skipped', 'double click')
  queueStore.getState().markConsumed('t', 'm')
  release({ withdrawn: false, reason: 'read' })
  assert.equal(await first, 'read')
  assert.equal(calls.withdraw, 1)
  assert.deepEqual(calls.composer, [])
  assert.match(calls.notice[0], /already read this message/)
})

test('a message the turn read whose consumed event is still on its way goes back to pending', async () => {
  const { calls, run } = withdrawFixture(() => ({ withdrawn: false, reason: 'read' }))
  assert.equal(await run(), 'read')
  assert.equal(queueStore.getState().getThread('t').inTurn[0].status, 'pending')
  assert.equal(calls.notice.length, 1)
})

test('when the turn ends first, the action applies to the message back in the queue', async () => {
  const ended = withdrawFixture(() => { queueStore.getState().turnEnded('t', { outcome: 'completed' }); return { withdrawn: false, reason: 'turn_ended' } })
  assert.equal(await ended.run({ toEdit: true }), 'queued')
  assert.deepEqual(ended.calls.edit, ['m'])
  const ending = withdrawFixture(() => ({ withdrawn: false, reason: 'turn_ended' }))
  assert.equal(await ending.run(), 'ending')
  assert.equal(queueStore.getState().getThread('t').inTurn[0].status, 'pending')
  assert.match(ending.calls.notice[0], /goes back to the queue/)
})

test('a message taken back to edit after the user left its thread waits in its own queue', async () => {
  const { calls, run } = withdrawFixture(() => ({ withdrawn: true }))
  assert.equal(await run({ toEdit: true, isOpen: () => false }), 'withdrawn')
  assert.deepEqual(calls.composer, [])
  assert.deepEqual(queueStore.getState().getThread('t').queued.map((entry) => [entry.id, entry.text]), [['m', 'Use metric units']])
  const ended = withdrawFixture(() => { queueStore.getState().turnEnded('t', { outcome: 'completed' }); return { withdrawn: false, reason: 'turn_ended' } })
  assert.equal(await ended.run({ toEdit: true, isOpen: () => false }), 'queued')
  assert.deepEqual(ended.calls.edit, [])
  assert.equal(queueStore.getState().getThread('t').queued.length, 1)
  const full = withdrawFixture(() => ({ withdrawn: true }))
  for (let index = 0; index < MAX_QUEUED_TURN_MESSAGES; index += 1) queueStore.getState().enqueue('t', { text: `waiting ${index}` })
  assert.equal(await full.run({ toEdit: true, isOpen: () => false }), 'withdrawn')
  assert.deepEqual(full.calls.composer, [])
  assert.equal(queueStore.getState().getThread('t').queued.at(-1).text, 'Use metric units', 'a full queue still takes it back')
})
