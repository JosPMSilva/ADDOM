import test from 'node:test'
import assert from 'node:assert/strict'

import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { createLoopState } from '../../src/main/chat/chat-turn-state.mjs'
import { createTurnLifecycle } from '../../src/main/chat/turn-lifecycle.mjs'

test('normal quit preserves interruption when the aborted provider later reports cancellation', async () => {
  const events = []
  const registry = createChatRunRegistry({ appendEvent: (_thread, event) => events.push(event),
    hasTerminal: () => events.some(event => ['turn_completed', 'turn_cancelled', 'turn_interrupted'].includes(event.kind)) })
  const run = createRun({ loopKey: 'quit', projectId: 'project', threadId: 'thread', turnId: 'turn' })
  registry.register(run)
  const lifecycle = createTurnLifecycle({
    loop: run, threadId: run.threadId, turnId: run.turnId,
    send: () => {}, persistTimelineEvent: (kind, event) => events.push({ ...event, kind }),
  })
  lifecycle.sendTurnState('started', { startedAt: Date.now() - 30_000 })
  run.abortController.signal.addEventListener('abort', () => {
    lifecycle.sendCancelled(run.cancelReason)
    registry.settle(run.loopKey, run)
  })
  await registry.interruptAndWait()
  assert.deepEqual(events.map((event) => event.kind), ['turn_started', 'turn_interrupted'])
  assert.equal(run.abortController.signal.reason, 'application_quit')
  assert.ok(events[1].meta.finishedAt - events[1].meta.startedAt >= 30_000)
})

function createRun({
  loopKey,
  projectId,
  threadId,
  turnId,
  providerId = 'openai',
  model = 'gpt-5',
} = {}) {
  return createLoopState({
    activeProjectId: projectId,
    activeThreadId: threadId,
    activeTurnId: turnId,
    windowId: '1',
    loopKey,
    providerId,
    model,
    permissionMode: 'ask',
    abortController: new AbortController(),
  })
}

test('chat run registry keeps different thread owners active at the same time', () => {
  const registry = createChatRunRegistry()
  const runA = createRun({
    loopKey: '1:thread-a',
    projectId: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-a',
  })
  const runB = createRun({
    loopKey: '1:thread-b',
    projectId: 'project-b',
    threadId: 'thread-b',
    turnId: 'turn-b',
    providerId: 'anthropic',
    model: 'claude-sonnet-4-5',
  })

  registry.register(runA)
  registry.register(runB)

  assert.deepEqual(registry.list(), [
    {
      loopKey: '1:thread-a',
      windowId: '1',
      projectId: 'project-a',
      threadId: 'thread-a',
      turnId: 'turn-a',
      providerId: 'openai',
      model: 'gpt-5',
      permissionMode: 'ask',
    },
    {
      loopKey: '1:thread-b',
      windowId: '1',
      projectId: 'project-b',
      threadId: 'thread-b',
      turnId: 'turn-b',
      providerId: 'anthropic',
      model: 'claude-sonnet-4-5',
      permissionMode: 'ask',
    },
  ])
  assert.equal(runA.abortController.signal.aborted, false)
  assert.equal(runB.abortController.signal.aborted, false)
})

test('chat run registry refuses new runs while application work is quiescing', () => {
  const registry = createChatRunRegistry({
    assertWorkStartAllowed() {
      const error = new Error('Application is preparing to update.')
      error.code = 'application_quiescing'
      throw error
    },
  })

  assert.throws(() => registry.register(createRun({
    loopKey: '1:thread-blocked',
    projectId: 'project-blocked',
    threadId: 'thread-blocked',
    turnId: 'turn-blocked',
  })), (error) => error?.code === 'application_quiescing')
  assert.deepEqual(registry.list(), [])
})

test('registering a newer run only replaces the same loop key', () => {
  const registry = createChatRunRegistry()
  const oldA = createRun({
    loopKey: '1:thread-a',
    projectId: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-a-old',
  })
  const runB = createRun({
    loopKey: '1:thread-b',
    projectId: 'project-b',
    threadId: 'thread-b',
    turnId: 'turn-b',
  })
  const newA = createRun({
    loopKey: '1:thread-a',
    projectId: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-a-new',
  })

  registry.register(oldA)
  registry.register(runB)
  registry.register(newA)

  assert.equal(oldA.cancelled, true)
  assert.equal(oldA.abortController.signal.aborted, true)
  assert.equal(runB.cancelled, false)
  assert.equal(runB.abortController.signal.aborted, false)
  assert.deepEqual(registry.list().map((run) => run.turnId), ['turn-a-new', 'turn-b'])
})

test('targeted cancellation waits for the matched run and leaves other runs active', async () => {
  const registry = createChatRunRegistry({ settleTimeoutMs: 100 })
  const runA = createRun({
    loopKey: '1:thread-a',
    projectId: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-a',
  })
  const runB = createRun({
    loopKey: '1:thread-b',
    projectId: 'project-b',
    threadId: 'thread-b',
    turnId: 'turn-b',
  })
  registry.register(runA)
  registry.register(runB)

  const cancellation = registry.cancelAndWait(
    { projectId: 'project-b', threadId: 'thread-b' },
    { reason: 'Stopped for test.' },
  )
  assert.equal(runA.abortController.signal.aborted, false)
  assert.equal(runB.abortController.signal.aborted, true)

  registry.settle(runB.loopKey, runB)
  const result = await cancellation

  assert.equal(result.ok, true)
  assert.equal(result.matched, 1)
  assert.equal(result.settled, 1)
  assert.equal(result.timedOut, 0)
  assert.deepEqual(registry.list().map((run) => run.threadId), ['thread-a'])
})

test('settling an older replaced run never removes its replacement', async () => {
  const registry = createChatRunRegistry()
  const oldRun = createRun({
    loopKey: '1:thread-a',
    projectId: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-old',
  })
  const replacement = createRun({
    loopKey: '1:thread-a',
    projectId: 'project-a',
    threadId: 'thread-a',
    turnId: 'turn-new',
  })
  registry.register(oldRun)
  registry.register(replacement)

  registry.settle(oldRun.loopKey, oldRun)

  assert.deepEqual(registry.list().map((run) => run.turnId), ['turn-new'])
  assert.equal(await oldRun.settledPromise, undefined)
})

test('shutdown still waits for a replaced owner after its replacement settles', async () => {
  const registry = createChatRunRegistry({ hasTerminal: () => true, settleTimeoutMs: 5 })
  const oldRun = createRun({ loopKey: 'replaced', threadId: 'thread', turnId: 'old' })
  const replacement = createRun({ loopKey: 'replaced', threadId: 'thread', turnId: 'new' })
  registry.register(oldRun)
  registry.register(replacement)
  registry.settle(replacement.loopKey, replacement)
  try {
    assert.deepEqual(registry.list(), [])
    const result = await registry.interruptAndWait()
    assert.equal(result.ok, false)
    assert.equal(result.matched, 1)
    assert.equal(result.timedOut, 1)
    assert.equal(oldRun.settled, false)
  } finally { registry.settle(oldRun.loopKey, oldRun) }
  assert.deepEqual(registry.select(), [])
})
