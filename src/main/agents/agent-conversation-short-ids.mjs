import { resolveRootHelperShortId } from './root-helpers.mjs'

export function allocateThreadShortId(db, threadId) {
  const rows = db.prepare(`
    SELECT json_extract(contract_json, '$.shortId') AS short_id
    FROM agent_conversations
    WHERE root_thread_id = ?
  `).all(threadId)
  let maxNumber = 0
  for (const row of rows) {
    const match = String(row?.short_id || '').trim().match(/^agent-(\d+)$/i)
    if (match) maxNumber = Math.max(maxNumber, Number(match[1]))
  }
  return `agent-${Math.max(maxNumber, rows.length) + 1}`
}

export function createAgentConversationShortIdLookup(db) {
  return {
    getRootHelperShortId: (threadId, conversationId) => resolveRootHelperShortId(db, threadId, conversationId),
    getShortIdForConversation: (conversationId) => {
      const id = String(conversationId || '').trim()
      if (!id) return ''
      const row = db.prepare(`
        SELECT root_thread_id, json_extract(contract_json, '$.shortId') AS short_id
        FROM agent_conversations
        WHERE id = ?
      `).get(id)
      if (!row) return ''
      const stored = String(row.short_id || '').trim()
      return stored || resolveRootHelperShortId(db, row.root_thread_id, id)
    },
    getShortIdForNode: (nodeId) => {
      const id = String(nodeId || '').trim()
      if (!id) return ''
      const row = db.prepare(`
        SELECT c.id AS conversation_id, c.root_thread_id, json_extract(c.contract_json, '$.shortId') AS short_id
        FROM agent_node_conversation_bindings AS b
        INNER JOIN agent_conversations AS c ON c.id = b.conversation_id
        WHERE b.node_id = ?
      `).get(id)
      if (!row) return ''
      const stored = String(row.short_id || '').trim()
      return stored || resolveRootHelperShortId(db, row.root_thread_id, row.conversation_id)
    },
    getShortIdsForRun: (runId) => {
      const id = String(runId || '').trim()
      const map = new Map()
      if (!id) return map
      const rows = db.prepare(`
        SELECT b.node_id, c.id AS conversation_id, c.root_thread_id, json_extract(c.contract_json, '$.shortId') AS short_id
        FROM agent_node_conversation_bindings AS b
        INNER JOIN agent_conversations AS c ON c.id = b.conversation_id
        WHERE b.run_id = ?
      `).all(id)
      for (const row of rows) {
        const stored = String(row.short_id || '').trim()
        const resolved = stored || resolveRootHelperShortId(db, row.root_thread_id, row.conversation_id)
        if (resolved) map.set(row.node_id, resolved)
      }
      return map
    },
  }
}
