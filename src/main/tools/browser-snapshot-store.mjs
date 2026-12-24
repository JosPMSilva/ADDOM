import { getDb } from '../memory/db.mjs'

// The browser snapshots a thread's requests carried, kept across an app restart. They sit near the
// top of the history, so a request without them no longer matches the provider's cached prefix.
const idList = (threadIds) => (Array.isArray(threadIds) ? threadIds : [threadIds])
  .map((value) => String(value || '').trim()).filter(Boolean)

export function loadBrowserSnapshots(threadId, db = getDb()) {
  const row = db.prepare('SELECT snapshots_json FROM thread_browser_snapshots WHERE thread_id = ?').get(String(threadId || ''))
  try {
    const rows = JSON.parse(row?.snapshots_json || '[]')
    return Array.isArray(rows) ? rows.filter((entry) => entry?.turnId && typeof entry.block?.content === 'string') : []
  } catch {
    return []
  }
}

export function saveBrowserSnapshots(threadId, snapshots = [], db = getDb()) {
  if (!snapshots.length) return deleteBrowserSnapshots(threadId, db)
  return db.prepare(`
    INSERT INTO thread_browser_snapshots (thread_id, snapshots_json) VALUES (?, ?)
    ON CONFLICT(thread_id) DO UPDATE SET snapshots_json = excluded.snapshots_json
  `).run(String(threadId), JSON.stringify(snapshots)).changes
}

export function deleteBrowserSnapshots(threadIds = [], db = getDb()) {
  const remove = db.prepare('DELETE FROM thread_browser_snapshots WHERE thread_id = ?')
  return idList(threadIds).reduce((count, id) => count + Number(remove.run(id).changes || 0), 0)
}
