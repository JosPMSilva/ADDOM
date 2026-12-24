// The background job as the Commands panel and the model see it, and the status that decides it.
import { truncateInline } from './command-tools-core.mjs'
import { normalizeBackgroundCommandMetadata } from '../../common/background-command-display.mjs'
import { backgroundOutputCursor } from './background-command-output.mjs'

export function normalizeBackgroundJobStatus(job) {
  if (!job) return null
  if (job.status !== 'running') return job.status
  // A shell that exited while its output is still open left a process holding the pipes (a
  // daemonised server, for example): the job is still running until that output closes.
  if (job.child && job.child.exitCode !== null && job.output?.closed !== false
    && !(process.platform === 'win32' && job.processes?.length)) return 'exited'
  return 'running'
}

export function buildBackgroundJobView(job) {
  const status = normalizeBackgroundJobStatus(job)
  return {
    id: job.id,
    threadId: job.threadId || '',
    pid: Number(job.pid || 0) || null,
    // Every process the job holds (a server under its shell), so a stop naming one is known as ADDOM's.
    processIds: (job.processes || []).map((row) => Number(row?.pid) || 0).filter((pid) => pid > 0),
    status,
    command: job.command,
    commandPreview: truncateInline(job.command, 420),
    ...normalizeBackgroundCommandMetadata(job),
    cwd: job.cwd,
    projectRoot: job.projectRoot,
    shell: job.shell,
    startedAt: job.startedAt,
    stoppedAt: job.stoppedAt ?? null,
    exitCode: Number.isFinite(job.exitCode) ? job.exitCode : null,
    signal: job.signal ? String(job.signal) : null,
    killReason: job.killReason ? String(job.killReason) : '',
    recovered: job.recovered === true,
    outputCursor: backgroundOutputCursor(job.output),
    outputUpdatedAt: job.output?.updatedAt || null,
    ...(job.origin === 'foreground_leftover' ? { origin: 'foreground_leftover' } : {}),
    toolCallId: job.toolCallId || '',
    turnId: job.turnId || '',
    reason: job.reason || '',
    ...(job.wakeOnExit === true ? { wakeOnExit: true } : {}),
    canStop: status === 'running' && (process.platform === 'win32'
      ? (Boolean(job.foregroundJobToken) || (!!job.processIdentity && (!job.recovered || job.identityVerified === true)))
      : !job.recovered),
  }
}
