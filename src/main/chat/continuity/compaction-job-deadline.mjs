// One active local job includes route resolution, counting, generation and
// commit. Human recovery waits happen after this scope has been disposed.
//
// There is no total time cap. A job
// that keeps producing may run as long as it needs. A job with no activity for the stall time is
// ended as stalled, and the stall is the turn's error. Activity is a streamed
// output or reasoning chunk from a summary call, or a host step of the job (assertActive).
//
// The stall time, 300 s, allows for slow, silent calls on very large windows. Measured summary calls took 2.8–20.5 s. A route that sends nothing until the end must fit one whole call inside it.
export const COMPACTION_STALL_MS = 300000
// Test runs only: ADDOM_COMPACTION_STALL_MS (60000-1800000) changes the stall time.
export function compactionStallMs() {
  const raw = Number(process.env.ADDOM_COMPACTION_STALL_MS)
  return Number.isInteger(raw) && raw >= 60000 && raw <= 1800000 ? raw : COMPACTION_STALL_MS
}
// The job's own stop.
export const isCompactionDeadlineError = error => error?.code === 'compaction_stalled'

export function createCompactionJobDeadline(abortSignal = null) {
  const stallMs = compactionStallMs(), started = performance.now()
  let lastActivity = started
  const controller = new AbortController(), ledgers = new Set()
  const error = Object.assign(new Error(`The compaction job produced no output for ${Math.round(stallMs / 1000)} seconds.`), {
    name: 'CompactionStallError', code: 'compaction_stalled' })
  const signal = abortSignal ? AbortSignal.any([abortSignal, controller.signal]) : controller.signal
  const expire = () => { if (!controller.signal.aborted) controller.abort(error) }
  const silentMs = () => performance.now() - lastActivity
  // One timer, re-armed for the time left since the last activity, so a chunk costs no timer work.
  let timer
  const arm = delay => { timer = setTimeout(() => (silentMs() >= stallMs ? expire() : arm(stallMs - silentMs())), Math.max(1, delay)) }
  arm(stallMs)
  const job = {
    signal,
    touch() { if (!controller.signal.aborted) lastActivity = performance.now() },
    assertActive() {
      abortSignal?.throwIfAborted()
      if (silentMs() >= stallMs) expire()
      signal.throwIfAborted()
      job.touch()
    },
    observeLedger(ledger) { ledgers.add(ledger) },
    failureLedger() {
      const rows = [...ledgers], sum = key => rows.reduce((n, row) => n + (Number(row[key]) || 0), 0)
      const usageIncomplete = rows.some(row => row.attempts?.some(attempt => !attempt.costEstimate && !attempt.providerFailure))
      return { calls: sum('calls'), tokens: sum('tokens'), measuredInputTokens: sum('measuredInputTokens'),
        measuredOutputTokens: sum('measuredOutputTokens'), usageIncomplete,
        costUsd: usageIncomplete || rows.some(row => row.costUsd == null) ? null : sum('costUsd'),
        wallTimeMs: Math.max(0, performance.now() - started), stallMs, silentMs: Math.round(silentMs()),
        attempts: structuredClone(rows.flatMap(row => row.attempts || [])) }
    },
    async run(operation) {
      job.assertActive()
      let abort
      const cancelled = new Promise((_, reject) => {
        abort = () => reject(signal.reason)
        signal.addEventListener('abort', abort, { once: true })
      })
      try {
        const work = Promise.resolve().then(() => { job.assertActive(); return operation() })
          .then(result => { job.assertActive(); return result })
        return await Promise.race([work, cancelled])
      } finally { signal.removeEventListener('abort', abort) }
    },
    dispose() { clearTimeout(timer) },
  }
  return job
}

// The stream callbacks for one summary call: each chunk counts as job activity, and the call's
// record keeps its time to first output, chunk count and longest silence (measured, not gated).
export function summaryCallProgress(record, job = null) {
  const start = performance.now()
  let last = start, longest = 0, chunks = 0
  const onOutput = () => {
    const now = performance.now()
    if (!chunks) record.firstOutputMs = Math.round(now - start)
    longest = Math.max(longest, now - last); last = now; chunks++
    job?.touch?.()
  }
  onOutput.finish = () => {
    record.outputChunks = chunks
    record.longestSilenceMs = Math.round(Math.max(longest, performance.now() - last))
  }
  return onOutput
}
