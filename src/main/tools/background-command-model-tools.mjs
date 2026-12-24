import {
  listBackgroundCommands, stopBackgroundCommand, refreshBackgroundCommands, readBackgroundCommandOutput, waitForBackgroundCommand, MAX_MODEL_OUTPUT_CHARS,
} from './command-tools-background.mjs'

function requireProject(projectRoot) {
  const root = String(projectRoot ?? '').trim()
  if (!root) throw new Error('No project folder selected.')
  return root
}

// The model reads running jobs and the newest finished ones of each thread; the Commands panel keeps them all.
const MAX_MODEL_FINISHED_JOBS_PER_THREAD = 10

function newestFinishedPerThread(jobs = []) {
  const seen = new Map()
  // Newest stop first; jobs that stopped in the same millisecond go newest-created first (the id's sequence).
  const created = (job) => Number(String(job.id || '').split('-').at(-1)) || 0
  const kept = new Set([...jobs]
    .sort((a, b) => (Number(b.stoppedAt) || 0) - (Number(a.stoppedAt) || 0) || created(b) - created(a))
    .filter((job) => {
      if (job.status === 'running') return true
      const key = String(job.threadId || '')
      seen.set(key, (seen.get(key) || 0) + 1)
      return seen.get(key) <= MAX_MODEL_FINISHED_JOBS_PER_THREAD
    }))
  return jobs.filter((job) => kept.has(job))
}

// Default wait stays under the 5-minute provider prompt-cache TTL so a stalled command does not
// evict a warm cache before returning control to the model.
const DEFAULT_WAIT_SECONDS = 180

// Keep only the fields the model needs to inspect or manage a job; omit internal process trees,
// duplicated previews, turn/call IDs, and echoed reasons that add ~450 B per listed/settled job.
function compactModelJob(job, threadId = '') {
  if (!job || typeof job !== 'object') return null
  return {
    id: job.id,
    ...(job.threadId ? { threadId: job.threadId } : {}),
    status: job.status,
    command: job.command,
    cwd: job.cwd,
    projectRoot: job.projectRoot,
    shell: job.shell,
    pid: job.pid,
    ...(Array.isArray(job.ports) && job.ports.length > 0 ? { ports: job.ports } : {}),
    startedAt: job.startedAt,
    ...(job.stoppedAt ? { stoppedAt: job.stoppedAt } : {}),
    ...(job.exitCode !== null && job.exitCode !== undefined ? { exitCode: job.exitCode } : {}),
    ...(job.signal ? { signal: job.signal } : {}),
    ...(job.killReason ? { killReason: job.killReason } : {}),
    ...(job.wakeOnExit === true ? { wakeOnExit: true } : {}),
    canStop: job.canStop,
    ownThread: !!threadId && job.threadId === threadId,
  }
}

export async function listProjectBackgroundCommands(projectRoot, { job_id, include_finished, since, wait = false, wait_seconds } = {}, options = {}) {
  const root = requireProject(projectRoot)
  await refreshBackgroundCommands()
  const threadId = String(options?.threadId ?? '').trim()
  const formatJob = (job) => compactModelJob(job, threadId)
  const jobId = String(job_id ?? '').trim()
  if (wait === true) {
    if (options.mode && options.mode !== 'execute') {
      throw new Error('Waiting on background commands requires Execute mode.')
    }
    const seconds = Number.isInteger(wait_seconds) ? wait_seconds : DEFAULT_WAIT_SECONDS
    const waited = await waitForBackgroundCommand({ jobId, threadId, projectRoot: root, timeoutMs: seconds * 1000, signal: options?.signal })
    if (jobId) {
      const read = readBackgroundCommandOutput(jobId, { projectRoot: root, since, maxChars: MAX_MODEL_OUTPUT_CHARS })
      return JSON.stringify({
        waited: true, outcome: waited.outcome, ...(read || {}),
        job: formatJob(read?.job || waited.job), outputIsUntrustedData: true,
      })
    }
    return JSON.stringify({
      waited: true, outcome: waited.outcome, waitedFor: waited.waitedFor, running: waited.running,
      jobs: (waited.jobs || []).map(formatJob).filter(Boolean),
    })
  }
  if (jobId) {
    const read = readBackgroundCommandOutput(jobId, { projectRoot: root, since, maxChars: MAX_MODEL_OUTPUT_CHARS })
    if (!read) throw new Error(`Background command not found: ${jobId}`)
    // Program output can contain anything, including text written to look like instructions.
    return JSON.stringify({ ...read, job: formatJob(read.job), outputIsUntrustedData: true })
  }
  const jobs = newestFinishedPerThread(listBackgroundCommands({ projectRoot: root, includeFinished: include_finished === true })).map(formatJob)
  return JSON.stringify({ jobs, count: jobs.length })
}

export async function stopProjectBackgroundCommand(projectRoot, { job_id } = {}, options = {}) {
  if (options.mode && options.mode !== 'execute') {
    throw new Error('Stopping background commands requires Execute mode.')
  }
  const result = await stopBackgroundCommand(job_id, {
    projectRoot: requireProject(projectRoot), force: true, reason: 'Stopped by model tool.',
  })
  if (!result.stopped && !result.alreadyStopped) throw new Error(`Could not stop background job ${job_id}; it may still be running.`)
  return JSON.stringify(result)
}
