import { getDb } from '../memory/db.mjs'

/** The project a thread belongs to, for reading that thread's attachments; empty for an archived one. */
export function projectIdForThread(threadId = '') {
  const row = getDb().prepare('SELECT project_id FROM chat_threads WHERE id = ? AND archived = 0').get(String(threadId || ''))
  return String(row?.project_id ?? '').trim()
}
