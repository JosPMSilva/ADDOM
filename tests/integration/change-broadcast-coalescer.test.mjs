import test from 'node:test'
import assert from 'node:assert/strict'
import { createChangeBroadcastCoalescer } from '../../src/main/workspace/change-broadcast-coalescer.mjs'

function harness() {
  const sent = []
  const timers = []
  const coalescer = createChangeBroadcastCoalescer({
    send: (payload) => sent.push(payload),
    setTimer: (fn) => { timers.push(fn); return { id: timers.length } },
    clearTimer: () => {},
  })
  return { sent, timers, coalescer }
}

test('a burst sends each changed path once, with its latest event, in one flush', () => {
  const { sent, timers, coalescer } = harness()
  coalescer.push({ projectPath: '/p', filePath: 'a.js', eventType: 'change', changedAt: 1 })
  coalescer.push({ projectPath: '/p', filePath: 'b.js', eventType: 'rename', changedAt: 2 })
  coalescer.push({ projectPath: '/p', filePath: 'A.js', eventType: 'rename', changedAt: 3 })
  assert.equal(timers.length, 1)
  assert.deepEqual(sent, [])
  timers[0]()
  assert.deepEqual(sent.map((p) => [p.filePath, p.changedAt]), [['b.js', 2], ['A.js', 3]])
  coalescer.push({ projectPath: '/p', filePath: 'c.js' })
  assert.equal(timers.length, 2)
})

test('dispose drops pending events', () => {
  const { sent, coalescer } = harness()
  coalescer.push({ projectPath: '/p', filePath: 'a.js' })
  coalescer.dispose()
  coalescer.flush()
  assert.deepEqual(sent, [])
})
