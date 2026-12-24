import test from 'node:test'
import assert from 'node:assert/strict'
import { createStreamChunkCoalescer } from '../../src/main/chat/stream-chunk-coalescer.mjs'

function harness(options = {}) {
  const sent = []
  const timers = new Map()
  let next = 1
  const send = createStreamChunkCoalescer((channel, payload) => sent.push([channel, payload]), {
    setTimer: (callback) => { const id = next++; timers.set(id, callback); return id },
    clearTimer: (id) => timers.delete(id),
    ...options,
  })
  const tick = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback() } }
  return { send, sent, tick, timers }
}

const piece = (chunk, sequence, extra = {}) => ({ threadId: 't', turnId: 'u', round: 1, chunk, sequence, emittedAt: 1000 + sequence, ...extra })

test('pieces of one stream inside the window go out as one message', () => {
  const { send, sent, tick } = harness()
  for (let index = 1; index <= 40; index += 1) send('chat:chunk', piece(`w${index} `, index))
  assert.equal(sent.length, 0)
  tick()
  assert.equal(sent.length, 1)
  assert.equal(sent[0][1].chunk, Array.from({ length: 40 }, (_, index) => `w${index + 1} `).join(''))
  assert.equal(sent[0][1].sequence, 40)
  assert.equal(sent[0][1].emittedAt, 1001)
})

test('another message sends what is held first, so order is kept', () => {
  const { send, sent } = harness()
  send('chat:chunk', piece('a', 1))
  send('chat:reasoning-chunk', piece('r', 2, { reasoningSegment: 0 }))
  send('chat:tool-output', piece('o', 3, { stepId: 's', stream: 'stdout' }))
  send('chat:tool-output', piece('e', 4, { stepId: 's', stream: 'stderr' }))
  send('chat:done', { full: 'a' })
  assert.deepEqual(sent.map(([channel, payload]) => `${channel}:${payload.chunk ?? payload.full}`), [
    'chat:chunk:a', 'chat:reasoning-chunk:r', 'chat:tool-output:o', 'chat:tool-output:e', 'chat:done:a',
  ])
})

test('a boundary piece, a flush request, a different segment or the size cap starts a new message', () => {
  const { send, sent, tick } = harness({ maxChars: 10 })
  send('chat:reasoning-chunk', piece('one', 1, { reasoningSegment: 0 }))
  send('chat:reasoning-chunk', piece('two', 2, { reasoningSegment: 0, boundaryBefore: true }))
  send('chat:reasoning-chunk', piece('three', 3, { reasoningSegment: 1 }))
  send('chat:reasoning-chunk', { threadId: 't', flushPending: true })
  send('chat:chunk', piece('12345678', 4))
  send('chat:chunk', piece('90abc', 5))
  tick()
  assert.deepEqual(sent.map(([, payload]) => payload.chunk ?? 'flush'), ['one', 'two', 'three', 'flush', '12345678', '90abc'])
})
