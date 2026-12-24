import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { createLoopState } from '../../src/main/chat/chat-turn-state.mjs'
import { hasActiveToolResultScopes, isToolResultScopeActive } from '../../src/main/tools/tool-result-active-scopes.mjs'

const entrypoint = await import('../../src/main/ipc-handlers/chat-stream-entrypoint.mjs').catch(() => ({}))

for (const order of [['old', 'new'], ['new', 'old']]) {
  test(`replaced runs settle and release scopes through their own stream owner: ${order.join(' first, then ')}`, async () => {
    const registry = createChatRunRegistry({ hasTerminal: () => true })
    const releases = {}, runs = {}, handlers = {}
    const start = (name) => entrypoint.runChatStreamWithFailureBoundary({
      event: { sender: { id: 7 } }, payload: { threadId: 'replacement-thread', turnId: name }, runRegistry: registry,
      handleStream: async (_event, payload) => {
        runs[name] = registry.register(createLoopState({ loopKey: '7:replacement-thread',
          activeThreadId: payload.threadId, activeTurnId: payload.turnId, abortController: new AbortController() }))
        await new Promise(resolve => { releases[name] = resolve })
      },
    })
    handlers.old = start('old')
    handlers.new = start('new')
    try {
      assert.equal(runs.old.abortController.signal.aborted, true)
      assert.equal(isToolResultScopeActive(runs.old), true)
      assert.equal(isToolResultScopeActive(runs.new), true)
      const [first, second] = order
      releases[first]()
      await handlers[first]
      assert.equal(runs[first].settled, true)
      assert.equal(isToolResultScopeActive(runs[first]), false)
      assert.equal(runs[second].settled, false)
      assert.equal(isToolResultScopeActive(runs[second]), true)
      assert.equal(registry.activeLoops.get(runs.new.loopKey), first === 'old' ? runs.new : undefined)
      assert.deepEqual(registry.select(), [runs[second]])
      releases[second]()
      await handlers[second]
      await Promise.all([runs.old.settledPromise, runs.new.settledPromise])
      assert.deepEqual(registry.select(), [])
      assert.equal(registry.activeLoops.size, 0)
      assert.equal(hasActiveToolResultScopes(), false)
    } finally {
      releases.old(); releases.new()
      await Promise.all(Object.values(handlers))
      for (const run of Object.values(runs)) registry.settle(run.loopKey, run)
    }
  })
}

test('chat stream entrypoint converts setup exceptions into a canonical failed turn and settles an orphaned run', async () => {
  assert.equal(typeof entrypoint.runChatStreamWithFailureBoundary, 'function')

  const run = { loopKey: '7:thread-1', threadId: 'thread-1', turnId: 'turn-1' }
  const committed = []
  const settled = []
  await entrypoint.runChatStreamWithFailureBoundary({
    event: { sender: { id: 7, isDestroyed: () => false } },
    payload: {
      projectId: 'project-1',
      threadId: 'thread-1',
      turnId: 'turn-1',
      assistantMessageId: 'assistant-1',
      providerId: 'openai',
      model: 'gpt-test',
    },
    runRegistry: {
      select: () => [run],
      settle: (loopKey, activeRun) => settled.push({ loopKey, activeRun }),
    },
    handleStream: async () => {
      throw new Error('delivery setup exploded')
    },
    createDelivery: () => ({
      commitFailureTurn: (failure) => committed.push(failure),
    }),
  })

  assert.equal(committed.length, 1)
  assert.equal(committed[0].message, 'ADDOM could not start this turn. Please try again.')
  assert.match(committed[0].reason, /chat_stream_setup_failure.*delivery setup exploded/i)
  assert.equal(committed[0].errorMeta.failureStage, 'stream_setup')
  assert.equal(committed[0].errorMeta.reason, 'stream_setup_failed')
  assert.match(committed[0].errorMeta.technicalDetails, /delivery setup exploded/)
  assert.deepEqual(settled, [{ loopKey: '7:thread-1', activeRun: run }])
})

test('chat stream entrypoint does not emit a fallback failure after a successful stream', async () => {
  assert.equal(typeof entrypoint.runChatStreamWithFailureBoundary, 'function')
  let failureDeliveries = 0

  await entrypoint.runChatStreamWithFailureBoundary({
    event: { sender: { id: 7, isDestroyed: () => false } },
    payload: { threadId: 'thread-1', turnId: 'turn-1' },
    runRegistry: { select: () => [] },
    handleStream: async () => {},
    createDelivery: () => {
      failureDeliveries += 1
      return { commitFailureTurn: () => {} }
    },
  })

  assert.equal(failureDeliveries, 0)
})

test('chat stream entrypoint assigns one turn id when the payload omits it', async () => {
  assert.equal(typeof entrypoint.runChatStreamWithFailureBoundary, 'function')
  let handledTurnId = ''
  let reportedTurnId = ''

  await entrypoint.runChatStreamWithFailureBoundary({
    event: { sender: { id: 7, isDestroyed: () => false } },
    payload: { threadId: 'thread-1' },
    runRegistry: { select: () => [], settle: () => {} },
    handleStream: async (_event, payload) => {
      handledTurnId = payload.turnId
      throw new Error('setup failed after run registration')
    },
    createDelivery: ({ activeTurnId }) => {
      reportedTurnId = activeTurnId
      return { commitFailureTurn: () => {} }
    },
  })

  assert.match(handledTurnId, /^turn_setup_/)
  assert.equal(reportedTurnId, handledTurnId)
})
