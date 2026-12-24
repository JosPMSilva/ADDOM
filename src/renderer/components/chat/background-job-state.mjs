const OPENAI_ACTIVE_STATUSES = new Set(['queued', 'polling', 'cancel_requested'])

function jobKind(job) {
  return String(job?.kind || 'command').trim().toLowerCase()
}

/** Whether the job is still doing work (a command still running, or an OpenAI response not yet settled). */
export function isActiveBackgroundJob(job) {
  const status = String(job?.status || '').trim().toLowerCase()
  if (jobKind(job) === 'openai_response') return OPENAI_ACTIVE_STATUSES.has(status || 'queued')
  // Main always sends a status; a command row without one is treated as running.
  return (status || 'running') === 'running'
}

export function countActiveBackgroundJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : []).filter(isActiveBackgroundJob).length
}

/**
 * How a finished command ended: 'running', 'stopped', 'failed' (non-zero exit or a signal),
 * 'succeeded' (exit 0), or 'ended' when the exit code is unknown (for example a recovered job).
 */
export function backgroundCommandOutcome(job) {
  const status = String(job?.status || 'running').trim().toLowerCase()
  if (status === 'running') return 'running'
  if (status === 'stopped') return 'stopped'
  if (Number.isFinite(job?.exitCode)) return job.exitCode === 0 ? 'succeeded' : 'failed'
  if (job?.signal) return 'failed'
  return 'ended'
}

// The time a row is ordered by, the one it shows: a running row its start, a finished row its end.
function rowOrderTime(job) {
  const stoppedAt = Number(job?.stoppedAt) || 0
  return !isActiveBackgroundJob(job) && stoppedAt > 0 ? stoppedAt : Number(job?.startedAt) || 0
}

/**
 * Jobs for one view: 'thread' keeps the active thread's jobs, 'all' keeps every job. Active jobs
 * first, newest start first; then finished jobs and commands together, newest end first.
 */
export function selectBackgroundJobs(jobs, { scope = 'thread', threadId = '' } = {}) {
  const rows = Array.isArray(jobs) ? jobs : []
  const id = String(threadId || '').trim()
  const scoped = scope === 'all' ? rows : rows.filter((job) => id && String(job?.threadId || '').trim() === id)
  return [...scoped].sort((a, b) => (
    Number(isActiveBackgroundJob(b)) - Number(isActiveBackgroundJob(a))
    || rowOrderTime(b) - rowOrderTime(a)
  ))
}

// A command row follows its tool call, so it stays open when a running row becomes a finished one.
export function backgroundJobRowKey(job) {
  const callId = String(job?.toolCallId || '').trim()
  return callId ? `call:${callId}` : String(job?.id || '')
}

/** Background jobs plus foreground commands; a command that left processes running shows as its job. */
export function mergePanelRows(jobs = [], commands = []) {
  const jobRows = Array.isArray(jobs) ? jobs : []
  const shownByJob = new Set(jobRows.map((job) => String(job?.toolCallId || '').trim()).filter(Boolean))
  return [...jobRows, ...(Array.isArray(commands) ? commands : []).filter((row) => !shownByJob.has(String(row?.toolCallId || '').trim()))]
}

/**
 * Splits panel rows for the Commands view: this thread's running and finished rows, plus any
 * still-running background jobs from other threads (never other threads' finished history).
 * Without an active thread, every row belongs to the main list.
 */
export function partitionThreadBackgroundJobs(jobs, activeThreadId = '') {
  const id = String(activeThreadId || '').trim()
  if (!id) {
    const all = selectBackgroundJobs(jobs, { scope: 'all' })
    return {
      activeRows: all.filter(isActiveBackgroundJob),
      finishedRows: all.filter((job) => !isActiveBackgroundJob(job)),
      otherActiveRows: [],
    }
  }
  const threadRows = selectBackgroundJobs(jobs, { scope: 'thread', threadId: id })
  const otherActiveRows = selectBackgroundJobs(jobs, { scope: 'all' })
    .filter((job) => isActiveBackgroundJob(job) && String(job?.threadId || '').trim() !== id)
  return {
    activeRows: threadRows.filter(isActiveBackgroundJob),
    finishedRows: threadRows.filter((job) => !isActiveBackgroundJob(job)),
    otherActiveRows,
  }
}
