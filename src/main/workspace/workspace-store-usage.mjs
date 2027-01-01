import { getDb } from '../memory/db.mjs'
import { automationTurn } from '../automations/automation-turns.mjs'
import {
  mapEventRow,
  now,
} from './workspace-store-utils.mjs'

export function findCanonicalRootEvent(threadId, canonicalEventId) {
  const row = getDb().prepare('SELECT * FROM chat_events WHERE thread_id = ? AND canonical_event_id = ?')
    .get(String(threadId || ''), String(canonicalEventId || ''))
  return row ? mapEventRow(row) : null
}

/** The last events of one turn, in order: how it ended and what it said last. */
export function listTurnEndEvents(threadId, turnId, limit = 60) {
  return getDb().prepare('SELECT * FROM chat_events WHERE thread_id = ? AND turn_id = ? ORDER BY event_id DESC LIMIT ?')
    .all(threadId, turnId, limit).reverse().map(mapEventRow)
}

export function listTimeline(threadId, { limit = 1500, afterEventId = 0 } = {}) {
  const db = getDb()
  const tid = String(threadId ?? '').trim()
  if (!tid) return []

  const cap = Math.max(1, Math.min(5000, Math.round(Number(limit) || 1500)))
  const after = Math.max(0, Math.round(Number(afterEventId) || 0))
  const rows = after > 0
    ? db.prepare(`
      SELECT *
      FROM chat_events
      WHERE thread_id = ? AND event_id > ? AND kind NOT IN ('approval_decision','browser_action')
      ORDER BY event_id ASC
      LIMIT ?
    `).all(tid, after, cap)
    : db.prepare(`
      SELECT *
      FROM chat_events
      WHERE thread_id = ? AND kind NOT IN ('approval_decision','browser_action')
      ORDER BY event_id ASC
      LIMIT ?
    `).all(tid, cap)

  return rows.map(mapEventRow)
}

export function touchProjectUsage(projectId, provider = '', model = '') {
  const db = getDb()
  const pid = String(projectId ?? '').trim()
  if (!pid) return false

  const ts = now()
  db.prepare(`
    UPDATE workspace_projects
    SET
      last_worked_at = ?,
      last_opened_at = ?,
      last_provider = CASE WHEN LENGTH(?) > 0 THEN ? ELSE last_provider END,
      last_model = CASE WHEN LENGTH(?) > 0 THEN ? ELSE last_model END
    WHERE id = ?
  `).run(ts, ts, String(provider ?? ''), String(provider ?? ''), String(model ?? ''), String(model ?? ''), pid)
  return true
}

// The route the user picked in a thread, saved at once so the thread shows it again after a switch.
// Only the route changes: the thread does not move up the list for a pick.
export function setThreadRoute(threadId, provider = '', model = '') {
  const tid = String(threadId ?? '').trim()
  const providerId = String(provider ?? '').trim()
  if (!tid || !providerId) return false
  const result = getDb().prepare('UPDATE chat_threads SET last_provider = ?, last_model = ? WHERE id = ?')
    .run(providerId, String(model ?? '').trim(), tid)
  return Number(result?.changes || 0) > 0
}

// A turn records its route on the thread when it starts. Writes after that pass keepThreadRoute, so a
// model the user picks while the turn runs stays the thread's pick.
export function touchProjectUsageByThread(threadId, provider = '', model = '', { keepThreadRoute = false } = {}) {
  const db = getDb()
  const tid = String(threadId ?? '').trim()
  if (!tid) return false

  const providerId = String(provider ?? '').trim()
  const modelId = String(model ?? '').trim()
  const ts = now()
  const routeProvider = keepThreadRoute ? '' : providerId
  const routeModel = keepThreadRoute ? '' : modelId
  db.prepare(`
    UPDATE chat_threads
    SET
      updated_at = ?,
      last_provider = CASE WHEN LENGTH(?) > 0 THEN ? ELSE last_provider END,
      last_model = CASE WHEN LENGTH(?) > 0 THEN ? ELSE last_model END
    WHERE id = ?
  `).run(ts, routeProvider, routeProvider, routeModel, routeModel, tid)

  const row = db.prepare('SELECT project_id FROM chat_threads WHERE id = ?').get(tid)
  // An automation works with its own model; the project keeps the user's.
  if (!row?.project_id || automationTurn(tid)) return false
  return touchProjectUsage(row.project_id, providerId, modelId)
}
