// These are execution facts, never an interpretation of the task or the agent's prose.
export function normalizeSubagentActivity(value) {
  if (!value || !['started', 'refused', 'refusedBecauseOff'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0)
    || value.refusedBecauseOff > value.refused
    || (value.refusedByUser !== undefined && (!Number.isSafeInteger(value.refusedByUser) || value.refusedByUser < 0 || value.refusedByUser > value.refused))) return null
  return { started: value.started, refused: value.refused, refusedBecauseOff: value.refusedBecauseOff,
    ...(value.refusedByUser ? { refusedByUser: value.refusedByUser } : {}) }
}

export function formatSubagentActivity(value) {
  const facts = normalizeSubagentActivity(value)
  if (!facts) return ''
  const refusal = facts.refused ? `; ${facts.refused} spawn request${facts.refused === 1 ? '' : 's'} refused` : ''
  const off = facts.refusedBecauseOff ? ` (${facts.refusedBecauseOff === facts.refused ? '' : `${facts.refusedBecauseOff} because `}subagents were off for this request)` : ''
  const userChoice = facts.refusedByUser ? ' The user chose not to allow more subagents for this request.' : ''
  return `Subagents: ${facts.started || 'none'} started${refusal}${off}.${userChoice}`
}

/** Events must be the repository's ordered, run-scoped log (including compacted history). */
export function summarizeSubagentActivity(graph, events = [], conversationIdsByNode = {}) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const startedNodes = new Set(graph.attempts.filter(attempt => attempt.startedAt != null).map(attempt => attempt.nodeId))
  const startedByParent = new Map(), factsByParent = new Map(), pendingCalls = new Map()
  const facts = parentId => {
    if (!factsByParent.has(parentId)) factsByParent.set(parentId, { started: 0, refused: 0, refusedBecauseOff: 0 })
    return factsByParent.get(parentId)
  }
  for (const node of nodes.values()) if (startedNodes.has(node.id)) facts(node.id)
  for (const node of nodes.values()) {
    if (!nodes.has(node.parentNodeId) || !startedNodes.has(node.id)) continue
    if (!startedByParent.has(node.parentNodeId)) startedByParent.set(node.parentNodeId, new Set())
    const conversationId = node.conversationId || conversationIdsByNode[node.id]
    startedByParent.get(node.parentNodeId).add(conversationId ? `conversation:${conversationId}` : `node:${node.id}`)
  }
  for (const [parentId, identities] of startedByParent) facts(parentId).started = identities.size
  for (const event of events) {
    if (event.runId !== graph.run.id || !nodes.has(event.nodeId)) continue
    const payload = event.payload || {}, callId = payload.toolCallId
    if (!callId) continue // Missing correlation is unknown, not evidence of a refusal.
    const key = `${event.nodeId}\0${callId}`
    if (event.kind === 'agent_tool_started') pendingCalls.set(key, payload.toolName)
    if (event.kind !== 'agent_tool_completed') continue
    const toolName = pendingCalls.get(key)
    pendingCalls.delete(key)
    const outcome = payload.toolOutcome
    if (toolName !== 'spawn_agent' || outcome?.execution !== 'not_started' || !['blocked', 'denied'].includes(outcome.decision)) continue
    facts(event.nodeId).refused++
    if (outcome.denyReason === 'subagents_off') facts(event.nodeId).refusedBecauseOff++
    if (outcome.denyReason === 'user_denied') facts(event.nodeId).refusedByUser = (facts(event.nodeId).refusedByUser || 0) + 1
  }
  return factsByParent
}
