import { getDb } from '../../memory/db.mjs'

export function contextOwner(threadId, db = getDb()) {
  const hasRegistry = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='continuity_context_owners'").get()
  if (!hasRegistry) return db.prepare(`SELECT t.id,'chat' kind,t.id root_thread_id,t.project_id,p.path,t.title
    FROM chat_threads t JOIN workspace_projects p ON p.id=t.project_id WHERE t.id=?`).get(threadId) || null
  return db.prepare(`SELECT o.*,p.path,t.title FROM continuity_context_owners o
    JOIN workspace_projects p ON p.id=o.project_id JOIN chat_threads t ON t.id=o.root_thread_id WHERE o.id=?`).get(threadId) || null
}

export function registerAgentContextOwner({ conversationId, rootThreadId, db = getDb() }) {
  const conversation = db.prepare('SELECT id,root_thread_id,project_id FROM agent_conversations WHERE id=?').get(conversationId)
  if (!conversation || conversation.root_thread_id !== rootThreadId) throw new Error('Agent context does not belong to this root thread')
  const id = `agent-context:${conversation.id}`
  db.prepare(`INSERT INTO continuity_context_owners(id,kind,root_thread_id,project_id,conversation_id) VALUES(?,'agent',?,?,?)
    ON CONFLICT(id) DO NOTHING`).run(id, rootThreadId, conversation.project_id, conversationId)
  return contextOwner(id, db)
}

export function contextSourceWatermark(threadId, db = getDb()) {
  const owner = contextOwner(threadId, db)
  if (!owner) throw new Error('Context owner not found')
  const sourceMax = Number(db.prepare('SELECT MAX(event_id) n FROM continuity_event_sources WHERE thread_id=?').get(threadId)?.n || 0)
  return owner.kind === 'agent' ? sourceMax : Math.max(sourceMax,
    Number(db.prepare('SELECT MAX(event_id) n FROM chat_events WHERE thread_id=?').get(threadId)?.n || 0))
}
