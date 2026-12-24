import { getDb } from '../memory/db.mjs'

// Who last wrote each instruction file through ADDOM: the model (update_instructions) or the user (the
// Memory panel), with the revision it left. The panel shows that writer while the file still has that
// revision; any other text on disk was edited outside ADDOM.

const listeners = new Set()
// Called after each recorded write, so an open panel can re-read.
export function onInstructionFileChange(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const fileKey = filePath => (process.platform === 'win32' ? String(filePath).toLowerCase() : String(filePath))

export function recordInstructionFileChange({ filePath = '', revision = '', actor = '', threadId = '', at = Date.now() } = {}, db = getDb()) {
  if (!filePath || !revision || !['model', 'user'].includes(actor)) return
  db.prepare(`INSERT INTO instruction_file_changes (file_key, revision, actor, thread_id, changed_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(file_key) DO UPDATE SET revision = excluded.revision, actor = excluded.actor,
      thread_id = excluded.thread_id, changed_at = excluded.changed_at`)
    .run(fileKey(filePath), String(revision), actor, String(threadId || ''), Number(at) || 0)
  for (const listener of listeners) {
    try { listener({ filePath, actor }) } catch { /* a closed window is not the writer's problem */ }
  }
}

// The last write through ADDOM, or null when ADDOM never wrote this file. A model write names its
// thread (title and project, while the thread still exists).
export function readInstructionFileChange(filePath = '', db = getDb()) {
  if (!filePath) return null
  const row = db.prepare(`SELECT c.revision, c.actor, c.thread_id, c.changed_at, t.project_id, t.title
    FROM instruction_file_changes c LEFT JOIN chat_threads t ON t.id = c.thread_id WHERE c.file_key = ?`).get(fileKey(filePath))
  if (!row) return null
  return { revision: row.revision, actor: row.actor, at: row.changed_at,
    ...(row.project_id ? { threadId: row.thread_id, projectId: row.project_id, threadTitle: String(row.title || '') } : {}) }
}
