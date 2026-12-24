import { isTerminalCanonicalRootLifecycle } from '../../../common/chat/execution-event-contract.mjs'
import { createEmptyLiveExecutionState } from './live-execution-store.mjs'

const TERMINAL_TURN_EVENT_KINDS = new Set([
  'turn_completed',
  'turn_cancelled',
  'turn_interrupted',
  'turn_failure',
  'chat_cancelled',
  'assistant_final',
  'assistant_error',
])

function isTerminalTurnEvent(event) {
  const kind = String(event?.kind || '').trim().toLowerCase()
  if (TERMINAL_TURN_EVENT_KINDS.has(kind)) return true
  if (kind !== 'turn_state') return false
  if (event?.meta?.provisional === true) return false
  const state = String(event?.meta?.state || '').trim().toLowerCase()
  return event?.meta?.terminal === true
    || isTerminalCanonicalRootLifecycle(event?.canonical?.lifecycle)
    || isTerminalCanonicalRootLifecycle(state)
}

// Where a thread's loaded history ends, so a revisit can ask only for what came after it.
// A progressive row in an unfinished turn is rewritten in place under its event id until its
// lifecycle is terminal, so the check starts just before the first still-open row and compares
// those rows with what was loaded. A progressive row whose turn (or reasoning round) has already
// settled is no longer mutable and does not pull the cursor back across historical turns.
export function buildThreadHistoryCursor(events = []) {
  const rows = Array.isArray(events) ? events : []
  let lastEventId = 0
  const turnEndByTurnId = new Map()
  const reasoningDoneByRound = new Map()
  for (const event of rows) {
    const eventId = Number(event?.eventId || 0)
    if (eventId > lastEventId) lastEventId = eventId
    const turnId = String(event?.turnId || event?.meta?.turnId || '').trim()
    if (!turnId) continue
    if (isTerminalTurnEvent(event)) {
      turnEndByTurnId.set(turnId, Math.max(turnEndByTurnId.get(turnId) || 0, eventId))
    }
    if (String(event?.kind || '').trim().toLowerCase() === 'reasoning_done' && event?.meta?.round != null) {
      const roundKey = `${turnId}:${event.meta.round}`
      reasoningDoneByRound.set(roundKey, Math.max(reasoningDoneByRound.get(roundKey) || 0, eventId))
    }
  }
  const openRows = []
  for (const event of rows) {
    const canonical = event?.canonical
    if (!canonical?.progressiveKey || isTerminalCanonicalRootLifecycle(canonical.lifecycle)) continue
    const eventId = Number(event?.eventId || 0)
    const turnId = String(event?.turnId || event?.meta?.turnId || '').trim()
    if (turnId && (turnEndByTurnId.get(turnId) || 0) > eventId) continue
    if (String(event?.kind || '').trim().toLowerCase() === 'execution_reasoning_chunk'
      && turnId && event?.meta?.round != null
      && (reasoningDoneByRound.get(`${turnId}:${event.meta.round}`) || 0) > eventId) {
      continue
    }
    openRows.push(fingerprintRow(event))
  }
  const firstOpen = openRows.reduce((min, row) => Math.min(min, row.eventId), Number.POSITIVE_INFINITY)
  const resumeAfter = Number.isFinite(firstOpen) ? Math.max(0, firstOpen - 1) : lastEventId
  let tailEventCount = 0
  if (openRows.length > 0) {
    for (const event of rows) {
      if (Number(event?.eventId || 0) > resumeAfter) tailEventCount += 1
    }
  }
  return {
    lastEventId,
    resumeAfter,
    openRows,
    tailEventCount,
  }
}

function fingerprintRow(event) {
  return {
    eventId: Number(event?.eventId || 0),
    lifecycle: String(event?.canonical?.lifecycle || ''),
    content: String(event?.content ?? ''),
    meta: JSON.stringify(event?.meta ?? null),
  }
}

// True when nothing new arrived after the cursor and every open progressive row kept its stored
// state.
export function isThreadHistoryUnchanged(cursor, rows = []) {
  if (!cursor || !Array.isArray(rows)) return false
  const open = Array.isArray(cursor.openRows) ? cursor.openRows : []
  const expectedCount = Number.isFinite(cursor.tailEventCount) ? cursor.tailEventCount : open.length
  if (rows.length !== expectedCount) return false
  const lastEventId = Number(cursor.lastEventId || 0)
  const byId = open.length > 0 ? new Map(open.map((row) => [row.eventId, row])) : null
  let matchedOpen = 0
  for (const event of rows) {
    const eventId = Number(event?.eventId || 0)
    if (eventId > lastEventId) return false
    const held = byId?.get(eventId)
    if (!held) continue
    const now = fingerprintRow(event)
    if (held.lifecycle !== now.lifecycle || held.content !== now.content || held.meta !== now.meta) {
      return false
    }
    matchedOpen += 1
  }
  return matchedOpen === open.length
}

// Inactive threads keep their loaded history while they are among the most recently opened;
// older ones drop it (their route, drafts prefix, pending question and dock stay) and load again
// when opened. The open thread and threads with a live or reattaching turn always keep theirs.
export const THREAD_HISTORY_CACHE_LIMIT = 6

const HISTORY_FIELDS = Object.freeze(['messages', 'timeline', 'toolActivity'])

function holdsHistory(session) {
  return HISTORY_FIELDS.some((field) => Array.isArray(session?.[field]) && session[field].length > 0)
    || Boolean(session?.historyCursor)
}

export function evictColdThreadHistories(threadStateById = {}, {
  recentThreadIds = [],
  activeThreadId = '',
  isProtected = () => false,
  limit = THREAD_HISTORY_CACHE_LIMIT,
} = {}) {
  const map = threadStateById && typeof threadStateById === 'object' ? threadStateById : {}
  const kept = new Set(recentThreadIds.filter((id) => id && id !== activeThreadId).slice(-limit))
  let next = map
  for (const [threadId, session] of Object.entries(map)) {
    if (threadId === activeThreadId || kept.has(threadId) || !holdsHistory(session) || isProtected(threadId, session)) continue
    if (next === map) next = { ...map }
    next[threadId] = {
      ...session,
      messages: [],
      timeline: [],
      toolActivity: [],
      liveExecution: createEmptyLiveExecutionState(),
      historyCursor: null,
    }
  }
  return next
}

// Most recent last, each thread once.
export function noteThreadVisit(recentThreadIds = [], threadId = '') {
  const id = String(threadId || '').trim()
  if (!id) return recentThreadIds
  return [...recentThreadIds.filter((entry) => entry !== id), id].slice(-(THREAD_HISTORY_CACHE_LIMIT * 4))
}
