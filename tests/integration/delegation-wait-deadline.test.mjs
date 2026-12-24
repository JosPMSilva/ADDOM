import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalQueueClock, startLocalAwareTimeout, withDelegationUserWait } from '../../src/main/agents/local-model-activity.mjs'

test('overlapping user and local waits exclude their union, then productive time expires', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const clock = createLocalQueueClock()
  let expired = false
  const stop = startLocalAwareTimeout(clock, 100, () => { expired = true })
  try {
    t.mock.timers.tick(20)
    const endApproval = clock.beginWait()
    t.mock.timers.tick(40)
    const endBudget = clock.beginWait()
    clock.setWaiting(true)
    t.mock.timers.tick(1000)
    endApproval(); endApproval()
    clock.setWaiting(false)
    t.mock.timers.tick(1000)
    assert.equal(expired, false)
    assert.equal(clock.waitedMs(), 2040)
    endBudget()
    t.mock.timers.tick(79)
    assert.equal(expired, false)
    t.mock.timers.tick(1)
    assert.equal(expired, true)
  } finally { stop() }
})

test('approval rejection releases the pause without counting another approval twice', async () => {
  let now = 0, release
  const clock = createLocalQueueClock(() => now)
  const second = withDelegationUserWait(clock, () => new Promise(resolve => { release = resolve }))
  const failure = withDelegationUserWait(clock, async () => { now = 50; throw new Error('Cancelled') })
  await assert.rejects(failure, /Cancelled/)
  now = 100
  assert.equal(clock.waitedMs(), 100)
  release()
  await second
  now = 200
  assert.equal(clock.waitedMs(), 100)
  assert.equal(clock.isWaiting(), false)
})
