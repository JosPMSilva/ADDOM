import { discardBackgroundHelpers } from '../chat/background-helper-runs.mjs'
const ACTIVE_WORK_REQUIRES_STOP = 'active_work_requires_stop'
const ACTIVE_WORK_SETTLEMENT_TIMEOUT = 'active_work_settlement_timeout'
const BACKGROUND_JOBS_STOP_FAILED = 'background_jobs_stop_failed'

function normalizeId(value) {
  return String(value ?? '').trim()
}

export function resolveWorkspaceDisposalFilter({
  scope = '',
  projectId = '',
  threadId = '',
} = {}) {
  const normalizedScope = normalizeId(scope).toLowerCase()
  if (normalizedScope === 'thread') {
    const id = normalizeId(threadId)
    if (!id) throw new Error('threadId is required')
    return { threadId: id }
  }
  if (normalizedScope === 'project') {
    const id = normalizeId(projectId)
    if (!id) throw new Error('projectId is required')
    return { projectId: id }
  }
  if (normalizedScope === 'workspace') return {}
  throw new Error('scope must be thread, project, or workspace')
}

async function listScopedBackgroundJobs(backgroundJobs, filter) {
  if (typeof backgroundJobs?.list !== 'function') return []
  const rows = await backgroundJobs.list(filter)
  return Array.isArray(rows) ? rows : []
}

export async function getWorkspaceDisposalImpact({
  runRegistry,
  backgroundJobs = null,
  scope,
  projectId,
  threadId,
} = {}) {
  const filter = resolveWorkspaceDisposalFilter({ scope, projectId, threadId })
  const activeRuns = typeof runRegistry?.list === 'function'
    ? runRegistry.list(filter)
    : []
  const runningJobs = await listScopedBackgroundJobs(backgroundJobs, filter)
  return {
    ok: true,
    requiresStop: activeRuns.length > 0 || runningJobs.length > 0,
    activeRuns,
    backgroundJobs: runningJobs,
  }
}

export async function disposeWorkspaceScope({
  runRegistry,
  backgroundJobs = null,
  scope,
  projectId,
  threadId,
  stopActive = false,
  mutate,
} = {}) {
  if (typeof mutate !== 'function') throw new Error('mutate is required')
  const settlement = await settleWorkspaceScope({
    runRegistry,
    backgroundJobs,
    scope,
    projectId,
    threadId,
    stopActive,
  })
  if (!settlement?.ok) return settlement
  return await mutate()
}

export async function settleWorkspaceScope({
  runRegistry,
  backgroundJobs = null,
  scope,
  projectId,
  threadId,
  stopActive = false,
} = {}) {
  const filter = resolveWorkspaceDisposalFilter({ scope, projectId, threadId })
  const activeRuns = typeof runRegistry?.list === 'function'
    ? runRegistry.list(filter)
    : []
  const runningJobs = await listScopedBackgroundJobs(backgroundJobs, filter)
  if ((activeRuns.length > 0 || runningJobs.length > 0) && stopActive !== true) {
    return { ok: false, error: ACTIVE_WORK_REQUIRES_STOP, activeRuns, backgroundJobs: runningJobs }
  }
  await discardBackgroundHelpers(filter)
  if (activeRuns.length > 0) {
    const settlement = await runRegistry.cancelAndWait(filter, {
      reason: 'Stopped before changing workspace availability.',
    })
    if (!settlement?.ok) {
      return {
        ok: false,
        error: ACTIVE_WORK_SETTLEMENT_TIMEOUT,
        activeRuns: Array.isArray(settlement?.runs) ? settlement.runs : activeRuns,
        backgroundJobs: runningJobs,
      }
    }
  }
  // Runs settle first so a stopping agent cannot start another job afterwards.
  if (stopActive === true && typeof backgroundJobs?.stopAll === 'function') {
    const stopped = await backgroundJobs.stopAll(filter, {
      reason: 'Stopped before changing workspace availability.',
    })
    const remaining = Array.isArray(stopped?.remaining) ? stopped.remaining : []
    if (!stopped?.ok || remaining.length > 0) {
      return {
        ok: false,
        error: BACKGROUND_JOBS_STOP_FAILED,
        retryable: true,
        activeRuns: [],
        backgroundJobs: remaining,
      }
    }
  }
  return { ok: true, activeRuns, backgroundJobs: runningJobs }
}
