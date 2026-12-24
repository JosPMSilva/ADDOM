import { truncateInline } from '../tools/command-tools-core.mjs'

export const BACKGROUND_JOB_PREVIEW_CHARS = 80

/** What a disposal or quit dialog may show about one running background command. */
export function summarizeBackgroundJob(job = {}) {
  const command = String(job.command ?? job.commandPreview ?? '').replace(/\s+/g, ' ').trim()
  return {
    id: String(job.id ?? ''),
    program: String(job.program || job.shell || '').trim(),
    commandPreview: truncateInline(command, BACKGROUND_JOB_PREVIEW_CHARS),
    recovered: job.recovered === true,
    canStop: job.canStop !== false,
  }
}

/**
 * Agent background commands for workspace disposal. A project scope sees the jobs
 * in its folder; a thread scope sees the jobs that thread started, in any project.
 */
export function createWorkspaceBackgroundJobs({
  resolveProjectPath,
  recover = async () => {},
  list,
  stop,
} = {}) {
  if (typeof resolveProjectPath !== 'function' || typeof list !== 'function' || typeof stop !== 'function') {
    throw new Error('resolveProjectPath, list, and stop are required.')
  }
  const scopedRows = async (filter = {}) => {
    const threadId = String(filter?.threadId ?? '').trim()
    if (threadId) {
      await recover()
      return list({}).filter((row) => String(row?.threadId ?? '').trim() === threadId)
    }
    const projectId = String(filter?.projectId ?? '').trim()
    const projectRoot = projectId ? String(resolveProjectPath({ projectId }) || '').trim() : ''
    if (!projectRoot) return []
    await recover()
    return list({ projectRoot })
  }
  return {
    async list(filter = {}) {
      return (await scopedRows(filter)).map(summarizeBackgroundJob)
    },
    // Jobs ADDOM cannot stop (their process ownership is unverified) would block forever; the
    // confirm dialog already told the user they keep running, so only the others must stop.
    async stopAll(filter = {}, { reason = 'Stopped before changing workspace availability.' } = {}) {
      for (const row of await scopedRows(filter)) {
        if (row.canStop === false) continue
        try {
          await stop(row.id, { reason, force: true, projectRoot: row.projectRoot })
        } catch {
          // Reported below: the job is still listed as running.
        }
      }
      const rows = (await scopedRows(filter)).map(summarizeBackgroundJob)
      const remaining = rows.filter((row) => row.canStop)
      return { ok: remaining.length === 0, remaining, leftRunning: rows.filter((row) => !row.canStop) }
    },
  }
}
