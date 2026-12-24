import test from 'node:test'
import assert from 'node:assert/strict'
import { createAgentStreamEventRouter } from '../../src/main/moa/agent-runtime-stream-events.mjs'

function fixture(onEvent) {
  const events = []
  const timers = new Map()
  let sequence = 0
  const router = createAgentStreamEventRouter(onEvent || (event => events.push(event)), {
    setTimer: callback => { const id = ++sequence; timers.set(id, callback); return id },
    clearTimer: id => timers.delete(id),
  })
  return { router, events, timers }
}

test('reasoning bursts persist once per interval and preserve every delta', async () => {
  const { router, events, timers } = fixture()
  for (let index = 0; index < 1000; index++) router.route({ kind: 'reasoning', payload: { delta: ' a' } })
  assert.equal(timers.size, 1)
  assert.equal(events.length, 0)
  const [id, callback] = timers.entries().next().value
  timers.delete(id); callback()
  await router.drain()
  assert.equal(events.length, 1)
  assert.equal(events[0].payload.delta, ' a'.repeat(1000))
})

test('reasoning flushes before boundaries, snapshots, tools and final draining', async () => {
  const { router, events, timers } = fixture()
  router.route({ kind: 'reasoning', payload: { delta: 'first' } })
  router.route({ kind: 'reasoning_boundary', payload: { boundary: 'end' } })
  router.route({ kind: 'reasoning', payload: { delta: 'second' } })
  router.route({ kind: 'reasoning', payload: { delta: 'authoritative', snapshot: true } })
  router.route({ kind: 'reasoning', payload: { delta: 'third' } })
  router.route({ kind: 'tool_started', payload: { toolCallId: 'tool' } })
  router.route({ kind: 'reasoning', payload: { delta: 'last' } })
  await router.drain()
  assert.deepEqual(events.map(event => [event.kind, event.payload.delta || event.payload.boundary || event.payload.toolCallId]), [
    ['reasoning', 'first'], ['reasoning_boundary', 'end'], ['reasoning', 'second'],
    ['reasoning', 'authoritative'], ['reasoning', 'third'], ['tool_started', 'tool'], ['reasoning', 'last'],
  ])
  assert.equal(timers.size, 0)
})

test('buffered persistence errors fail the authoritative drain', async () => {
  const { router, timers } = fixture(() => { throw new Error('persistence failed') })
  router.route({ kind: 'reasoning', payload: { delta: 'partial' } })
  await assert.rejects(router.drain(), /persistence failed/)
  assert.equal(timers.size, 0)
})

test('a fast large burst stays inside the persisted delta size limit without losing text', async () => {
  const events = []
  const { router } = fixture(event => {
    assert.ok(event.payload.delta.length <= 200000, 'the canonical event delta size limit still applies')
    events.push(event)
  })
  const chunk = 'x'.repeat(1000)
  for (let index = 0; index < 250; index++) router.route({ kind: 'reasoning', payload: { delta: chunk } })
  await router.drain()
  assert.equal(events.map(event => event.payload.delta).join(''), chunk.repeat(250))
})

test('assistant text is buffered like reasoning, keeping order across kinds and presentations', async () => {
  const { router, events, timers } = fixture()
  for (let index = 0; index < 500; index++) router.route({ kind: 'assistant_delta', payload: { delta: 'b', presentation: 'internal' } })
  assert.equal(events.length, 0)
  assert.equal(timers.size, 1)
  router.route({ kind: 'reasoning', payload: { delta: 'think' } })
  router.route({ kind: 'assistant_delta', payload: { delta: 'x', presentation: 'internal' } })
  router.route({ kind: 'assistant_delta', payload: { delta: 'y', presentation: 'user' } })
  router.route({ kind: 'tool_started', payload: { toolCallId: 'tool' } })
  await router.drain()
  assert.deepEqual(events.map(event => [event.kind, event.payload.delta || event.payload.toolCallId, event.payload.presentation]), [
    ['assistant_delta', 'b'.repeat(500), 'internal'], ['reasoning', 'think', undefined],
    ['assistant_delta', 'x', 'internal'], ['assistant_delta', 'y', 'user'], ['tool_started', 'tool', undefined],
  ])
  assert.equal(timers.size, 0)
})

test('commentary bursts are merged like reasoning and flush before a different kind', async () => {
  const { router, events, timers } = fixture()
  for (let index = 0; index < 50; index++) router.route({ kind: 'commentary', payload: { delta: 'c' } })
  assert.equal(events.length, 0)
  assert.equal(timers.size, 1)
  router.route({ kind: 'assistant_delta', payload: { delta: 'answer' } })
  await router.drain()
  assert.deepEqual(events.map((event) => [event.kind, event.payload.delta]), [['commentary', 'c'.repeat(50)], ['assistant_delta', 'answer']])
})
