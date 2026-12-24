import { getDb } from '../memory/db.mjs'
import { getSettings } from '../settings.mjs'
import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'

// Permission mode per thread. A thread uses the mode the user picked for it; one without a pick
// uses the default mode in settings, which is also where new threads start.

/** The mode picked for this thread, or '' when it has none. */
export function readThreadPermissionModePick(threadId, db = getDb()) {
  const tid = String(threadId ?? '').trim()
  if (!tid) return ''
  const row = db.prepare('SELECT mode FROM thread_permission_modes WHERE thread_id = ?').get(tid)
  return row?.mode ? normalizePermissionMode(row.mode) : ''
}

/** Saves the mode picked for a thread. Returns the mode now in force for it. */
export function saveThreadPermissionModePick(threadId, mode, db = getDb()) {
  const tid = String(threadId ?? '').trim()
  if (!tid) throw new Error('threadId is required')
  const thread = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(tid)
  if (!thread) throw new Error('Thread not found.')
  const normalized = normalizePermissionMode(mode)
  db.prepare(`
    INSERT INTO thread_permission_modes (thread_id, mode, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(thread_id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at
  `).run(tid, normalized, Date.now())
  return normalized
}

/**
 * The mode a thread's work runs under now. Read at every step, so a switch in that thread applies at
 * its next action and a switch in another thread never does. When the pick cannot be read, Ask.
 */
export function resolveThreadPermissionMode(threadId, settings = getSettings()) {
  try {
    return readThreadPermissionModePick(threadId) || normalizePermissionMode(settings?.permissionMode)
  } catch {
    return 'ask'
  }
}
