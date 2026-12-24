import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createManagedRuntimeLifecycle,
} from '../../src/main/agents/agent-managed-runtime-lifecycle.mjs'

test('managed runtime lifecycle reconciles before work and owns heartbeat/reaper timers', async () => {
  const order = []
  const heartbeats = []
  const timers = []
  const cleared = []
  const scheduler = {
    heartbeat(attemptId) {
      heartbeats.push(attemptId)
      return true
    },
  }
  const lifecycle = createManagedRuntimeLifecycle({
    scheduler,
    orphanReaper: {
      reap(options) {
        order.push(options?.includeUnregisteredReservations ? 'startup_reap' : 'periodic_reap')
        return []
      },
    },
    async ensureWorkspaceRecovery() {
      order.push('workspace_recovery')
      return []
    },
    recoverProjections() {
      order.push('projection_recovery')
      return []
    },
    setIntervalFn(callback, delay) {
      const timer = {
        callback,
        delay,
        unrefCalled: false,
        unref() {
          this.unrefCalled = true
        },
      }
      timers.push(timer)
      return timer
    },
    clearIntervalFn(timer) {
      cleared.push(timer)
    },
    heartbeatIntervalMs: 10,
    reapIntervalMs: 20,
  })

  await lifecycle.start()
  assert.deepEqual(order, [
    'workspace_recovery',
    'startup_reap',
    'projection_recovery',
  ])
  assert.deepEqual(timers.map((timer) => timer.delay), [10, 20])
  assert.equal(timers.every((timer) => timer.unrefCalled), true)

  lifecycle.trackAttempt('attempt_01')
  timers[0].callback()
  timers[1].callback()
  // The reaper renews the attempts this process is executing before it looks for orphans.
  assert.deepEqual(heartbeats, ['attempt_01', 'attempt_01'])
  assert.equal(order.at(-1), 'periodic_reap')

  lifecycle.untrackAttempt('attempt_01')
  timers[0].callback()
  timers[1].callback()
  assert.deepEqual(heartbeats, ['attempt_01', 'attempt_01'])

  lifecycle.stop()
  assert.deepEqual(cleared, timers)
})

test('managed runtime lifecycle start is idempotent', async () => {
  let recoveries = 0
  const lifecycle = createManagedRuntimeLifecycle({
    scheduler: { heartbeat: () => true },
    orphanReaper: { reap: () => [] },
    ensureWorkspaceRecovery: async () => {
      recoveries += 1
      return []
    },
    recoverProjections: () => [],
    setIntervalFn: () => ({ unref() {} }),
    clearIntervalFn: () => {},
  })

  await Promise.all([lifecycle.start(), lifecycle.start()])

  assert.equal(recoveries, 1)
  lifecycle.stop()
})

test('a late reaper does not reap agents this process is still running', async () => {
  const leaseExpiresAt = new Map([['attempt_running', 1_000]])
  let clock = 1_000 + 139_000
  const reaped = []
  const scheduler = {
    heartbeat(attemptId) {
      leaseExpiresAt.set(attemptId, clock + 30_000)
      return true
    },
  }
  const timers = []
  const lifecycle = createManagedRuntimeLifecycle({
    scheduler,
    orphanReaper: {
      reap(options) {
        if (options?.includeUnregisteredReservations) return []
        for (const [attemptId, expiresAt] of leaseExpiresAt) if (expiresAt <= clock) reaped.push(attemptId)
        return reaped
      },
    },
    ensureWorkspaceRecovery: async () => [],
    recoverProjections: () => [],
    setIntervalFn(callback, delay) {
      const timer = { callback, delay, unref() {} }
      timers.push(timer)
      return timer
    },
    clearIntervalFn() {},
  })
  await lifecycle.start()
  lifecycle.trackAttempt('attempt_running')

  // Timers were starved for 139 s; the reaper's tick arrives before the heartbeat's.
  timers[1].callback()
  assert.deepEqual(reaped, [])
  lifecycle.stop()
})

function failingHeartbeatLifecycle({ failures }) {
  const reaped = []
  let calls = 0
  const lifecycle = createManagedRuntimeLifecycle({
    scheduler: {
      heartbeat(attemptId) {
        calls += 1
        if (attemptId === 'a1' && calls <= failures * 2) throw new Error('database is locked')
        return true
      },
    },
    orphanReaper: {
      reap(options) {
        reaped.push([...(options?.protectedAttemptIds || [])])
        return []
      },
    },
    ensureWorkspaceRecovery: async () => [],
    recoverProjections: () => [],
    maxHeartbeatFailures: 3,
    warn: () => {},
  })
  return { lifecycle, reaped }
}

test('an attempt whose heartbeat just failed is protected from the reaper for a bounded time', () => {
  const { lifecycle, reaped } = failingHeartbeatLifecycle({ failures: 99 })
  lifecycle.trackAttempt('a1')
  lifecycle.trackAttempt('a2')
  // The reaper's own renewal does not count: only the heartbeat timer's failures do.
  lifecycle.reapNow()
  lifecycle.reapNow()
  lifecycle.reapNow()
  assert.deepEqual(reaped, [['a1'], ['a1'], ['a1']], 'a renewal failing in the reaper tick is spared but never counted')
  reaped.length = 0
  lifecycle.heartbeatNow()
  lifecycle.reapNow()
  lifecycle.heartbeatNow()
  lifecycle.reapNow()
  assert.deepEqual(reaped[0], ['a1'])
  assert.deepEqual(reaped[1], ['a1'])
  lifecycle.heartbeatNow()
  lifecycle.reapNow()
  assert.deepEqual(reaped[2], [], 'after repeated failures the attempt can be reclaimed')
})

test('a recovered heartbeat clears the protection', () => {
  let fail = true
  const seen = []
  const lifecycle = createManagedRuntimeLifecycle({
    scheduler: { heartbeat() { if (fail) throw new Error('busy') } },
    orphanReaper: { reap(options) { seen.push([...options.protectedAttemptIds]); return [] } },
    ensureWorkspaceRecovery: async () => [],
    recoverProjections: () => [],
    warn: () => {},
  })
  lifecycle.trackAttempt('a1')
  lifecycle.heartbeatNow()
  lifecycle.reapNow()
  fail = false
  lifecycle.reapNow()
  assert.deepEqual(seen, [['a1'], []])
})

test('the orphan reaper skips protected expired attempts and still reaps the others', async () => {
  const { createAgentOrphanReaper } = await import('../../src/main/agents/agent-orphan-reaper.mjs')
  const rows = {
    a1: { attemptId: 'a1', runId: 'r', nodeId: 'n1', status: 'leased', leaseExpiresAt: 1 },
    a2: { attemptId: 'a2', runId: 'r', nodeId: 'n2', status: 'leased', leaseExpiresAt: 1 },
  }
  const orphaned = []
  const reaper = createAgentOrphanReaper({
    scheduler: { listExpiredLeases: () => Object.values(rows), get: (id) => rows[id], complete() {} },
    registry: { get: () => ({ supportsCancellation: false }), unregister() {} },
    runService: { orphanAttempt: (id) => orphaned.push(id) },
    now: () => 1000,
    warn: () => {},
  })
  reaper.reap({ protectedAttemptIds: new Set(['a1']) })
  assert.deepEqual(orphaned, ['a2'])
})
