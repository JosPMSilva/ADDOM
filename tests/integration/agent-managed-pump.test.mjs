import test from 'node:test'
import assert from 'node:assert/strict'
import { createManagedPump } from '../../src/main/agents/agent-managed-pump.mjs'

function setup() {
  const queue = []
  const launched = []
  const activeExecutions = new Map()
  let releaseParent = null
  activeExecutions.set('parent', new Promise((resolve) => { releaseParent = resolve }))
  const pump = createManagedPump({
    activeExecutions,
    claimNext: () => queue.shift() || null,
    launch: (entry) => {
      launched.push(entry.attemptId)
      activeExecutions.set(entry.attemptId, new Promise(() => {}))
    },
  })
  return { queue, launched, activeExecutions, pump, releaseParent: () => releaseParent() }
}

test('a child queued while its parent runs starts without waiting for the parent to settle', async () => {
  const state = setup()
  let parentSettled = false
  const pumping = state.pump.pumpUntil(() => state.launched.includes('child'))
  await Promise.resolve()
  assert.deepEqual(state.launched, [])
  state.queue.push({ attemptId: 'child' })
  state.pump.wake()
  await pumping
  assert.deepEqual(state.launched, ['child'])
  assert.equal(parentSettled, false)
  parentSettled = true
  state.releaseParent()
})

test('every waiting pump wakes and each queued entry launches once', async () => {
  const state = setup()
  const first = state.pump.pumpUntil(() => state.launched.length >= 2)
  const second = state.pump.pumpUntil(() => state.launched.length >= 2)
  await Promise.resolve()
  state.queue.push({ attemptId: 'child-a' }, { attemptId: 'child-b' })
  state.pump.wake()
  await Promise.all([first, second])
  assert.deepEqual(state.launched, ['child-a', 'child-b'])
  state.releaseParent()
})

test('a pump with no queued work and no live execution still reports a stall', async () => {
  const pump = createManagedPump({ activeExecutions: new Map(), claimNext: () => null, launch: () => {} })
  await assert.rejects(pump.pumpUntil(() => false), /scheduler stalled/)
})
