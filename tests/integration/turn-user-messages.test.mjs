import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  MAX_QUEUED_TURN_MESSAGES,
  MAX_TURN_MESSAGE_CHARS,
  TURN_USER_MESSAGE_MODEL_LABEL,
  formatTurnUserMessageForModel,
  isTurnUserMessageContent,
} from '../../src/common/chat/turn-user-message.mjs'
import {
  attachTurnUserMessageConsumer,
  closeTurnUserMessageInbox,
  createTurnUserMessageConsumer,
  deliverPendingTurnUserMessages,
  drainTurnUserMessagesIntoHistory,
  setTurnUserMessageLiveDelivery,
  submitTurnUserMessage,
  withdrawTurnUserMessage,
} from '../../src/main/chat/chat-turn-user-messages.mjs'
import { registerChatTurnMessageHandlers } from '../../src/main/chat/chat-turn-message-handler.mjs'
import { TURN_MESSAGE_QUEUE_FILE_NAME, createTurnMessageQueueFile } from '../../src/main/chat/chat-turn-message-queue-file.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { findAnthropicTurnOpenerIndex } from '../../src/main/api-clients/anthropic-prompt-cache.mjs'

function createRun(overrides = {}) {
  return { loopKey: 'loop', windowId: '7', threadId: 'thread', turnId: 'turn', cancelled: false, ...overrides }
}

test('mid-turn messages wait until the turn reaches tool results, then join the history in order', async () => {
  const run = createRun()
  const consumed = []
  attachTurnUserMessageConsumer(run, (message) => consumed.push(message))
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: 'm1', text: ' Use metric units ' }), { status: 'pending' })
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: 'm2', text: 'And keep it short' }), { status: 'pending' })

  const opening = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'Convert the table' }]
  assert.deepEqual(await drainTurnUserMessagesIntoHistory(run, opening, { round: 0 }), [])
  assert.equal(opening.length, 2)

  const afterTools = [...opening, { role: 'assistant', content: '' }, { role: 'tool', content: 'file text' }, { role: 'system', content: 'note' }]
  const drained = await drainTurnUserMessagesIntoHistory(run, afterTools, { round: 2 })
  assert.deepEqual(drained.map((message) => message.clientMessageId), ['m1', 'm2'])
  assert.deepEqual(afterTools.slice(-2), [
    { role: 'user', content: `${TURN_USER_MESSAGE_MODEL_LABEL}\nUse metric units`, addomHistory: { turnId: 'turn', requestContent: 'Use metric units' } },
    { role: 'user', content: `${TURN_USER_MESSAGE_MODEL_LABEL}\nAnd keep it short`, addomHistory: { turnId: 'turn', requestContent: 'And keep it short' } },
  ])
  assert.deepEqual(consumed.map(({ clientMessageId, delivery, round }) => ({ clientMessageId, delivery, round })), [
    { clientMessageId: 'm1', delivery: 'next_step', round: 2 },
    { clientMessageId: 'm2', delivery: 'next_step', round: 2 },
  ])
  assert.deepEqual(closeTurnUserMessageInbox(run), [])
})

test('a tool result image carrier still counts as the end of tool results', async () => {
  const run = createRun()
  await submitTurnUserMessage(run, { clientMessageId: 'm1', text: 'Look at the header too' })
  const history = [{ role: 'user', content: 'Check the screenshot' }, { role: 'tool', content: 'ok' }, { role: 'user', content: [{ type: 'image' }] }]
  assert.equal((await drainTurnUserMessagesIntoHistory(run, history)).length, 1)
  assert.equal(isTurnUserMessageContent(history.at(-1).content), true)
})

test('the inbox holds at most five messages, refuses a closing turn, and lets a pending message be withdrawn', async () => {
  const run = createRun()
  for (let index = 0; index < MAX_QUEUED_TURN_MESSAGES; index += 1) {
    assert.equal((await submitTurnUserMessage(run, { clientMessageId: `m${index}`, text: `note ${index}` })).status, 'pending')
  }
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: 'extra', text: 'one more' }), { status: 'not_accepted', reason: 'limit' })
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: '', text: 'no id' }), { status: 'not_accepted', reason: 'invalid' })
  // A message over the in-turn cap is refused whole, never cut; the renderer queues it.
  assert.deepEqual(await submitTurnUserMessage(createRun(), { clientMessageId: 'long', text: 'x'.repeat(MAX_TURN_MESSAGE_CHARS + 1) }),
    { status: 'not_accepted', reason: 'too_long' })
  assert.equal((await submitTurnUserMessage(createRun(), { clientMessageId: 'fits', text: 'x'.repeat(MAX_TURN_MESSAGE_CHARS) })).status, 'pending')
  assert.equal(withdrawTurnUserMessage(run, 'm1'), true)
  assert.equal(withdrawTurnUserMessage(run, 'm1'), false)
  const leftovers = closeTurnUserMessageInbox(run)
  assert.deepEqual(leftovers.map((message) => message.clientMessageId), ['m0', 'm2', 'm3', 'm4'])
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: 'late', text: 'too late' }), { status: 'not_accepted', reason: 'turn_ending' })
  assert.deepEqual(await submitTurnUserMessage(createRun({ cancelled: true }), { clientMessageId: 'x', text: 'stopped' }),
    { status: 'not_accepted', reason: 'turn_ending' })
})

test('settling a run closes its inbox so late messages go back to the queue', async () => {
  const registry = createChatRunRegistry({ appendEvent: () => {} })
  const run = createRun({ abortController: new AbortController() })
  registry.register(run)
  await submitTurnUserMessage(run, { clientMessageId: 'm1', text: 'later' })
  registry.settle(run.loopKey, run)
  assert.equal(run.turnUserMessages.closed, true)
  assert.equal((await submitTurnUserMessage(run, { clientMessageId: 'm2', text: 'after' })).reason, 'turn_ending')
})

test('a live delivery hands messages to the runtime in order and reports a decline', async () => {
  const run = createRun()
  const delivered = []
  const consumed = []
  attachTurnUserMessageConsumer(run, (message) => consumed.push(message.clientMessageId))
  await submitTurnUserMessage(run, { clientMessageId: 'early', text: 'sent before the runtime started' })
  let failNext = false
  const stop = setTurnUserMessageLiveDelivery(run, async (message) => {
    if (failNext) throw new Error('turn is not steerable')
    delivered.push(message.clientMessageId)
  })
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: 'second', text: 'then this' }), { status: 'pending' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(delivered, ['early', 'second'])
  assert.deepEqual(await submitTurnUserMessage(run, { clientMessageId: 'third', text: 'direct' }), { status: 'delivered' })
  failNext = true
  const declined = await submitTurnUserMessage(run, { clientMessageId: 'fourth', text: 'declined' })
  assert.equal(declined.status, 'not_accepted')
  assert.equal(declined.reason, 'runtime_declined')
  assert.match(declined.detail, /not steerable/)
  assert.deepEqual(consumed, ['early', 'second', 'third'])
  stop()
  assert.equal(run.turnUserMessages.liveDelivery, null)
})

test('overlapping inbox drains steer every message once and preserve submission order', async () => {
  const run = createRun()
  const delivered = []
  const consumed = []
  const releases = []
  attachTurnUserMessageConsumer(run, (message) => consumed.push(message.clientMessageId))
  await submitTurnUserMessage(run, { clientMessageId: 'early', text: 'first' })
  setTurnUserMessageLiveDelivery(run, async (message) => {
    delivered.push(message.clientMessageId)
    await new Promise((resolve) => releases.push(resolve))
  })
  const drain = deliverPendingTurnUserMessages(run)
  await submitTurnUserMessage(run, { clientMessageId: 'next', text: 'second' })
  assert.deepEqual(delivered, ['early'])
  releases.shift()()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(delivered, ['early', 'next'])
  releases.shift()()
  await drain
  assert.deepEqual(consumed, ['early', 'next'])
})

test('a direct steer serializes a later submission and cannot be withdrawn after dispatch', async () => {
  const run = createRun()
  const delivered = []
  const releases = []
  setTurnUserMessageLiveDelivery(run, async (message) => {
    delivered.push(message.clientMessageId)
    await new Promise((resolve) => releases.push(resolve))
  })
  const first = submitTurnUserMessage(run, { clientMessageId: 'first', text: 'one' })
  assert.equal(withdrawTurnUserMessage(run, 'first'), false)
  assert.equal((await submitTurnUserMessage(run, { clientMessageId: 'second', text: 'two' })).status, 'pending')
  assert.deepEqual(delivered, ['first'])
  releases.shift()()
  assert.equal((await first).status, 'delivered')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(delivered, ['first', 'second'])
  assert.equal(withdrawTurnUserMessage(run, 'second'), false)
  releases.shift()()
  await new Promise((resolve) => setImmediate(resolve))
})

test('closing an inbox during a steer keeps later messages out of the stopped runtime', async () => {
  const run = createRun()
  const delivered = []
  const consumed = []
  let release
  attachTurnUserMessageConsumer(run, (message) => consumed.push(message.clientMessageId))
  await submitTurnUserMessage(run, { clientMessageId: 'first', text: 'one' })
  await submitTurnUserMessage(run, { clientMessageId: 'second', text: 'two' })
  setTurnUserMessageLiveDelivery(run, async (message) => {
    delivered.push(message.clientMessageId)
    await new Promise((resolve) => { release = resolve })
  })
  const drain = deliverPendingTurnUserMessages(run)
  assert.equal(withdrawTurnUserMessage(run, 'first'), false)
  closeTurnUserMessageInbox(run)
  release()
  await drain
  assert.deepEqual(delivered, ['first'])
  assert.deepEqual(consumed, ['first'])
})

test('the consumer shows the message in the turn and records it in the timeline', () => {
  const sent = []
  const persisted = []
  const consume = createTurnUserMessageConsumer({
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, event) => persisted.push({ kind, event }),
    threadId: 'thread',
    turnId: 'turn',
  })
  consume({ clientMessageId: 'm1', text: 'Switch to tabs', delivery: 'next_step', round: 3 })
  assert.equal(sent[0].channel, 'chat:turn-user-message')
  assert.equal(sent[0].payload.text, 'Switch to tabs')
  assert.equal(sent[0].payload.round, 3)
  assert.equal(persisted[0].kind, 'midturn_user_message')
  assert.equal(persisted[0].event.turn, 'turn')
  assert.equal(persisted[0].event.meta.clientMessageId, 'm1')
})

test('the IPC handler finds the running turn of the sending window and thread', async () => {
  const handlers = new Map()
  const ipcMain = { handle: (channel, listener) => handlers.set(channel, listener) }
  const registry = createChatRunRegistry({ appendEvent: () => {} })
  const run = createRun({ abortController: new AbortController() })
  registry.register(run)
  registerChatTurnMessageHandlers({ ipcMain, runRegistry: registry, queueFile: { read: () => ({}), write: () => ({ saved: true }) } })
  const send = [...handlers.entries()].find(([channel]) => channel.includes('chat:sendTurnMessage'))[1]
  const withdraw = [...handlers.entries()].find(([channel]) => channel.includes('chat:withdrawTurnMessage'))[1]
  const event = { sender: { id: 7 } }
  assert.deepEqual(await send(event, { threadId: 'thread', clientMessageId: 'm1', text: 'hello' }), { status: 'pending', turnId: 'turn' })
  assert.deepEqual(await send({ sender: { id: 8 } }, { threadId: 'thread', clientMessageId: 'm2', text: 'other window' }),
    { status: 'not_accepted', reason: 'no_active_turn' })
  assert.deepEqual(await withdraw(event, { threadId: 'thread', clientMessageId: 'm1' }), { withdrawn: true })
  assert.deepEqual(await withdraw(event, { threadId: 'thread', clientMessageId: 'm1' }), { withdrawn: false, reason: 'read' })
  assert.deepEqual(await withdraw({ sender: { id: 8 } }, { threadId: 'thread', clientMessageId: 'm1' }), { withdrawn: false, reason: 'turn_ended' })
})

test('the Anthropic turn opener is the request, not a message sent during the turn', () => {
  const messages = [
    { role: 'user', content: 'Earlier request' },
    { role: 'assistant', content: 'Earlier answer' },
    { role: 'user', content: 'Current request' },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't1' }] },
    { role: 'tool', content: 'result' },
    { role: 'user', content: formatTurnUserMessageForModel('Change of plan') },
  ]
  assert.equal(findAnthropicTurnOpenerIndex(messages), 2)
})

test('mid-turn messages format with the model label and are recognized as mid-turn content', () => {
  const label = TURN_USER_MESSAGE_MODEL_LABEL
  assert.equal(formatTurnUserMessageForModel('One'), `${label}\nOne`)
  assert.equal(formatTurnUserMessageForModel('   '), '')
  assert.equal(isTurnUserMessageContent(`${label}\nOne`), true)
})

test('the queue file keeps the last saved queue, checks what it is given, and goes away when empty', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-turn-queue-'))
  try {
    const file = createTurnMessageQueueFile({ userDataPath: dir })
    assert.deepEqual(file.read(), {})
    const long = 'x'.repeat(25_000)
    file.write({
      t: { queued: [{ id: 'q1', text: ' Then update the docs ', createdAt: 5 }, { id: '', text: 'no id' }, { id: 'q2', text: long }], inTurn: [], paused: true, pausedReason: 'stopped' },
      empty: { queued: [], inTurn: [] },
      bad: 'not a thread',
    })
    const saved = file.read()
    assert.deepEqual(Object.keys(saved), ['t'])
    assert.deepEqual(saved.t.queued.map(({ id, text }) => ({ id, size: text.length })), [{ id: 'q1', size: 20 }, { id: 'q2', size: 25_000 }])
    assert.equal(saved.t.pausedReason, 'stopped')
    assert.deepEqual(fs.readdirSync(dir), [TURN_MESSAGE_QUEUE_FILE_NAME], 'no temporary file is left behind')
    fs.writeFileSync(path.join(dir, TURN_MESSAGE_QUEUE_FILE_NAME), '{ broken')
    assert.deepEqual(file.read(), {})
    file.write({})
    assert.deepEqual(fs.readdirSync(dir), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the queue IPC handlers load and save through the queue file', async () => {
  const handlers = new Map()
  const writes = []
  registerChatTurnMessageHandlers({
    ipcMain: { handle: (channel, listener) => handlers.set(channel, listener) },
    runRegistry: createChatRunRegistry({ appendEvent: () => {} }),
    queueFile: { read: () => ({ t: { queued: [] } }), write: (threads) => { writes.push(threads); if (threads.fail) throw new Error('disk full'); return { saved: true } } },
  })
  const handler = (name) => [...handlers.entries()].find(([channel]) => channel.includes(name))[1]
  assert.deepEqual(await handler('chat:loadTurnMessageQueue')({}, {}), { threads: { t: { queued: [] } } })
  assert.deepEqual(await handler('chat:saveTurnMessageQueue')({}, { threads: { t: {} } }), { saved: true })
  assert.deepEqual(await handler('chat:saveTurnMessageQueue')({}, { threads: { fail: true } }), { saved: false, error: 'disk full' })
  assert.deepEqual(writes, [{ t: {} }, { fail: true }])
})

test('mid-turn messages with staged attachments drain as multipart user content and defer cleanly on text-only live runtimes', async () => {
  const attachment = {
    id: 'att-img',
    attachmentId: 'staged-img-99',
    kind: 'image',
    mediaType: 'image/png',
    fileName: 'mockup.png',
    previewUrl: 'addom-attachment://attachment/staged-img-99',
  }
  const run = createRun()
  const consumed = []
  attachTurnUserMessageConsumer(run, (msg) => { consumed.push(msg); return { eventId: 42 } })
  assert.equal((await submitTurnUserMessage(run, { clientMessageId: 'img-only', text: '', attachments: [attachment] })).status, 'pending')
  const history = [{ role: 'user', content: 'Build the layout' }, { role: 'tool', content: 'ok' }]
  const drained = await drainTurnUserMessagesIntoHistory(run, history, { round: 2 })
  assert.equal(drained.length, 1)
  const injected = history.at(-1)
  assert.equal(injected.role, 'user')
  assert.ok(Array.isArray(injected.content))
  assert.equal(injected.content[0].text, TURN_USER_MESSAGE_MODEL_LABEL)
  assert.equal(injected.content[1].attachmentId, 'staged-img-99')
  assert.equal(isTurnUserMessageContent(injected.content), true)
  assert.equal(consumed.length, 1)
  assert.equal(consumed[0].userContentParts[0].attachmentId, 'staged-img-99')

  const liveRun = createRun()
  setTurnUserMessageLiveDelivery(liveRun, async () => {})
  assert.deepEqual(
    await submitTurnUserMessage(liveRun, { clientMessageId: 'live-img', text: 'Check this', attachments: [attachment] }),
    { status: 'not_accepted', reason: 'attachments_require_queue' },
  )
})

test('mid-turn consumer chunks large inline images without an attachmentId and rehydrates them cleanly', async () => {
  const { hydrateHistoryAttachmentsForModel } = await import('../../src/main/chat/chat-attachment-parts.mjs')
  const sent = []
  const persisted = []
  const consumer = createTurnUserMessageConsumer({
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => { persisted.push({ kind, payload }); return { eventId: 99 } },
    threadId: 'thread-inline',
    turnId: 'turn-inline',
  })
  const largeBase64 = 'A'.repeat(15_000)
  const oversizedBase64 = 'B'.repeat(800_000)
  consumer({
    clientMessageId: 'inline-chunk-1',
    text: 'Check this paste',
    delivery: 'next_step',
    round: 2,
    userContentParts: [
      { type: 'image', mediaType: 'image/png', filename: 'paste.png', image: `data:image/png;base64,${largeBase64}` },
      { type: 'image', mediaType: 'image/png', filename: 'huge.png', image: `data:image/png;base64,${oversizedBase64}` },
    ],
  })
  const storedParts = persisted[0].payload.meta.userContentParts
  assert.equal(storedParts.length, 1, 'oversized uncached inline image must be capped/dropped')
  assert.equal(storedParts[0].image, undefined, 'large inline image must not be stored whole')
  assert.ok(Array.isArray(storedParts[0].imageChunks) && storedParts[0].imageChunks.length === 3)
  assert.equal(storedParts[0].filename, 'paste.png')
  assert.deepEqual(sent[0].payload.attachments, storedParts)

  const hydrated = await hydrateHistoryAttachmentsForModel([{
    role: 'user',
    content: [{ type: 'text', text: 'Check this paste' }, storedParts[0]],
  }])
  assert.equal(hydrated[0].content[1].image, largeBase64)
  assert.equal(hydrated[0].content[1].filename, 'paste.png')
})

test('a drained mid-turn message carries the event id the timeline recorded for it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-midturn-source-'))
  process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
  const { closeDb } = await import('../../src/main/memory/db.mjs')
  const { registerProject, createThread } = await import('../../src/main/workspace/workspace-store.mjs')
  const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
  try {
    const { project } = registerProject(path.join(root, 'project'))
    const { thread } = createThread(project.id, 'Mid-turn source')
    const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId: thread.id, turnId: 'turn' })
    const recorded = []
    const persistTimelineEvent = (kind, options) => { const result = writer.persistTimelineEvent(kind, options); recorded.push(result.event); return result }
    const run = createRun()
    attachTurnUserMessageConsumer(run, createTurnUserMessageConsumer({ persistTimelineEvent, threadId: thread.id, turnId: 'turn' }))
    await submitTurnUserMessage(run, { clientMessageId: 'm1', text: 'Use two helpers' })
    const history = [{ role: 'user', content: 'Build it' }, { role: 'assistant', content: '' }, { role: 'tool', content: 'done' }]
    await drainTurnUserMessagesIntoHistory(run, history, { round: 3 })
    assert.equal(recorded[0]?.kind, 'midturn_user_message')
    assert.ok(recorded[0].eventId > 0)
    // The row and its record are one request: a checkpoint that covers the record covers the row.
    assert.equal(history.at(-1).addomHistory.sourceEventId, recorded[0].eventId)
  } finally { closeDb(); fs.rmSync(root, { recursive: true, force: true }) }
})
