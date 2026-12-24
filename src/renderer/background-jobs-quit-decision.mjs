// Main gives the whole quit decision 10 s before it cancels; a stuck list must not use that up.
export const BACKGROUND_JOBS_LIST_TIMEOUT_MS = 3000

/** Running agent background commands, from a `processes:list-background` payload. */
export function selectRunningBackgroundCommands(payload) {
  const jobs = Array.isArray(payload?.jobs) ? payload.jobs : []
  return jobs.filter((job) => job?.kind === 'command' && job?.status === 'running' && job?.id)
}

async function listWithTimeout(listJobs, timeoutMs) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('background_jobs_list_timeout')), timeoutMs)
  })
  try {
    const jobs = await Promise.race([Promise.resolve().then(listJobs), timeout])
    if (!Array.isArray(jobs)) throw new Error('background_jobs_list_invalid')
    return { ok: true, jobs }
  } catch (error) {
    return { ok: false, error }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Quit is allowed when no agent background command runs, or when the person chose
 * to stop them all or leave them running. Cancel (or any unknown answer) keeps ADDOM open,
 * and so does a stop that leaves commands running: the person asked for them to end.
 * A list that fails or hangs never counts as "nothing running": the person is warned and
 * decides, except while the OS ends the session, where the failure is only logged.
 */
export async function resolveBackgroundJobsQuitDecision({
  listJobs,
  choose,
  stopJobs,
  reportStillRunning = async () => {},
  confirmUnchecked = async () => false,
  reportUnconfirmed = async () => {},
  logFailure = () => {},
  systemEnd = false,
  isSystemEnd = () => systemEnd === true,
  timeoutMs = BACKGROUND_JOBS_LIST_TIMEOUT_MS,
}) {
  const listed = await listWithTimeout(listJobs, timeoutMs)
  if (!listed.ok) {
    logFailure('list', listed.error)
    if (isSystemEnd()) return true
    return (await confirmUnchecked()) === true
  }
  const jobs = listed.jobs
  if (jobs.length === 0) return true
  const choice = await choose(jobs)
  if (choice === 'leave') return true
  if (choice !== 'stop') return false
  try { await stopJobs(jobs.map((job) => job.id)) } catch { /* Listed below as still running. */ }
  const remaining = await listWithTimeout(listJobs, timeoutMs)
  if (!remaining.ok) {
    logFailure('relist', remaining.error)
    if (!isSystemEnd()) await reportUnconfirmed(jobs)
    return true
  }
  if (remaining.jobs.length === 0) return true
  // The OS is ending the session, so ADDOM cannot stay; a survivor is listed at the next launch.
  if (isSystemEnd()) return true
  await reportStillRunning(remaining.jobs)
  return false
}
