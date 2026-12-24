import test from 'node:test'
import assert from 'node:assert/strict'
import { createTerminalOutputCoalescer } from '../../src/main/ipc-handlers/terminal-output-coalescer.mjs'

function harness(options = {}) {
  const delivered = []
  const timers = new Map()
  let next = 1
  let sessionReads = 0
  const coalescer = createTerminalOutputCoalescer((event) => delivered.push(event), {
    setTimer: (callback) => { const id = next++; timers.set(id, callback); return id },
    clearTimer: (id) => timers.delete(id),
    ...options,
  })
  const frame = (sessionId, sequence, data) => ({
    type: 'data', sessionId, chunk: { sequence, data, cols: 80, rows: 24 },
    get session() { sessionReads += 1; return { id: sessionId, outputSequence: sequence } },
  })
  const tick = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback() } }
  return { coalescer, delivered, frame, tick, get sessionReads() { return sessionReads } }
}

test('output frames of one session inside the window are sent as one, building the session once', () => {
  const h = harness()
  for (let sequence = 1; sequence <= 50; sequence += 1) h.coalescer.push(h.frame('a', sequence, `${sequence};`))
  assert.equal(h.delivered.length, 0)
  h.tick()
  assert.equal(h.delivered.length, 1)
  assert.equal(h.delivered[0].chunk.data, Array.from({ length: 50 }, (_, index) => `${index + 1};`).join(''))
  assert.equal(h.delivered[0].chunk.sequence, 50)
  assert.equal(h.delivered[0].session.outputSequence, 50)
  assert.equal(h.sessionReads, 1)
})

test('another event of the session, an attach flush or the size cap sends held output first', () => {
  const h = harness({ maxChars: 6 })
  h.coalescer.push(h.frame('a', 1, 'abc'))
  h.coalescer.push(h.frame('b', 1, 'zz'))
  h.coalescer.push({ type: 'exit', sessionId: 'a' })
  h.coalescer.push(h.frame('b', 2, 'yyyyy'))
  h.coalescer.flush('b')
  assert.deepEqual(h.delivered.map((event) => `${event.sessionId}:${event.type}:${event.chunk?.data ?? ''}`), [
    'a:data:abc', 'a:exit:', 'b:data:zz', 'b:data:yyyyy',
  ])
})

test('a joined frame carries the session only when more than its output counters changed', () => {
  const delivered = []
  const timers = []
  const coalescer = createTerminalOutputCoalescer((event) => delivered.push(event), {
    setTimer: (callback) => { timers.push(callback); return timers.length }, clearTimer: () => {},
  })
  const frame = (sequence, status) => ({
    type: 'data', sessionId: 's', chunk: { sequence, data: String(sequence) },
    session: { id: 's', status, outputSequence: sequence, updatedAt: sequence, lastActivityAt: sequence },
  })
  coalescer.push(frame(1, 'running'))
  coalescer.flush('s')
  coalescer.push(frame(2, 'running'))
  coalescer.flush('s')
  coalescer.push(frame(3, 'idle'))
  coalescer.flush('s')
  coalescer.push({ type: 'exit', sessionId: 's', session: { id: 's', status: 'exited' } })
  coalescer.push(frame(4, 'exited'))
  coalescer.flush('s')
  assert.deepEqual(delivered.map((event) => event.session?.status ?? null), ['running', null, 'idle', 'exited', null])
  assert.ok(!('session' in delivered[1]))
})

test('a new subscriber gets the session on its first frame again', () => {
  const delivered = []
  const coalescer = createTerminalOutputCoalescer((event) => delivered.push(event), {
    setTimer: () => 1, clearTimer: () => {},
  })
  const frame = (sequence) => ({
    type: 'data', sessionId: 's', chunk: { sequence, data: String(sequence) },
    session: { id: 's', status: 'running', outputSequence: sequence },
  })
  coalescer.push(frame(1))
  coalescer.flush('s')
  coalescer.resendSession('s')
  coalescer.push(frame(2))
  coalescer.flush('s')
  coalescer.resendSession()
  coalescer.push(frame(3))
  coalescer.flush('s')
  assert.deepEqual(delivered.map((event) => event.session?.id ?? null), ['s', 's', 's'])
})
