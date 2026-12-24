import test from 'node:test'
import assert from 'node:assert/strict'

import useTerminalStore from '../../src/renderer/store/useTerminalStore.js'
import { createSessionEventBatcher } from '../../src/renderer/store/terminal-store-shared.js'
import useAppStore from '../../src/renderer/store/useAppStore.js'

test.afterEach(async () => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useTerminalStore.getState().resetState()
  await useTerminalStore.getState().disposeSubscriptions()
})

test('queued terminal events reach the store as one list', async () => {
  const calls = []
  const queue = createSessionEventBatcher((events) => calls.push(events.map((event) => event.chunk.data)))
  queue({ type: 'data', sessionId: 'a', chunk: { data: '1', sequence: 1 } })
  queue({ type: 'data', sessionId: 'a', chunk: { data: '2', sequence: 2 } })
  queue({ type: 'data', sessionId: 'b', chunk: { data: '3', sequence: 1 } })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(calls, [['1', '2', '3']])
})

test('a batch of output frames from two sessions is one store update', () => {
  useAppStore.getState().setActiveThreadId('thread-on')
  useTerminalStore.setState({ sessions: [
    { id: 'a', threadId: 'thread-on', status: 'running' },
    { id: 'b', threadId: 'thread-off', status: 'running' },
  ] })
  let updates = 0
  const stop = useTerminalStore.subscribe(() => { updates += 1 })
  const session = { id: 'a', threadId: 'thread-on', status: 'running', outputSequence: 1 }
  useTerminalStore.getState().applySessionEvents([
    { type: 'data', sessionId: 'a', session, chunk: { data: 'out ', sequence: 1 } },
    { type: 'data', sessionId: 'b', chunk: { data: 'err ', sequence: 1 } },
    { type: 'data', sessionId: 'a', chunk: { data: 'more', sequence: 2 } },
  ])
  stop()
  const state = useTerminalStore.getState()
  assert.equal(updates, 1)
  assert.equal(state.rawOutputBySessionId.a.rawOutput, 'out more')
  assert.equal(state.rawOutputBySessionId.b.rawOutput, 'err ')
  // A frame without a session keeps the stored one and still marks output on a thread not in view.
  assert.equal(state.sessions.find((entry) => entry.id === 'b').hasUnreadOutput, true)
  assert.equal(state.sessions.find((entry) => entry.id === 'b').status, 'running')
})
