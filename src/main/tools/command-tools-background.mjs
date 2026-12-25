import path from 'node:path'
import { truncateInline } from './command-tools-core.mjs'
import { backgroundJobStorePath, readBackgroundJobRecords, writeBackgroundJobRecords } from './background-command-job-store.mjs'
import { backgroundJobHistoryPath, readBackgroundJobHistory, writeBackgroundJobHistory } from './background-command-history.mjs'
import { readBackgroundProcessIdentities, readBackgroundProcessTrees, readBackgroundProcessTreesByRoot, readBackgroundProcessMetadata,
  stopVerifiedBackgroundProcesses, stopVerifiedBackgroundProcessRows } from './background-command-process-identity.mjs'
import { getElectronApp } from '../platform/electron-app.mjs'
import { normalizeBackgroundCommandMetadata, normalizeBackgroundJobProgram } from '../../common/background-command-display.mjs'
import { appendBackgroundOutput, createBackgroundOutput, readBackgroundOutput } from './background-command-output.mjs'
import { createBackgroundCommandWakeController } from './background-command-wake.mjs'
import { createForegroundLeftoverController } from './foreground-leftover-job.mjs'
import { killProcessTreeByPid } from './process-tree-kill.mjs'
import { buildBackgroundJobView, normalizeBackgroundJobStatus } from './background-job-view.mjs'

export { killProcessTreeByPid }

const MAX_BACKGROUND_JOB_RETENTION = 200
// Each thread keeps its most recent finished jobs, with their exit status and output, across restarts.
// Jobs that end on their own are reported to their thread's agent at its next step.
const MAX_JOB_END_NOTICES_PER_THREAD = 10
const MAX_JOB_NOTICE_THREADS = 200
const DETACHED_REFRESH_TIMEOUT_MS = 1_500
// Output can still arrive just after a process ends, and several jobs can end together.
const HISTORY_SAVE_DELAY_MS = 500
// The process check covers every job, so model steps in quick succession share one
// (timed by a monotonic clock, which a system clock change cannot hold back).
const DETACHED_REFRESH_INTERVAL_MS = 5_000
let detachedRefresh = null
let detachedRefreshAt = -Infinity
const JOB_NOTICE_COMMAND_CHARS = 120
const JOB_NOTICE_OUTPUT_LINES = 12
const JOB_NOTICE_OUTPUT_CHARS = 1_200
export const MAX_MODEL_OUTPUT_CHARS = 8_000
const BACKGROUND_JOB_ID_PATTERN = /^bg-\d+-\d+$/
// Servers usually bind a moment after they start; look again for their ports.
const PORT_RECHECK_DELAYS_MS = [4_000, 20_000]
const LAUNCHER_PROGRAMS = new Set([
  'cmd', 'powershell', 'pwsh', 'conhost', 'openconsole', 'bash', 'sh', 'zsh', 'wsl', 'npm', 'npx', 'yarn', 'pnpm',
])

const backgroundJobs = new Map()
const jobEndNotices = new Map()
const jobNoticeProjects = new Map()
const jobNoticeListeners = new Set()
let finishSeq = 0
let backgroundJobSeq = 1
let recoveryPromise = null
let recoveredRefreshInFlight = null
let storePath = ''
let historyPath = ''
let historySaveTimer = null

function persistBackgroundJobs() {
  try { writeBackgroundJobRecords(storePath, backgroundJobs.values()) } catch {
    // A read-only/full profile must not stop the command or expose its contents.
  }
}

function saveFinishedJobs() {
  if (historySaveTimer) clearTimeout(historySaveTimer)
  historySaveTimer = null
  try {
    writeBackgroundJobHistory(historyPath, [...backgroundJobs.values()].filter((job) => job.status !== 'running'))
  } catch {
    // A read-only/full profile must not stop the command or expose its contents.
  }
}

function scheduleFinishedJobsSave() {
  if (!historyPath || historySaveTimer) return
  historySaveTimer = setTimeout(saveFinishedJobs, HISTORY_SAVE_DELAY_MS)
  historySaveTimer.unref?.()
}

/** Removes the finished jobs of a deleted thread or project, from the panel and from disk. */
export function forgetFinishedBackgroundJobs({ threadId = '', projectRoot = '', all = false } = {}) {
  const thread = String(threadId ?? '').trim()
  const project = projectScopeKey(projectRoot)
  if (!thread && !project && all !== true) return
  for (const job of [...backgroundJobs.values()]) {
    if (job.status === 'running') continue
    if (all === true || (thread && String(job.threadId ?? '').trim() === thread) || (project && projectScopeKey(job.projectRoot) === project)) {
      backgroundJobs.delete(job.id)
    }
  }
  saveFinishedJobs()
}

/** A project moved to another folder (Locate) keeps its jobs: their project and working folder follow it. */
export function relocateBackgroundJobs(previousRoot = '', nextRoot = '') {
  const from = projectScopeKey(previousRoot)
  const target = String(nextRoot ?? '').trim() ? path.resolve(String(nextRoot).trim()) : ''
  if (!from || !target || from === projectScopeKey(target)) return 0
  let changed = 0
  for (const job of backgroundJobs.values()) {
    if (projectScopeKey(job.projectRoot) !== from) continue
    const inside = job.cwd ? path.relative(job.projectRoot, job.cwd) : ''
    if (job.cwd && !inside.startsWith('..') && !path.isAbsolute(inside)) job.cwd = path.join(target, inside)
    job.projectRoot = target
    changed += 1
  }
  if (changed > 0) {
    persistBackgroundJobs()
    saveFinishedJobs()
  }
  return changed
}

export function recoverBackgroundCommands() {
  if (recoveryPromise) return recoveryPromise
  storePath = backgroundJobStorePath()
  historyPath = backgroundJobHistoryPath()
  for (const job of readBackgroundJobHistory(historyPath)) {
    if (!backgroundJobs.has(job.id)) backgroundJobs.set(job.id, { ...job, finishOrder: finishSeq += 1 })
  }
  for (const row of readBackgroundJobRecords(storePath)) {
    if (backgroundJobs.has(row.id)) continue
    backgroundJobs.set(row.id, {
      ...row, child: null, status: 'running',
      command: row.origin === 'foreground_leftover' ? '' : 'Recovered background command',
      output: createBackgroundOutput({ unavailable: true }),
      recovered: true, identityVerified: false, stoppedAt: null, exitCode: null,
      killReason: 'Process ownership has not yet been verified; stopping is unavailable.',
    })
  }
  // IPC is registered before app readiness; Windows verification uses a utility
  // process, which Electron cannot create until ready (notably on relaunch).
  recoveryPromise = Promise.resolve(getElectronApp()?.whenReady()).then(refreshRecoveredBackgroundCommands)
  return recoveryPromise
}

/**
 * Processes still owned after an identity read. A process captured while the identities were being
 * read was not part of that read; keep it for the next check instead of dropping it (it is often the
 * server the job exists for).
 */
export function selectSurvivingProcesses(processes = [], identities = {}) {
  return processes.filter((row) => (
    !Object.hasOwn(identities, String(row.pid)) || identities[row.pid] === row.processIdentity
  ))
}

// One liveness read and, unless only status is wanted, one details read cover every job.
async function refreshRecoveredBackgroundCommands({ observeDisplay = true } = {}) {
  if (recoveredRefreshInFlight) return recoveredRefreshInFlight
  const run = (async () => {
    const leftoverAlive = await leftoverController.refreshJobs()
    const known = [...backgroundJobs.values()].filter((job) => job.processIdentity && job.status === 'running' && !job.foregroundJobToken)
    if (!known.length && !leftoverAlive.length) return
    const alive = [...leftoverAlive]
    if (known.length) {
      const identities = await readBackgroundProcessIdentities(known.flatMap((job) => ownedProcesses(job).map((row) => row.pid))).catch(() => null)
      if (!identities) {
        if (process.platform === 'win32' && wakeController.needsDetachedRecheck()) {
          wakeController.scheduleWakeDetachedRecheck({ retry: true })
        }
        if (observeDisplay && alive.length) await captureBackgroundDisplays(alive)
        persistBackgroundJobs()
        return
      }
      for (const job of known) {
        if (backgroundJobs.get(job.id) !== job || job.status !== 'running') continue
        const survivors = selectSurvivingProcesses(ownedProcesses(job), identities)
        if (!survivors.length && job.stopRequested) continue
        if (survivors.length) {
          job.processes = survivors
          job.pid = survivors[0].pid
          job.processIdentity = survivors[0].processIdentity
          job.identityVerified = true
          job.killReason = ''
          alive.push(job)
        } else {
          const cleanExit = job.recovered !== true && Number.isFinite(job.exitCode)
          finalizeBackgroundJob(job.id, {
            status: 'exited',
            killReason: cleanExit ? '' : 'The registered process exited or its PID was reused.',
          })
        }
      }
    }
    if (observeDisplay && alive.length) await captureBackgroundDisplays(alive)
    if (wakeController.needsDetachedRecheck()) wakeController.scheduleWakeDetachedRecheck()
    persistBackgroundJobs()
  })().finally(() => { recoveredRefreshInFlight = null })
  recoveredRefreshInFlight = run
  return run
}

function ownedProcesses(job) {
  return job.processes || [{ pid: job.pid, processIdentity: job.processIdentity }]
}

// The details reader takes at most 200 processes per call; a job is never split across calls.
const DISPLAY_READ_PROCESS_LIMIT = 200

async function captureBackgroundDisplays(jobs, force = false) {
  const due = jobs.filter((job) => force || Date.now() - (job.displayObservedAt || 0) >= 10_000)
  const batches = []
  for (const job of due) {
    const size = ownedProcesses(job).length
    const last = batches.at(-1)
    if (last && last.size + size <= DISPLAY_READ_PROCESS_LIMIT) { last.jobs.push(job); last.size += size } else batches.push({ jobs: [job], size })
  }
  let changed = false
  for (const batch of batches) {
    const rows = await readBackgroundProcessMetadata(batch.jobs.flatMap(ownedProcesses)).catch(() => null)
    if (!rows?.length) continue
    for (const job of batch.jobs) {
      const pids = new Set(ownedProcesses(job).map((row) => row.pid))
      const own = rows.filter((row) => pids.has(row.pid))
      if (!own.length || job.status !== 'running') continue
      // Executable names and ports come from held, verified processes. The tree
      // snapshot grants ownership only; it does not supply display observations.
      Object.assign(job, normalizeBackgroundCommandMetadata({ program: resolveBackgroundJobProgram(own, job.program), ports: own.flatMap((row) => row.ports) }))
      job.displayObservedAt = Date.now()
      changed = true
    }
  }
  if (changed) persistBackgroundJobs()
}

function captureBackgroundDisplay(job, force = false) {
  return captureBackgroundDisplays([job], force)
}

/**
 * The program doing the work: the one with a port open, since a server can start helpers of its own,
 * otherwise the deepest process that is not a shell or package launcher.
 */
export function resolveBackgroundJobProgram(tree = [], previousProgram = '') {
  const nameOf = (row) => normalizeBackgroundJobProgram(String(row?.program || row?.executable || '').replace(/\.exe$/i, ''))
  const names = tree.map(nameOf).filter(Boolean)
  const listening = tree.filter((row) => row?.ports?.length).map(nameOf).filter(Boolean)
  const worker = (list) => [...list].reverse().find((name) => !LAUNCHER_PROGRAMS.has(name.toLowerCase()))
  const program = worker(listening) || worker(names) || names[0] || ''
  // Partial observations containing only a console host or launcher do not
  // erase the worker already identified for this owned job.
  return program && !LAUNCHER_PROGRAMS.has(program.toLowerCase())
    ? program : normalizeBackgroundJobProgram(previousProgram) || program
}

// Every owned process, not only the root: once a shell exits its children are siblings.
async function captureOwnedDescendants(job, observeDisplay = true) {
  if (!job.processIdentity || job.status !== 'running') return
  const tree = await readBackgroundProcessTrees(ownedProcesses(job)).catch(() => null)
  if (!recordOwnedTree(job, tree)) return
  if (observeDisplay) await captureBackgroundDisplay(job, true)
  persistBackgroundJobs()
}

function recordOwnedTree(job, tree) {
  if (job.status !== 'running' || !tree?.length) return false
  const processes = new Map(ownedProcesses(job).map((row) => [row.pid, row]))
  for (const { pid, processIdentity } of tree) processes.set(pid, { pid, processIdentity })
  job.processes = [...processes.values()]
  return true
}

function schedulePortRechecks(job) {
  for (const delay of PORT_RECHECK_DELAYS_MS) {
    const timer = setTimeout(() => {
      if (backgroundJobs.get(job.id) !== job || job.status !== 'running' || job.ports?.length) return
      captureOwnedDescendants(job).catch(() => {})
    }, delay)
    timer.unref?.()
  }
}

/** A trusted, project-scoped description for approval prompts; refreshes ports first. */
export async function describeBackgroundCommand(jobId, { projectRoot } = {}) {
  await recoverBackgroundCommands()
  const job = backgroundJobs.get(String(jobId ?? '').trim())
  if (!job || !projectScopeKey(projectRoot) || projectScopeKey(job.projectRoot) !== projectScopeKey(projectRoot)) return null
  if (normalizeBackgroundJobStatus(job) === 'running' && (!job.recovered || job.identityVerified)) {
    await (job.ownershipReady ?? job.identityPromise)
    await captureOwnedDescendants(job, false).catch(() => {})
    // Recovered roots may already have exited; sample the surviving verified
    // identities without adopting any unrelated process by its PID.
    await captureBackgroundDisplay(job, true).catch(() => {})
  }
  return buildBackgroundJobView(backgroundJobs.get(job.id) || job)
}

// The quit coordinator calls this while utility workers and their shells are
// still alive. Only previously verified parents can add newly spawned children.
export async function persistBackgroundCommandsForShutdown() {
  await recoverBackgroundCommands()
  await leftoverController.syncForShutdown()
  const running = [...backgroundJobs.values()].filter((job) => job.status === 'running')
  await Promise.allSettled(running.map((job) => job.ownershipReady ?? job.identityPromise))
  // Ownership is what a restart needs; the program name and ports were sampled while it ran. Every
  // job's tree is read in one call, so quitting with several jobs costs about as much as with one.
  const owned = running.filter((job) => job.processIdentity && job.status === 'running')
  const trees = owned.length ? await readBackgroundProcessTreesByRoot(owned.flatMap(ownedProcesses)).catch(() => null) : null
  for (const job of owned) {
    const tree = trees && ownedProcesses(job).flatMap((row) => trees.get(`${row.pid}:${row.processIdentity}`) || [])
    recordOwnedTree(job, tree)
  }
  persistBackgroundJobs()
  saveFinishedJobs()
}

/** `statusOnly` confirms which jobs still run without reading program names and ports. */
export async function refreshBackgroundCommands({ statusOnly = false } = {}) {
  const alreadyRecovering = recoveryPromise !== null
  await recoverBackgroundCommands()
  if (alreadyRecovering) await refreshRecoveredBackgroundCommands({ observeDisplay: !statusOnly })
}

function projectScopeKey(projectRoot) {
  const root = String(projectRoot ?? '').trim()
  if (!root) return ''
  const resolved = path.resolve(root)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** Adds decoded output from one stream to the job's in-memory tail; flush at the end of the stream. */
export function appendBackgroundJobOutput(jobId, stream, text, { flush = false } = {}) {
  appendBackgroundOutput(backgroundJobs.get(String(jobId ?? ''))?.output, stream, text, { flush })
}

function finalizeBackgroundJob(jobId, patch = {}) {
  const job = backgroundJobs.get(jobId)
  if (!job) return null
  const next = {
    ...job,
    ...patch,
    status: patch.status || 'exited',
    stoppedAt: patch.stoppedAt ?? job.stoppedAt ?? Date.now(),
    finishOrder: job.finishOrder ?? (finishSeq += 1),
  }
  backgroundJobs.set(jobId, next)
  persistBackgroundJobs()
  if (job.status === 'running' && next.status === 'exited') queueJobEndNotice(next)
  if (job.status === 'running' && next.status !== 'running') wakeController.notifyJobSettled(next)
  // Finished jobs stay listed until Clear finished; only the overall retention cap drops the oldest.
  trimBackgroundJobRetention()
  scheduleFinishedJobsSave()
  return next
}

/** The runner reported this job to the model as started, so its end is worth reporting too. */
export function markBackgroundJobStarted(jobId) {
  const job = backgroundJobs.get(String(jobId ?? '').trim())
  if (!job || job.stopRequested || normalizeBackgroundJobStatus(job) !== 'running') return false
  job.notifyOnEnd = true
  if (job.wakeOnExit === true) wakeController.emitWakeCommandCount(job.threadId)
  return true
}

function jobNoticeOutputTail(job) {
  const { output } = readBackgroundOutput(job?.output, { maxChars: JOB_NOTICE_OUTPUT_CHARS })
  const lines = output.split('\n').map((line) => line.trimEnd()).filter(Boolean)
  return lines.slice(-JOB_NOTICE_OUTPUT_LINES).join('\n')
}

function queueJobEndNotice(job) {
  const threadId = String(job?.threadId ?? '').trim()
  // A job stopped through ADDOM (by the agent or the user) is not news to the agent.
  if (!threadId || job.notifyOnEnd !== true || job.stopRequested === true) return
  const notices = jobEndNotices.get(threadId) || []
  notices.push({
    id: job.id,
    command: truncateInline(String(job.command ?? '').replace(/\s+/g, ' ').trim(), JOB_NOTICE_COMMAND_CHARS),
    exitCode: Number.isFinite(job.exitCode) ? job.exitCode : null,
    signal: job.signal ? String(job.signal) : null,
    stoppedAt: job.stoppedAt ?? Date.now(),
    ...(job.wakeOnExit === true ? { wakeOnExit: true } : {}),
    // The last lines travel with the notice: the job tools may not be offered in this turn.
    outputTail: jobNoticeOutputTail(job),
  })
  jobEndNotices.delete(threadId)
  jobEndNotices.set(threadId, notices.slice(-MAX_JOB_END_NOTICES_PER_THREAD))
  const scope = projectScopeKey(job.projectRoot)
  if (scope) jobNoticeProjects.set(notices.at(-1).id, scope)
  // Threads that never run another turn must not grow the map: drop the oldest thread first.
  while (jobEndNotices.size > MAX_JOB_NOTICE_THREADS) {
    const oldestKey = jobEndNotices.keys().next().value
    for (const dropped of jobEndNotices.get(oldestKey) || []) jobNoticeProjects.delete(dropped.id)
    jobEndNotices.delete(oldestKey)
  }
  for (const listener of [...jobNoticeListeners]) {
    try { listener(threadId, notices.at(-1)) } catch { /* a listener must not break job bookkeeping */ }
  }
}

/** Calls listener(threadId, notice) whenever a job-end notice is queued; returns the unsubscribe. */
export function onBackgroundJobNotice(listener) {
  if (typeof listener !== 'function') return () => {}
  jobNoticeListeners.add(listener)
  return () => { jobNoticeListeners.delete(listener) }
}

/** Puts notices that could not be delivered back in front of the thread's queue. */
export function requeueBackgroundJobNotices(threadId, notices = []) {
  const key = String(threadId ?? '').trim()
  const rows = Array.isArray(notices) ? notices.filter((notice) => notice?.id) : []
  if (!key || rows.length === 0) return
  const ids = new Set(rows.map((notice) => notice.id))
  const queued = (jobEndNotices.get(key) || []).filter((notice) => !ids.has(notice.id))
  jobEndNotices.delete(key)
  jobEndNotices.set(key, [...rows, ...queued].slice(-MAX_JOB_END_NOTICES_PER_THREAD))
  while (jobEndNotices.size > MAX_JOB_NOTICE_THREADS) jobEndNotices.delete(jobEndNotices.keys().next().value)
}

/** Forgets a thread's undelivered notices, for example when the thread is deleted. */
export function clearBackgroundJobNotices(threadId) {
  const key = String(threadId ?? '').trim()
  for (const dropped of jobEndNotices.get(key) || []) jobNoticeProjects.delete(dropped.id)
  jobEndNotices.delete(key)
}

/** Forgets undelivered notices belonging to a removed project so stale wakes never leak. */
export function clearProjectBackgroundJobNotices(projectRoot = '') {
  const scope = projectScopeKey(projectRoot)
  if (!scope) return
  for (const [threadId, notices] of [...jobEndNotices]) {
    const kept = notices.filter((notice) => {
      if (jobNoticeProjects.get(notice.id) !== scope) return true
      jobNoticeProjects.delete(notice.id)
      return false
    })
    if (kept.length === 0) jobEndNotices.delete(threadId)
    else if (kept.length !== notices.length) jobEndNotices.set(threadId, kept)
  }
}

/** Detaches any still-running unstoppable job of a deleted thread so it never writes back or wakes it. */
export function detachDeletedThreadBackgroundJobs(threadId = '') {
  const key = String(threadId ?? '').trim()
  if (!key) return
  let affectedWake = false
  for (const job of backgroundJobs.values()) {
    if (String(job.threadId ?? '').trim() !== key || job.status !== 'running') continue
    if (job.wakeOnExit === true) affectedWake = true
    job.notifyOnEnd = false
    job.wakeOnExit = false
    job.threadId = ''
  }
  if (affectedWake) wakeController.emitWakeCommandCount(key)
}

/**
 * On Windows a job whose shell closed while its processes ran is only seen to end by a
 * process check. Run it (bounded, at most every few seconds, one at a time) before handing
 * that thread's notices to the agent.
 */
export async function refreshDetachedThreadJobs(threadId, { timeoutMs = DETACHED_REFRESH_TIMEOUT_MS } = {}) {
  const key = String(threadId ?? '').trim()
  const detached = key && [...backgroundJobs.values()].some((job) => (
    String(job.threadId ?? '').trim() === key && job.status === 'running' && !job.child && job.processIdentity
  ))
  if (!detached) return
  if (!detachedRefresh && performance.now() - detachedRefreshAt >= DETACHED_REFRESH_INTERVAL_MS) {
    detachedRefreshAt = performance.now()
    detachedRefresh = refreshRecoveredBackgroundCommands().catch(() => {}).finally(() => { detachedRefresh = null })
  }
  if (!detachedRefresh) return
  let timer = null
  await Promise.race([
    detachedRefresh,
    new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); timer.unref?.() }),
  ])
  clearTimeout(timer)
}

/** Removes and returns the job-end notices waiting for one thread. */
// Takes the thread's queued notices; with ids, only those, and the rest stay queued in order.
export function takeBackgroundJobNotices(threadId, { ids = null } = {}) {
  const key = String(threadId ?? '').trim()
  const queued = jobEndNotices.get(key) || []
  const notices = ids ? queued.filter((notice) => ids.has(notice.id)) : queued
  const left = ids ? queued.filter((notice) => !ids.has(notice.id)) : []
  for (const taken of notices) jobNoticeProjects.delete(taken.id)
  if (left.length) jobEndNotices.set(key, left)
  else jobEndNotices.delete(key)
  return notices
}

function trimBackgroundJobRetention() {
  if (backgroundJobs.size <= MAX_BACKGROUND_JOB_RETENTION) return
  const stale = [...backgroundJobs.values()]
    .filter((job) => normalizeBackgroundJobStatus(job) !== 'running')
    .sort((a, b) => (a.stoppedAt ?? a.startedAt) - (b.stoppedAt ?? b.startedAt))
  stale.slice(0, backgroundJobs.size - MAX_BACKGROUND_JOB_RETENTION).forEach((job) => backgroundJobs.delete(job.id))
}

export function registerBackgroundJob({ child, projectRoot, command, cwd, shell, threadId, wakeOnExit = false, toolCallId = '', turnId = '', reason = '' }) {
  recoverBackgroundCommands().catch(() => {})
  const id = `bg-${Date.now()}-${backgroundJobSeq++}`
  const now = Date.now()
  const record = {
    id,
    child,
    pid: child?.pid ?? null,
    projectRoot: String(projectRoot ?? ''),
    threadId: String(threadId ?? '').trim(),
    // The call that started the job: its reason titles the row, its id finds the reason again after a relaunch.
    toolCallId: String(toolCallId ?? '').trim(),
    turnId: String(turnId ?? '').trim(),
    reason: String(reason ?? '').trim(),
    command: String(command ?? ''),
    cwd: String(cwd ?? '.'),
    shell: String(shell ?? 'auto'),
    startedAt: now,
    stoppedAt: null,
    exitCode: null,
    signal: null,
    status: 'running',
    wakeOnExit: wakeOnExit === true,
    killReason: '',
    output: createBackgroundOutput(),
  }
  backgroundJobs.set(id, record)
  // A shell that cannot start (pwsh is often missing on Windows) never ran: no job to show.
  child.once('error', () => {
    if (!(Number(child.pid) > 0) && backgroundJobs.get(id) === record) backgroundJobs.delete(id)
  })
  const captureIdentity = () => {
    record.pid = child.pid ?? null
    // Ownership (the process and its tree) is what a start waits for; the program name and
    // ports follow. Each Windows process query costs seconds inside the app.
    record.ownershipReady = readBackgroundProcessIdentities([record.pid]).catch(() => null).then((identities) => {
      if (backgroundJobs.get(id) !== record || normalizeBackgroundJobStatus(record) !== 'running') return
      record.processIdentity = identities?.[record.pid] || null
      if (process.platform === 'win32' && !record.processIdentity) {
        record.killReason = 'Process ownership could not be verified; stopping is unavailable.'
      }
      persistBackgroundJobs()
    }).then(() => captureOwnedDescendants(record, false))
    record.identityPromise = record.ownershipReady
      .then(() => (record.processIdentity && record.status === 'running' ? captureBackgroundDisplay(record, true) : null))
      .then(() => schedulePortRechecks(record))
  }
  record.refreshOwnership = () => captureOwnedDescendants(record)
  if (Number.isSafeInteger(record.pid) && record.pid > 0) captureIdentity()
  else child.once('spawn', captureIdentity)
  child.once('close', (code, signal) => {
    const current = backgroundJobs.get(id)
    if (current?.output) current.output.closed = true
    if (process.platform === 'win32' && current?.status === 'running' && current.processes?.length) {
      // A real shell exit or lost utility transport does not prove its known
      // descendants exited. Keep their durable identities until re-verification.
      current.child = null
      current.exitCode = Number.isFinite(code) ? code : null
      current.signal = signal ? String(signal) : null
      persistBackgroundJobs()
      refreshRecoveredBackgroundCommands().catch(() => {})
      return
    }
    const status = current?.status === 'stopped' ? 'stopped' : 'exited'
    finalizeBackgroundJob(id, {
      status,
      exitCode: Number.isFinite(code) ? code : null,
      signal: signal ? String(signal) : null,
      stoppedAt: Date.now(),
      killReason: current?.killReason || '',
    })
  })
  trimBackgroundJobRetention()
  return record
}

/**
 * Running jobs, newest first. includeFinished also returns each thread's most recent finished jobs
 * (the panel's history); quit and shutdown checks rely on the running-only default.
 */
export function listBackgroundCommands({ projectRoot = '', includeFinished = false } = {}) {
  const root = String(projectRoot ?? '').trim()
  const rows = [...backgroundJobs.values()]
    .map((job) => {
      const status = normalizeBackgroundJobStatus(job)
      if (status !== job.status) {
        // The shell exited before its output closed: record how it ended and start retention.
        return finalizeBackgroundJob(job.id, {
          status,
          exitCode: Number.isFinite(job.child?.exitCode) ? job.child.exitCode : null,
          signal: job.child?.signalCode ? String(job.child.signalCode) : null,
        }) || job
      }
      return job
    })
    .filter((job) => {
      if (!includeFinished && normalizeBackgroundJobStatus(job) !== 'running') return false
      if (!root) return true
      return projectScopeKey(job.projectRoot) === projectScopeKey(root)
    })
    .sort((a, b) => b.startedAt - a.startedAt)
  return rows.map(buildBackgroundJobView)
}

/**
 * The output tail of one job, or only what is new after `since` (a cursor from an earlier read).
 * A project root limits it to that project's jobs (model calls); the panel reads any job, as it
 * lists them all.
 */
export function readBackgroundCommandOutput(jobId, { projectRoot, since, maxChars } = {}) {
  const id = String(jobId ?? '').trim()
  const job = BACKGROUND_JOB_ID_PATTERN.test(id) ? backgroundJobs.get(id) : null
  if (!job) return null
  if (projectRoot !== undefined && (!projectScopeKey(projectRoot) || projectScopeKey(job.projectRoot) !== projectScopeKey(projectRoot))) return null
  return { job: buildBackgroundJobView(job), ...readBackgroundOutput(job.output, { since, maxChars }) }
}

export function getBackgroundCommandDisplay(jobId, projectRoot) {
  if (!projectScopeKey(projectRoot)) return null
  const job = backgroundJobs.get(String(jobId || '').trim())
  if (!job || normalizeBackgroundJobStatus(job) !== 'running' || projectScopeKey(job.projectRoot) !== projectScopeKey(projectRoot)) return null
  const metadata = normalizeBackgroundCommandMetadata(job)
  return metadata.program ? metadata : null
}

// A stop that failed or threw did not end the job: a running job may report its end again,
// and one that exited on its own meanwhile reports that end now, once.
function releaseStopRequest(id) {
  const latest = backgroundJobs.get(id)
  if (!latest?.stopRequested) return latest
  latest.stopRequested = false
  if (latest.status === 'exited') queueJobEndNotice(latest)
  return latest
}

export async function stopBackgroundCommand(jobId, { reason = 'Stopped by user.', force = true, projectRoot } = {}) {
  await recoverBackgroundCommands()
  const id = String(jobId ?? '').trim()
  if (!id) throw new Error('Background command id is required.')
  const job = backgroundJobs.get(id)
  // User-side shutdown may be global. Model calls always supply their trusted project.
  if (!job || (projectRoot !== undefined && (
    !projectScopeKey(projectRoot) || projectScopeKey(job.projectRoot) !== projectScopeKey(projectRoot)
  ))) throw new Error(`Background command not found: ${id}`)
  if (normalizeBackgroundJobStatus(job) !== 'running') {
    return { stopped: false, alreadyStopped: true, job: buildBackgroundJobView(job) }
  }
  await (job.ownershipReady ?? job.identityPromise)
  const current = backgroundJobs.get(id)
  if (normalizeBackgroundJobStatus(current) !== 'running') {
    return { stopped: false, alreadyStopped: true, job: buildBackgroundJobView(current) }
  }
  if (job.recovered && (!job.identityVerified || process.platform !== 'win32')) {
    throw new Error('Stopping this recovered command is unavailable because its process ownership cannot be verified on this platform.')
  }
  // A job ADDOM stops is not news to report to its thread; a failed or throwing stop lifts that again.
  current.stopRequested = true
  let ok = false
  try {
    const jobStop = await leftoverController.stopJob(current)
    if (jobStop === true) {
      ok = true
    } else {
      await captureOwnedDescendants(job, false)
      ok = job.processIdentity
        ? await stopVerifiedBackgroundProcesses(ownedProcesses(job))
        : job.recovered || process.platform === 'win32' ? false : await killProcessTreeByPid(Number(job.pid || 0), !!force)
    }
  } catch (error) {
    releaseStopRequest(id)
    throw error
  }
  if (ok) {
    finalizeBackgroundJob(id, {
      status: 'stopped',
      killReason: String(reason ?? '').trim() || 'Stopped by user.',
      stoppedAt: Date.now(),
    })
  } else {
    // Only a job still running gets the note; one that ended during the stop keeps its outcome.
    const latest = releaseStopRequest(id)
    if (latest && normalizeBackgroundJobStatus(latest) === 'running') {
      latest.killReason = 'Stop request failed; process may still be running.'
    }
  }
  const updated = backgroundJobs.get(id)
  return {
    stopped: !!ok,
    alreadyStopped: false,
    job: updated ? buildBackgroundJobView(updated) : null,
  }
}

/**
 * Stops several jobs with one tree read, one stop call and one check, however many there are. A job
 * without a verified Windows identity takes the single-job path, which explains why it cannot stop.
 */
export async function stopBackgroundCommands(ids = [], { reason = 'Stopped by user.' } = {}) {
  await recoverBackgroundCommands()
  const jobs = [...new Set((Array.isArray(ids) ? ids : []).map((id) => String(id ?? '').trim()).filter(Boolean))]
    .map((id) => backgroundJobs.get(id)).filter((job) => job && normalizeBackgroundJobStatus(job) === 'running')
  await Promise.allSettled(jobs.map((job) => job.ownershipReady ?? job.identityPromise))
  const batch = process.platform !== 'win32' ? [] : jobs.filter((job) => !job.foregroundJobToken && job.processIdentity
    && normalizeBackgroundJobStatus(backgroundJobs.get(job.id)) === 'running' && (!job.recovered || job.identityVerified))
  let stopped = 0
  for (const job of jobs.filter((entry) => !batch.includes(entry))) {
    try {
      if ((await stopBackgroundCommand(job.id, { reason, force: true }))?.stopped) stopped += 1
    } catch { /* Best effort across the remaining jobs; the caller re-lists what still runs. */ }
  }
  if (!batch.length) return { requested: jobs.length, stopped }
  // A job ADDOM stops is not news to report to its thread; a failed stop lifts that again.
  for (const job of batch) job.stopRequested = true
  const trees = await readBackgroundProcessTreesByRoot(batch.flatMap(ownedProcesses)).catch(() => null)
  for (const job of batch) {
    recordOwnedTree(job, trees && ownedProcesses(job).flatMap((row) => trees.get(`${row.pid}:${row.processIdentity}`) || []))
  }
  const remaining = await stopVerifiedBackgroundProcessRows(batch.flatMap(ownedProcesses)).catch(() => null)
  for (const job of batch) {
    if (remaining && ownedProcesses(job).every((row) => remaining[row.pid] !== row.processIdentity)) {
      finalizeBackgroundJob(job.id, { status: 'stopped', killReason: String(reason ?? '').trim() || 'Stopped by user.', stoppedAt: Date.now() })
      stopped += 1
    } else {
      const latest = releaseStopRequest(job.id)
      if (latest && normalizeBackgroundJobStatus(latest) === 'running') latest.killReason = 'Stop request failed; process may still be running.'
    }
  }
  persistBackgroundJobs()
  return { requested: jobs.length, stopped }
}

export async function stopAllBackgroundCommands({ projectRoot = '', reason = 'Stopped by user.' } = {}) {
  await refreshBackgroundCommands({ statusOnly: true })
  return stopBackgroundCommands(listBackgroundCommands({ projectRoot }).map((row) => row.id), { reason })
}

const leftoverController = createForegroundLeftoverController({
  backgroundJobs,
  nextJobId: () => `bg-${Date.now()}-${backgroundJobSeq++}`,
  recover: () => recoverBackgroundCommands(),
  persist: persistBackgroundJobs,
  finalize: finalizeBackgroundJob,
  captureDisplay: captureBackgroundDisplay,
  schedulePortRechecks,
  resolveProgram: resolveBackgroundJobProgram,
  trimRetention: trimBackgroundJobRetention,
})

export const registerForegroundLeftoverJob = (options) => leftoverController.registerLeftoverJob(options)

const wakeController = createBackgroundCommandWakeController({
  backgroundJobs,
  jobEndNotices,
  normalizeBackgroundJobStatus,
  buildBackgroundJobView,
  projectScopeKey,
  refreshDetached: () => { refreshRecoveredBackgroundCommands({ observeDisplay: false }).catch(() => {}) },
  stopMany: (ids, opts) => stopBackgroundCommands(ids, opts),
})

export const {
  onWakeBackgroundCommandsChange,
  runningWakeBackgroundCommandCount,
  stopThreadWakeBackgroundCommands,
  waitForBackgroundCommand,
  wakeBackgroundCommandSnapshot,
} = wakeController
