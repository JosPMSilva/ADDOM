const MAX_COMMAND_WAIT_MS = 10 * 60_000
const WAKE_DETACHED_RECHECK_MS = 2_000
const WAKE_DETACHED_RETRY_MS = 4_000
const BACKGROUND_JOB_ID_PATTERN = /^bg-\d+-\d+$/

export function createBackgroundCommandWakeController({
  backgroundJobs,
  jobEndNotices,
  normalizeBackgroundJobStatus,
  buildBackgroundJobView,
  projectScopeKey,
  refreshDetached,
  stopMany,
}) {
  const wakeCommandListeners = new Set()
  const jobSettleListeners = new Set()
  const activeWaitJobIds = new Map()
  let wakeDetachedRecheckTimer = null

  function trackWaitTargets(ids = []) {
    for (const entryId of ids) activeWaitJobIds.set(entryId, (activeWaitJobIds.get(entryId) || 0) + 1)
  }

  function releaseWaitTargets(ids = []) {
    for (const entryId of ids) {
      const next = (activeWaitJobIds.get(entryId) || 0) - 1
      if (next > 0) activeWaitJobIds.set(entryId, next)
      else activeWaitJobIds.delete(entryId)
    }
  }

  function needsDetachedRecheck() {
    return [...backgroundJobs.values()].some((job) => (
      (job.wakeOnExit === true || (activeWaitJobIds.get(job.id) || 0) > 0)
      && !job.child && job.processIdentity && job.status === 'running'
    ))
  }

  function runningWakeBackgroundCommandCount(threadId = '') {
    const key = String(threadId ?? '').trim()
    if (!key) return 0
    return [...backgroundJobs.values()].filter((job) => (
      String(job.threadId ?? '').trim() === key
      && job.wakeOnExit === true
      && job.notifyOnEnd === true
      && normalizeBackgroundJobStatus(job) === 'running'
    )).length
  }

  function emitWakeCommandCount(threadId) {
    const key = String(threadId ?? '').trim()
    if (!key) return
    const count = runningWakeBackgroundCommandCount(key)
    for (const listener of [...wakeCommandListeners]) {
      try { listener(key, count) } catch { /* listener failure must not break job tracking */ }
    }
  }

  function notifyJobSettled(job) {
    if (job?.wakeOnExit === true) emitWakeCommandCount(job.threadId)
    for (const listener of [...jobSettleListeners]) {
      try { listener(job) } catch { /* wait listener errors must not break finalization */ }
    }
  }

  function scheduleWakeDetachedRecheck({ retry = false } = {}) {
    if (wakeDetachedRecheckTimer || !needsDetachedRecheck()) return
    const delay = retry ? WAKE_DETACHED_RETRY_MS : WAKE_DETACHED_RECHECK_MS
    wakeDetachedRecheckTimer = setTimeout(() => {
      wakeDetachedRecheckTimer = null
      if (needsDetachedRecheck()) refreshDetached()
    }, delay)
    wakeDetachedRecheckTimer.unref?.()
  }

  function onWakeBackgroundCommandsChange(listener) {
    if (typeof listener !== 'function') return () => {}
    wakeCommandListeners.add(listener)
    return () => { wakeCommandListeners.delete(listener) }
  }

  function wakeBackgroundCommandSnapshot() {
    const counts = new Map()
    for (const job of backgroundJobs.values()) {
      const tid = String(job.threadId ?? '').trim()
      if (!tid || job.wakeOnExit !== true || job.notifyOnEnd !== true || normalizeBackgroundJobStatus(job) !== 'running') continue
      counts.set(tid, (counts.get(tid) || 0) + 1)
    }
    return {
      running: [...counts].map(([threadId, count]) => ({ threadId, count })),
      finished: [...jobEndNotices].flatMap(([threadId, notices]) => notices
        .filter((notice) => notice?.wakeOnExit === true)
        .map((notice) => ({ threadId, id: notice.id, command: notice.command || '' }))),
    }
  }

  async function stopThreadWakeBackgroundCommands(threadId = '', { reason = 'Stopped by user.' } = {}) {
    const key = String(threadId ?? '').trim()
    if (!key) return { requested: 0, stopped: 0 }
    const ids = [...backgroundJobs.values()]
      .filter((job) => String(job.threadId ?? '').trim() === key && job.wakeOnExit === true && normalizeBackgroundJobStatus(job) === 'running')
      .map((job) => job.id)
    if (!ids.length) {
      emitWakeCommandCount(key)
      return { requested: 0, stopped: 0 }
    }
    const result = await stopMany(ids, { reason })
    emitWakeCommandCount(key)
    return result
  }

  async function waitForBackgroundCommand({ jobId = '', threadId = '', projectRoot = '', timeoutMs = 180_000, signal = null } = {}) {
    const id = String(jobId ?? '').trim()
    const tid = String(threadId ?? '').trim()
    const rootKey = projectScopeKey(projectRoot)
    const matchesProject = (job) => !rootKey || projectScopeKey(job?.projectRoot) === rootKey
    let targets = []
    if (id) {
      const job = BACKGROUND_JOB_ID_PATTERN.test(id) ? backgroundJobs.get(id) : null
      if (!job || !matchesProject(job)) throw new Error(`Background command not found: ${id}`)
      if (normalizeBackgroundJobStatus(job) !== 'running') return { outcome: 'settled', waitedFor: 1, running: 0, job: buildBackgroundJobView(job) }
      targets = [job]
    } else {
      targets = [...backgroundJobs.values()].filter((job) => (
        (!tid || String(job.threadId ?? '').trim() === tid) && matchesProject(job)
        && job.wakeOnExit === true && normalizeBackgroundJobStatus(job) === 'running'
      ))
      if (!targets.length) return { outcome: 'none_running', waitedFor: 0, running: 0, jobs: [] }
    }
    const targetIds = new Set(targets.map((job) => job.id))
    const allSettled = () => [...targetIds].every((entryId) => normalizeBackgroundJobStatus(backgroundJobs.get(entryId)) !== 'running')
    const limitMs = Math.min(Math.max(Number(timeoutMs) || 1_000, 1_000), MAX_COMMAND_WAIT_MS)
    trackWaitTargets(targetIds)
    if (targets.some((job) => !job.child && job.processIdentity)) scheduleWakeDetachedRecheck()
    const outcome = await new Promise((resolve) => {
      let done = false
      let timer = null
      const finish = (value) => {
        if (done) return
        done = true
        if (timer) clearTimeout(timer)
        releaseWaitTargets(targetIds)
        jobSettleListeners.delete(onSettle)
        if (signal) signal.removeEventListener('abort', onAbort)
        resolve(value)
      }
      const onSettle = (settledJob) => { if (targetIds.has(settledJob?.id) && allSettled()) finish('settled') }
      const onAbort = () => finish('stopped')
      jobSettleListeners.add(onSettle)
      if (signal?.aborted) { finish('stopped'); return }
      if (allSettled()) { finish('settled'); return }
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      timer = setTimeout(() => finish('timed_out'), limitMs)
      timer.unref?.()
    })
    const views = [...targetIds].map((entryId) => backgroundJobs.get(entryId)).filter(Boolean).map(buildBackgroundJobView)
    const running = views.filter((row) => row.status === 'running').length
    return id
      ? { outcome, waitedFor: 1, running, job: views[0] || null }
      : { outcome, waitedFor: targetIds.size, running, jobs: views }
  }

  return Object.freeze({
    emitWakeCommandCount,
    needsDetachedRecheck,
    notifyJobSettled,
    onWakeBackgroundCommandsChange,
    runningWakeBackgroundCommandCount,
    scheduleWakeDetachedRecheck,
    stopThreadWakeBackgroundCommands,
    waitForBackgroundCommand,
    wakeBackgroundCommandSnapshot,
  })
}
