import { replaceActiveLoop } from './chat-turn-state.mjs'
import { assertApplicationWorkStartAllowed } from '../application-work-quiescence.mjs'
import { closeTurnUserMessageInbox } from './chat-turn-user-messages.mjs'
import { getDb } from '../memory/db.mjs'
import { retainToolResultScope } from '../tools/tool-result-active-scopes.mjs'

function hasDurableTerminal(threadId, turnId) {
  return Boolean(getDb().prepare(`SELECT 1 FROM continuity_event_sources WHERE thread_id=?
    AND json_extract(source_json,'$.turnId')=? AND json_extract(source_json,'$.kind')
    IN ('turn_completed','turn_cancelled','turn_interrupted') LIMIT 1`).get(threadId, turnId))
}

const DEFAULT_SETTLE_TIMEOUT_MS = 5_000

function normalizeFilter(filter = {}) {
  const source = filter && typeof filter === 'object' ? filter : {}
  return Object.fromEntries(Object.entries(source)
    .map(([key, value]) => [key, String(value ?? '').trim()])
    .filter(([, value]) => value))
}

function matchesFilter(run, filter = {}) {
  return Object.entries(filter).every(([key, value]) => (
    String(run?.[key] ?? '').trim() === value
  ))
}

function toPublicRun(run = {}) {
  return {
    loopKey: String(run.loopKey || ''),
    windowId: String(run.windowId || ''),
    projectId: String(run.projectId || ''),
    threadId: String(run.threadId || ''),
    turnId: String(run.turnId || ''),
    providerId: String(run.providerId || ''),
    model: String(run.model || ''),
    permissionMode: String(run.permissionMode || ''),
  }
}

function ensureSettlement(run) {
  if (run.settledPromise) return
  run.settled = false
  run.settledPromise = new Promise((resolve) => {
    run.resolveSettled = resolve
  })
}

async function waitForSettlement(runs, timeoutMs) {
  if (runs.length === 0) return { settled: 0, timedOut: 0 }
  let timeoutId = null
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(resolve, timeoutMs)
  })
  await Promise.race([
    Promise.all(runs.map((run) => run.settledPromise)),
    timeout,
  ])
  if (timeoutId) clearTimeout(timeoutId)
  const settled = runs.filter((run) => run.settled === true).length
  return { settled, timedOut: runs.length - settled }
}

export function createChatRunRegistry({
  appendEvent = () => {},
  hasTerminal = hasDurableTerminal,
  settleTimeoutMs = DEFAULT_SETTLE_TIMEOUT_MS,
  assertWorkStartAllowed = assertApplicationWorkStartAllowed,
} = {}) {
  const activeLoops = new Map()
  const unsettledRuns = new Set()
  const releaseScopes = new WeakMap()

  const selectRuns = (filter = {}) => {
    const normalizedFilter = normalizeFilter(filter)
    return [...unsettledRuns].filter((run) => matchesFilter(run, normalizedFilter))
  }

  const cancelAndWait = async (filter = {}, {
    reason = 'Stopped by user.',
    abortReason = null,
    onCancel = null,
  } = {}) => {
    const runs = selectRuns(filter)
    for (const run of runs) {
      if (run.cancelled === true) continue
      const resolvedReason = typeof reason === 'function' ? reason(run) : reason
      run.cancelled = true
      run.cancelReason = String(resolvedReason || 'Stopped by user.')
      try { onCancel?.(run) } catch { /* cancellation presentation is non-fatal */ }
      try { run.abortController?.abort(abortReason || run.cancelReason) } catch { /* best-effort abort propagation */ }
    }
    const settlement = await waitForSettlement(runs, settleTimeoutMs)
    return {
      ok: settlement.timedOut === 0,
      matched: runs.length,
      ...settlement,
      runs: runs.map(toPublicRun),
    }
  }

  return {
    activeLoops,
    register(run) {
      if (!run || typeof run !== 'object') throw new Error('chat run is required')
      if (!String(run.loopKey || '').trim()) throw new Error('chat run loopKey is required')
      assertWorkStartAllowed()
      ensureSettlement(run)
      if (!releaseScopes.has(run)) releaseScopes.set(run, retainToolResultScope(run))
      // Replaced owners remain selectable until their own finalizer settles them.
      unsettledRuns.add(run)
      replaceActiveLoop(activeLoops, run.loopKey, run)
      return run
    },
    settle(loopKey, run) {
      if (!run || typeof run !== 'object') return false
      if (run.threadId && run.turnId) {
        if (!hasTerminal(run.threadId, run.turnId)) appendEvent(run.threadId, {
          turnId: run.turnId, kind: 'turn_interrupted', role: 'system', content: '',
          meta: { status: 'interrupted', reason: 'run_settled_without_terminal' } })
        run.turnStateFinalized = true
      }
      closeTurnUserMessageInbox(run)
      releaseScopes.get(run)?.()
      releaseScopes.delete(run)
      unsettledRuns.delete(run)
      if (activeLoops.get(loopKey) === run) activeLoops.delete(loopKey)
      if (run.settled !== true) {
        run.settled = true
        run.resolveSettled?.()
      }
      return true
    },
    select(filter = {}) {
      return selectRuns(filter)
    },
    list(filter = {}) {
      const normalizedFilter = normalizeFilter(filter)
      return [...activeLoops.values()].filter(run => matchesFilter(run, normalizedFilter)).map(toPublicRun)
    },
    cancelAndWait,
    async interruptAndWait(filter = {}, { reason = 'Application quit.' } = {}) {
      return await cancelAndWait(filter, {
        reason,
        abortReason: 'application_quit',
        onCancel: (run) => {
          if (run.turnStateFinalized || !run.threadId) return
          const finishedAt = Date.now()
          const startedAt = Number(run.startedAt) || finishedAt
          appendEvent(run.threadId, {
            turnId: run.turnId,
            kind: 'turn_interrupted',
            role: 'system',
            content: String(reason || 'Application quit.'),
            meta: {
              state: 'interrupted',
              status: 'interrupted',
              reason: 'application_quit',
              startedAt,
              finishedAt,
              durationMs: Math.max(0, finishedAt - startedAt),
            },
          })
          run.turnStateFinalized = true
        },
      })
    },
  }
}
