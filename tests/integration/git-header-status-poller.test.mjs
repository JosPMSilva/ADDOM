import test from 'node:test'
import assert from 'node:assert/strict'
import { createGitHeaderStatusPoller, GIT_HEADER_POLL_MS } from '../../src/renderer/store/git-header-status-poller.mjs'

function harness({ paused = () => false } = {}) {
  const calls = []
  const statuses = []
  const timers = new Map()
  let next = 0
  const poller = createGitHeaderStatusPoller({
    fetchStatus: async (folder) => { calls.push(folder); return { ok: true, branch: 'main', files: calls.length } },
    onStatus: (folder, status) => statuses.push([folder, status?.files ?? null]),
    isPaused: paused,
    setTimer: (callback, ms) => { next += 1; timers.set(next, { callback, ms }); return next },
    clearTimer: (id) => timers.delete(id),
  })
  const tick = async () => { for (const { callback } of timers.values()) callback(); await new Promise((resolve) => setImmediate(resolve)) }
  return { poller, calls, statuses, timers, tick }
}

test('the header chip and the Git panel share one check per folder and interval', async () => {
  const h = harness()
  const releaseChip = h.poller.watch('/repo')
  const releasePanel = h.poller.watch('/repo')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(h.calls, ['/repo'], 'one first read for both views')
  assert.equal(h.timers.size, 1)
  assert.equal([...h.timers.values()][0].ms, GIT_HEADER_POLL_MS)
  await h.tick()
  assert.equal(h.calls.length, 2)
  releaseChip()
  assert.equal(h.timers.size, 1, 'the panel still follows the folder')
  releasePanel()
  assert.equal(h.timers.size, 0)
})

test('no check runs while paused (hidden window or a streaming reply); the end of a pause catches up', async () => {
  let paused = false
  const h = harness({ paused: () => paused })
  h.poller.watch('/repo')
  await new Promise((resolve) => setImmediate(resolve))
  paused = true
  await h.tick()
  await h.tick()
  assert.equal(h.calls.length, 1)
  paused = false
  await h.poller.refreshAll()
  assert.equal(h.calls.length, 2)
  assert.deepEqual(h.statuses.at(-1), ['/repo', 2])
})
