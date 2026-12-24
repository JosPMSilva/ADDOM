import { randomUUID } from 'node:crypto'
import { normalizeUserTabRecordingState } from '../../common/browser-action-evidence.mjs'

// One bounded, process-local state per session, not an execution fact. If storage is down this
// cannot survive a crash; the next snapshot reads live tabs.
const incomplete = new WeakMap()
// Keep only the bounded warning after the last tab closes (never page bodies).
const closedOwners = new Map()
export function userTabRecordingState(sessionOrOwner) {
  return normalizeUserTabRecordingState(typeof sessionOrOwner === 'string'
    ? closedOwners.get(sessionOrOwner) : sessionOrOwner && incomplete.get(sessionOrOwner))
}

export async function markUnrecordedUserTabAction(session, action, persistMarker) {
  const marker = { version: 1, type: 'unrecorded_user_tab_action', attemptId: randomUUID(), action, createdAt: Date.now() }
  const state = { version: 1, state: 'incomplete', reason: marker.type,
    unrecordedCount: Math.min(Number.MAX_SAFE_INTEGER, (incomplete.get(session)?.unrecordedCount || 0) + 1),
    lastAction: action, lastAttemptId: marker.attemptId, lastMarkerPersisted: false, updatedAt: marker.createdAt }
  incomplete.set(session, state)
  if (session.key) {
    closedOwners.delete(session.key)
    closedOwners.set(session.key, state)
    if (closedOwners.size > 128) closedOwners.delete(closedOwners.keys().next().value)
  }
  try {
    const saved = await persistMarker?.(marker)
    if (incomplete.get(session) === state) state.lastMarkerPersisted = saved === true
  } catch { /* The explicit in-memory state remains; never invent a durable fact. */ }
}
