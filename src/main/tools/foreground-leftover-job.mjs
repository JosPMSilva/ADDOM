import path from 'node:path'
import { createBackgroundOutput } from './background-command-output.mjs'
import { normalizeBackgroundJobProgram } from '../../common/background-command-display.mjs'
import {
  queryForegroundJob,
  releaseForegroundJob,
  terminateForegroundJob,
} from './windows-foreground-job-supervisor.mjs'

const LEFTOVER_MONITOR_INTERVAL_MS = 5_000
const MAX_REPORTED_LEFTOVER_MEMBERS = 5
const LAUNCHER_PROGRAMS = new Set([
  'cmd', 'powershell', 'pwsh', 'conhost', 'openconsole', 'bash', 'sh', 'zsh', 'wsl', 'npm', 'npx', 'yarn', 'pnpm',
])

function validMembers(members = []) {
  const byPid = new Map()
  for (const row of Array.isArray(members) ? members : []) {
    const pid = Number(row?.pid || 0)
    const processIdentity = String(row?.processIdentity || '').trim()
    if (!Number.isSafeInteger(pid) || pid <= 0 || !/^[1-9]\d{0,19}$/.test(processIdentity)) continue
    const program = normalizeBackgroundJobProgram(String(row?.program || '').replace(/\.exe$/i, ''))
    byPid.set(pid, { pid, processIdentity, program })
  }
  return [...byPid.values()]
}

function selectPrimaryLeftoverMember(members = []) {
  const list = validMembers(members)
  return [...list].reverse().find((row) => row.program && !LAUNCHER_PROGRAMS.has(row.program.toLowerCase())) || list[0] || null
}

/** One factual line added to a foreground command result when it leaves processes alive. */
export function formatForegroundLeftoverNote({ jobId, members = [], outputStillOpen = false } = {}) {
  const list = validMembers(members)
  const shown = list.slice(0, MAX_REPORTED_LEFTOVER_MEMBERS)
    .map((row) => (row.program ? `${row.program}, pid ${row.pid}` : `pid ${row.pid}`))
  const extra = list.length > MAX_REPORTED_LEFTOVER_MEMBERS ? `, and ${list.length - MAX_REPORTED_LEFTOVER_MEMBERS} more` : ''
  const target = shown.length ? ` (${shown.join('; ')}${extra})` : ''
  const idTag = jobId ? ` [job ${jobId}]` : ''
  if (outputStillOpen) {
    return `Note: the command finished, but a process it started is still running${idTag}${target} and kept its output open. `
      + 'Output written after this point is not captured. Stop it with stop_background_command or from the Commands panel.'
  }
  return `Note: the command finished, but a process it started is still running${idTag}${target}. `
    + 'Stop it with stop_background_command or from the Commands panel.'
}

export function createForegroundLeftoverController({
  backgroundJobs,
  nextJobId,
  recover,
  persist,
  finalize,
  captureDisplay,
  schedulePortRechecks,
  resolveProgram,
  trimRetention,
  supervisor = { queryForegroundJob, releaseForegroundJob, terminateForegroundJob },
}) {
  let monitorTimer = null

  function activeTokenJobs() {
    return [...backgroundJobs.values()].filter((job) => job.status === 'running' && job.foregroundJobToken)
  }

  function syncMonitor() {
    if (!activeTokenJobs().length) {
      if (monitorTimer) {
        clearInterval(monitorTimer)
        monitorTimer = null
      }
      return
    }
    if (monitorTimer) return
    monitorTimer = setInterval(() => {
      void refreshJobs()
    }, LEFTOVER_MONITOR_INTERVAL_MS)
    monitorTimer.unref?.()
  }

  async function refreshJobs({ syncOnly = false } = {}) {
    const jobs = activeTokenJobs()
    if (!jobs.length) {
      syncMonitor()
      return []
    }
    const alive = []
    let changed = false
    for (const job of jobs) {
      if (backgroundJobs.get(job.id) !== job || job.status !== 'running' || !job.foregroundJobToken) continue
      const inspected = await supervisor.queryForegroundJob(job.foregroundJobToken).catch(() => null)
      // No answer from the supervisor says nothing about the processes: keep the job as it is and
      // ask again on the next refresh. Releasing here would close the job and kill them.
      if (!inspected || inspected.exists === null) continue
      if (backgroundJobs.get(job.id) !== job || job.status !== 'running') continue
      const members = validMembers(inspected.userMembers)
      if (members.length > 0) {
        const primary = selectPrimaryLeftoverMember(members)
        job.processes = members.map(({ pid, processIdentity }) => ({ pid, processIdentity }))
        if (primary) {
          job.pid = primary.pid
          job.processIdentity = primary.processIdentity
        }
        const nextProgram = resolveProgram(members, job.program)
        if (nextProgram) job.program = nextProgram
        job.identityVerified = true
        job.killReason = ''
        alive.push(job)
        changed = true
      } else if (!job.stopRequested) {
        const token = job.foregroundJobToken
        job.foregroundJobToken = ''
        await supervisor.releaseForegroundJob(token, { keepAlive: false }).catch(() => {})
        if (!syncOnly) {
          finalize(job.id, { status: 'exited', killReason: '' })
        }
        changed = true
      }
    }
    if (changed && syncOnly) persist()
    syncMonitor()
    return alive
  }

  async function registerLeftoverJob({
    jobToken,
    members = [],
    projectRoot = '',
    command = '',
    cwd = '.',
    shell = 'auto',
    threadId = '',
    toolCallId = '',
    turnId = '',
    reason = '',
  } = {}) {
    recover().catch(() => {})
    const normalizedMembers = validMembers(members)
    const primary = selectPrimaryLeftoverMember(normalizedMembers)
    if (!primary || !jobToken) return null
    const id = nextJobId()
    const now = Date.now()
    // What the command printed is in its tool result (toolCallId); later output is not captured.
    const output = createBackgroundOutput()
    output.closed = true
    const resolvedRoot = String(projectRoot ?? '').trim() ? path.resolve(String(projectRoot).trim()) : ''
    const resolvedCwd = String(cwd ?? '').trim() ? path.resolve(String(cwd).trim()) : (resolvedRoot || process.cwd())
    const record = {
      id,
      child: null,
      origin: 'foreground_leftover',
      foregroundJobToken: String(jobToken),
      pid: primary.pid,
      processIdentity: primary.processIdentity,
      processes: normalizedMembers.map(({ pid, processIdentity }) => ({ pid, processIdentity })),
      program: resolveProgram(normalizedMembers, ''),
      ports: [],
      projectRoot: resolvedRoot,
      threadId: String(threadId ?? '').trim(),
      toolCallId: String(toolCallId ?? '').trim(),
      turnId: String(turnId ?? '').trim(),
      reason: String(reason ?? '').trim(),
      command: String(command ?? ''),
      cwd: resolvedCwd,
      shell: String(shell ?? 'auto'),
      startedAt: now,
      stoppedAt: null,
      exitCode: null,
      signal: null,
      status: 'running',
      identityVerified: true,
      notifyOnEnd: true,
      killReason: '',
      output,
    }
    backgroundJobs.set(id, record)
    trimRetention()
    const displayTask = captureDisplay(record, true).catch(() => {})
    record.ownershipReady = Promise.resolve()
    record.identityPromise = displayTask.then(() => schedulePortRechecks(record))
    await displayTask
    persist()
    syncMonitor()
    return record
  }

  async function stopJob(job) {
    const token = String(job?.foregroundJobToken || '').trim()
    if (!token) return null
    const result = await supervisor.terminateForegroundJob(token).catch(() => ({ ok: false, activeAfter: 1 }))
    if (result?.ok) {
      job.foregroundJobToken = ''
      syncMonitor()
      return true
    }
    return false
  }

  // Quitting hands the leftovers to Windows: the supervisor releases its jobs with keep-alive and
  // exits. Asked about a token after that, it can only answer "gone", so the jobs stop carrying
  // one and the monitor stops. A relaunch then checks them by process identity, like any
  // background job that outlives ADDOM.
  async function syncForShutdown() {
    await refreshJobs({ syncOnly: true })
    for (const job of activeTokenJobs()) job.foregroundJobToken = ''
    syncMonitor()
  }

  return { registerLeftoverJob, stopJob, refreshJobs, syncForShutdown }
}
