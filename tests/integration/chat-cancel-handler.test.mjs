import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { registerChatCancelHandler } from '../../src/main/chat/chat-cancel-handler.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { attachTurnUserMessageConsumer, setTurnUserMessageLiveDelivery, submitTurnUserMessage } from '../../src/main/chat/chat-turn-user-messages.mjs'

function createIpcMainMock() {
  const emitter = new EventEmitter()
  return {
    on(channel, handler) {
      emitter.on(channel, handler)
    },
    emit(channel, event, payload) {
      emitter.emit(channel, event, payload)
    },
  }
}

function createSender(id, { destroyed = false } = {}) {
  const sent = []
  return {
    id,
    send(channel, payload) {
      sent.push({ channel, payload })
    },
    isDestroyed() {
      return destroyed
    },
    sent,
  }
}

function registerLoop(runRegistry, sender, loop) {
  return runRegistry.register({
    cancelled: false,
    cancelReason: '',
    cancellationSent: false,
    cancellationLogged: false,
    windowId: String(sender.id),
    loopKey: `${sender.id}:${loop.threadId}`,
    ...loop,
  })
}

test('chat cancel aborts the active loop, emits cancellation events, and appends timeline markers', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const appendCalls = []
  let abortCount = 0
  const sender = createSender(42)

  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
  })

  const loop = registerLoop(runRegistry, sender, {
    abortController: { abort: () => { abortCount += 1 } },
    threadId: 'thread-1',
    turnId: 'turn-1',
  })

  ipcMain.emit('v1:chat:cancel', { sender })

  assert.equal(loop.cancelled, true)
  assert.equal(loop.cancelReason, 'Stop requested. Stopping after current action.')
  assert.equal(loop.cancellationSent, true)
  assert.equal(loop.cancellationLogged, true)
  assert.equal(abortCount, 1)
  assert.deepEqual(sender.sent.map((row) => row.channel), ['v1:chat:cancelled', 'v1:chat:turn-state'])
  assert.equal(appendCalls.length, 2)
  assert.equal(appendCalls[0].threadId, 'thread-1')
  assert.equal(appendCalls[0].event.kind, 'turn_cancelled')
  assert.equal(appendCalls[1].event.kind, 'chat_cancelled')
})

test('Stop aborts immediately but settles dispatched steering before returning messages through a terminal event', async () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const appendCalls = []
  const sender = createSender(43)
  const ordering = []
  let acknowledge
  registerChatCancelHandler({ ipcMain, runRegistry, appendEvent: (_threadId, event) => appendCalls.push(event) })
  const loop = registerLoop(runRegistry, sender, {
    abortController: new AbortController(), threadId: 'thread-steer', turnId: 'turn-steer',
  })
  const originalSend = sender.send
  sender.send = (channel, payload) => { ordering.push(channel); originalSend(channel, payload) }
  attachTurnUserMessageConsumer(loop, (message) => ordering.push(`consumed:${message.clientMessageId}`))
  setTurnUserMessageLiveDelivery(loop, async () => new Promise((resolve) => { acknowledge = resolve }))
  const steering = submitTurnUserMessage(loop, { clientMessageId: 'steer', text: 'change the plan' })
  await submitTurnUserMessage(loop, { clientMessageId: 'unread', text: 'later' })
  const payload = { threadId: loop.threadId, turnId: loop.turnId }
  ipcMain.emit('v1:chat:cancel', { sender }, payload)
  ipcMain.emit('v1:chat:cancel', { sender }, payload)
  try {
    assert.equal(loop.abortController.signal.aborted, true)
    assert.equal(loop.turnUserMessages.closed, true)
    assert.deepEqual(sender.sent, [], 'the queue must not return an accepted message before acknowledgement')
  } finally {
    acknowledge()
    await steering
    await new Promise(setImmediate)
    runRegistry.settle(loop.loopKey, loop)
  }
  assert.deepEqual(ordering, ['consumed:steer', 'v1:chat:cancelled', 'v1:chat:turn-state'])
  assert.equal(appendCalls.length, 2)
  assert.equal(loop.cancellationSent, true)
})

test('chat cancel is a no-op when no active loop exists for the sender', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const sender = createSender(77)
  let appendCount = 0

  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: () => { appendCount += 1 },
  })

  ipcMain.emit('v1:chat:cancel', { sender })

  assert.equal(sender.sent.length, 0)
  assert.equal(appendCount, 0)
})

test('chat cancel finalizes stale restored turns when no active loop exists', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const sender = createSender(78)
  const appendCalls = []

  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
  })

  ipcMain.emit('v1:chat:cancel', { sender }, {
    threadId: 'thread-stale',
    turnId: 'turn-stale',
  })

  assert.deepEqual(sender.sent.map((row) => row.channel), ['v1:chat:cancelled', 'v1:chat:turn-state'])
  assert.equal(sender.sent[0].payload.threadId, 'thread-stale')
  assert.equal(sender.sent[0].payload.turnId, 'turn-stale')
  assert.equal(sender.sent[1].payload.state, 'cancelled')
  assert.equal(appendCalls.length, 2)
  assert.equal(appendCalls[0].threadId, 'thread-stale')
  assert.equal(appendCalls[0].event.kind, 'turn_cancelled')
  assert.equal(appendCalls[0].event.turnId, 'turn-stale')
  assert.equal(appendCalls[1].event.kind, 'chat_cancelled')
})

test('a stop for a turn that already stopped or was interrupted settles the window and writes nothing', () => {
  for (const ending of ['cancelled', 'interrupted']) {
    const ipcMain = createIpcMainMock()
    const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
    const sender = createSender(80)
    const appendCalls = []
    registerChatCancelHandler({
      ipcMain,
      runRegistry,
      appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
      readTurnEnding: (threadId, turnId) => (threadId === 'thread-ended' && turnId === 'turn-ended' ? ending : ''),
    })
    ipcMain.emit('v1:chat:cancel', { sender }, { threadId: 'thread-ended', turnId: 'turn-ended' })
    assert.deepEqual(sender.sent.map((row) => row.channel), ['v1:chat:cancelled', 'v1:chat:turn-state'], ending)
    assert.equal(appendCalls.length, 0, ending)
  }
})

test('a stop for a turn that completed reports it completed and writes nothing', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const sender = createSender(81)
  const appendCalls = []
  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
    readTurnEnding: () => 'completed',
  })
  ipcMain.emit('v1:chat:cancel', { sender }, { threadId: 'thread-done', turnId: 'turn-done' })
  assert.deepEqual(sender.sent.map((row) => row.channel), ['v1:chat:turn-state'])
  assert.equal(sender.sent[0].payload.state, 'completed')
  assert.equal(appendCalls.length, 0)
})

test('a second stop for a restored turn finds the first one stored and writes nothing more', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const sender = createSender(82)
  const appendCalls = []
  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
    readTurnEnding: (threadId, turnId) => (appendCalls.some((row) => row.event.turnId === turnId && row.event.kind === 'turn_cancelled') ? 'cancelled' : ''),
  })
  ipcMain.emit('v1:chat:cancel', { sender }, { threadId: 'thread-restored', turnId: 'turn-restored' })
  ipcMain.emit('v1:chat:cancel', { sender }, { threadId: 'thread-restored', turnId: 'turn-restored' })
  assert.deepEqual(appendCalls.map((row) => row.event.kind), ['turn_cancelled', 'chat_cancelled'])
})

test('chat cancel does not duplicate notifications or timeline events on repeated cancel requests', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const appendCalls = []
  const sender = createSender(91)

  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
  })

  registerLoop(runRegistry, sender, {
    abortController: { abort: () => {} },
    threadId: 'thread-repeat',
    turnId: 'turn-repeat',
  })

  ipcMain.emit('v1:chat:cancel', { sender })
  ipcMain.emit('v1:chat:cancel', { sender })

  assert.equal(sender.sent.length, 2)
  assert.equal(appendCalls.length, 2)
  assert.equal(appendCalls[0].event.kind, 'turn_cancelled')
  assert.equal(appendCalls[1].event.kind, 'chat_cancelled')
})

test('chat cancel still records timeline cancellation when the sender is already destroyed', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const appendCalls = []
  let abortCount = 0
  const sender = createSender(123, { destroyed: true })

  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
  })

  const loop = registerLoop(runRegistry, sender, {
    abortController: { abort: () => { abortCount += 1 } },
    threadId: 'thread-dead-sender',
    turnId: 'turn-dead-sender',
  })

  ipcMain.emit('v1:chat:cancel', { sender })

  assert.equal(loop.cancelled, true)
  assert.equal(loop.cancellationSent, false)
  assert.equal(loop.cancellationLogged, true)
  assert.equal(abortCount, 1)
  assert.equal(sender.sent.length, 0)
  assert.equal(appendCalls.length, 2)
})

test('chat cancel annotates write-intent turns that were stopped before any file changes landed', () => {
  const ipcMain = createIpcMainMock()
  const runRegistry = createChatRunRegistry({ settleTimeoutMs: 1 })
  const appendCalls = []
  const sender = createSender(222)

  registerChatCancelHandler({
    ipcMain,
    runRegistry,
    appendEvent: (threadId, event) => appendCalls.push({ threadId, event }),
  })

  registerLoop(runRegistry, sender, {
    abortController: { abort: () => {} },
    threadId: 'thread-no-write',
    turnId: 'turn-no-write',
    errorDiagnostics: {
      mode: 'execute',
      toolCallCount: 2,
      toolWorkflowWriteIntentDetected: true,
      toolWorkflowSuccessfulMutationCount: 0,
    },
  })

  ipcMain.emit('v1:chat:cancel', { sender })

  const turnStatePayload = sender.sent.find((row) => row.channel === 'v1:chat:turn-state')?.payload
  assert.match(String(turnStatePayload?.reason || ''), /^Stop requested\. Stopping after current action\./)
  assert.match(String(turnStatePayload?.reason || ''), /No file changes were applied before the turn was stopped\./)
  assert.equal(turnStatePayload?.writeIntentWithoutMutation, true)
  assert.equal(
    appendCalls[0]?.event?.meta?.recoveryNote,
    'No file changes were applied before the turn was stopped.',
  )
})
