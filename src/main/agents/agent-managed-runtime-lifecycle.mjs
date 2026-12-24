function startTimer(setIntervalFn, callback, intervalMs) {
  const timer = setIntervalFn(callback, intervalMs)
  timer?.unref?.()
  return timer
}

export function createManagedRuntimeLifecycle({
  scheduler,
  orphanReaper,
  ensureWorkspaceRecovery,
  recoverProjections,
  finalizeInterruptedRuns = () => [],
  heartbeatIntervalMs = 10_000,
  maxHeartbeatFailures = 3,
  reapIntervalMs = 5_000,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  warn = console.warn,
} = {}) {
  if (
    !scheduler
    || !orphanReaper
    || typeof ensureWorkspaceRecovery !== 'function'
    || typeof recoverProjections !== 'function'
  ) {
    throw new TypeError(
      'scheduler, orphanReaper, workspace recovery, and projection recovery are required',
    )
  }
  const trackedAttempts = new Set()
  const heartbeatFailures = new Map()
  let startPromise = null
  let heartbeatTimer = null
  let reaperTimer = null
  let stopped = false

  // Only the heartbeat timer counts failures: the reaper renews just before it looks, and counting
  // that second attempt would make "three in a row" trip in a fraction of the intended time.
  function renewAttempts(countFailures) {
    const failed = new Set()
    for (const attemptId of trackedAttempts) {
      try {
        scheduler.heartbeat(attemptId)
        heartbeatFailures.delete(attemptId)
      } catch (error) {
        if (countFailures) heartbeatFailures.set(attemptId, (heartbeatFailures.get(attemptId) || 0) + 1)
        failed.add(attemptId)
        warn?.('Managed agent heartbeat failed.', error)
      }
    }
    return failed
  }

  function heartbeatNow() {
    renewAttempts(true)
  }

  function reapNow() {
    // Renew the attempts this process is still executing before looking for expired leases.
    // While agents stream, the main process can go a long time without running timers (139 s
    // was observed), so the heartbeat and this reaper fire late together; without renewing
    // first, every running agent was reaped as an orphan and its work was lost.
    const failedNow = renewAttempts(false)
    // A renewal that just failed (a transient storage error) is not proof the agent is dead: its live
    // controller is spared for a bounded number of ticks, then reclaimed if renewals keep failing.
    const protectedAttemptIds = new Set(
      [...heartbeatFailures].filter(([, count]) => count < maxHeartbeatFailures).map(([id]) => id),
    )
    // The reaper's own failed renewal is not counted, but it gets the same grace.
    for (const id of failedNow) if ((heartbeatFailures.get(id) || 0) < maxHeartbeatFailures) protectedAttemptIds.add(id)
    try {
      return orphanReaper.reap({ protectedAttemptIds })
    } catch (error) {
      warn?.('Managed agent orphan reaping failed.', error)
      return []
    }
  }

  function start() {
    if (startPromise) return startPromise
    startPromise = (async () => {
      const workspaceRecovery = await ensureWorkspaceRecovery()
      const startupInterrupted = finalizeInterruptedRuns()
      const startupOrphans = orphanReaper.reap({
        includeUnregisteredReservations: true,
      })
      const projectionRecovery = recoverProjections()
      if (!stopped) {
        heartbeatTimer = startTimer(
          setIntervalFn,
          heartbeatNow,
          heartbeatIntervalMs,
        )
        reaperTimer = startTimer(setIntervalFn, reapNow, reapIntervalMs)
      }
      return {
        projectionRecovery,
        startupOrphans,
        startupInterrupted,
        workspaceRecovery,
      }
    })()
    return startPromise
  }

  function trackAttempt(attemptId) {
    const normalized = String(attemptId || '').trim()
    if (!normalized) throw new TypeError('attemptId is required')
    trackedAttempts.add(normalized)
  }

  function untrackAttempt(attemptId) {
    heartbeatFailures.delete(String(attemptId || '').trim())
    return trackedAttempts.delete(String(attemptId || '').trim())
  }

  function stop() {
    stopped = true
    if (heartbeatTimer) clearIntervalFn(heartbeatTimer)
    if (reaperTimer) clearIntervalFn(reaperTimer)
    heartbeatTimer = null
    reaperTimer = null
    trackedAttempts.clear()
    heartbeatFailures.clear()
  }

  return Object.freeze({
    heartbeatNow,
    reapNow,
    start,
    stop,
    trackAttempt,
    untrackAttempt,
  })
}
