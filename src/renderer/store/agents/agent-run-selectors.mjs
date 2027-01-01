import { agentDisplayStatus } from './agent-display-status.mjs'
import { nodeKey, scopeKey, TERMINAL_STATUSES } from './agent-run-normalizers.mjs'

export const ATTENTION_PRIORITY = Object.freeze({
  approval_required: 5,
  failed: 4,
  cut_off: 3,
  waiting: 3,
  paused: 2,
  cancelling: 1,
})

function children(state, runId, nodeId) {
  return (state.childIdsByParent[nodeKey(runId, nodeId)] || [])
    .map((id) => state.nodesById[id])
    .filter(Boolean)
}

// A node stopped by a round or token limit stays `failed` in the graph; summaries show it as cut off.
function displayStatus(state, node) {
  return agentDisplayStatus(node, state.attemptsById?.[node.attemptId] || null)
}

function descendants(state, runId, nodeId) {
  const result = []
  const stack = [...children(state, runId, nodeId)].reverse()
  while (stack.length > 0) {
    const node = stack.pop()
    result.push(node)
    stack.push(...children(state, runId, node.id).reverse())
  }
  return result
}

// One addressable agent is one durable conversation: a follow-up runs as a new node in the same
// conversation. Records without a binding (older runs) fall back to the node itself.
export function agentConversationIdentity(node) {
  const conversationId = String(node?.conversationId || '').trim()
  return conversationId
    ? `conversation:${conversationId}`
    : `node:${String(node?.runId || '')}:${String(node?.id || '')}`
}

// Distinct helper conversations under a node that finished at least one task. Execution and
// attempt counters stay per node; this answers "how many helpers did work".
// Distinct helper conversations under a node that started, whatever their outcome: the turn's
// whole team, so a cut-off or failed helper is still counted (its outcome shows on its own row).
function distinctDescendantRows(state, runId, nodeId) {
  const self = state.nodesById?.[nodeId] || null
  const selfIdentity = self ? agentConversationIdentity(self) : ''
  return descendants(state, runId, nodeId).filter((row) => !selfIdentity || agentConversationIdentity(row) !== selfIdentity)
}

export function selectStartedDescendantAgents(state, runId, nodeId) {
  return new Set(distinctDescendantRows(state, runId, nodeId).map((row) => agentConversationIdentity(row)))
}

export function selectCompletedDescendantAgents(state, runId, nodeId) {
  const identities = new Set()
  for (const row of distinctDescendantRows(state, runId, nodeId)) {
    if (displayStatus(state, row) === 'completed') identities.add(agentConversationIdentity(row))
  }
  return identities
}

export function selectAgentDescendantSummary(state, runId, nodeId) {
  const rows = distinctDescendantRows(state, runId, nodeId)
  const grouped = new Map()
  for (const row of rows) {
    const identity = agentConversationIdentity(row)
    const members = grouped.get(identity) || []
    members.push(row)
    grouped.set(identity, members)
  }
  const result = {
    // Execution counter stays per descendant node; attention reflects each conversation's latest state.
    total: rows.length,
    active: 0,
    completed: 0,
    failed: 0,
    cutOff: 0,
    attentionStatus: null,
  }
  let highest = 0
  for (const members of grouped.values()) {
    const row = members.filter((candidate) => !TERMINAL_STATUSES.has(candidate.status)).sort(compareLatestNode)[0]
      || members.slice().sort(compareLatestNode)[0]
    const status = displayStatus(state, row)
    if (status === 'completed') result.completed += 1
    if (status === 'failed') result.failed += 1
    if (status === 'cut_off') result.cutOff += 1
    if (!TERMINAL_STATUSES.has(row.status)) result.active += 1
    const priority = ATTENTION_PRIORITY[status] || 0
    if (priority > highest) {
      highest = priority
      result.attentionStatus = status
    }
  }
  return result
}

function compareLatestNode(left, right) {
  return Number(right?.finishedAt || right?.startedAt || right?.createdAt || 0)
    - Number(left?.finishedAt || left?.startedAt || left?.createdAt || 0)
    || Number(right?.startedAt || right?.createdAt || 0) - Number(left?.startedAt || left?.createdAt || 0)
    || Number(right?.createdAt || 0) - Number(left?.createdAt || 0)
    || String(right?.id || '').localeCompare(String(left?.id || ''))
}

/**
 * Header-trigger state taken from the canonical agent graph so the trigger is right for every run
 * in the thread including nested agents. Multi-turn follow-up executions collapse by durable
 * conversation identity just like the navigator. An agent that failed or was cut off before `seenUntil`
 * (the user's latest message) no longer asks for attention; the agents panel keeps showing it.
 */
export function selectAgentCompanionStatus(state, { projectId, threadId, seenUntil = 0 } = {}) {
  const runIds = state.runIdsByScope?.[scopeKey(projectId, threadId)] || []
  const grouped = new Map()
  for (const runId of runIds) {
    const run = state.runsById[runId]
    if (!run) continue
    for (const node of descendants(state, runId, run.rootNodeId)) {
      const identity = agentConversationIdentity(node)
      const members = grouped.get(identity) || []
      members.push(node)
      grouped.set(identity, members)
    }
  }
  let total = 0
  let activeCount = 0
  let failedCount = 0
  let cutOffCount = 0
  let attentionStatus = null
  let highest = 0
  for (const members of grouped.values()) {
    const node = members.filter((candidate) => !TERMINAL_STATUSES.has(candidate.status)).sort(compareLatestNode)[0]
      || members.slice().sort(compareLatestNode)[0]
    const status = displayStatus(state, node)
    total += 1
    if (!TERMINAL_STATUSES.has(node.status)) activeCount += 1
    else if (Number(node.finishedAt || 0) < Number(seenUntil || 0)) continue
    if (status === 'failed') failedCount += 1
    if (status === 'cut_off') cutOffCount += 1
    const priority = ATTENTION_PRIORITY[status] || 0
    if (priority > highest) {
      highest = priority
      attentionStatus = status
    }
  }
  return {
    visible: total > 0,
    total,
    activeCount,
    failedCount,
    cutOffCount,
    attentionStatus,
  }
}

/**
 * Resolves the thread's selected agent without guessing a run. A selection whose node is gone after
 * reload reports `missing` so the surface can say so instead of silently substituting a sibling.
 */
export function selectThreadSelectedAgentRoute(state, threadId) {
  const thread = String(threadId || '')
  const prefix = `${thread}:`
  for (const [key, presentation] of Object.entries(state.presentationByScope)) {
    if (!key.startsWith(prefix)) continue
    const nodeId = String(presentation?.selectedNodeId || '')
    if (!nodeId) continue
    const runId = key.slice(prefix.length)
    const node = state.nodesById[nodeId] || null
    const run = state.runsById[runId] || null
    if (node && run && run.threadId === thread && node.runId === runId) {
      return { runId, nodeId, node, run, missing: false }
    }
    return { runId, nodeId, node: null, run, missing: true }
  }
  return null
}

/** Ancestor labels between the run root and the node, nearest-last, for a short breadcrumb. */
export function selectAgentAncestry(state, runId, nodeId) {
  const chain = []
  const start = state.nodesById[nodeId]
  let current = state.nodesById[start?.parentNodeId]
  while (current && current.runId === runId && current.id !== start?.rootNodeId) {
    chain.unshift({
      nodeId: current.id,
      label: current.roleLabel || current.taskSummary || current.id,
    })
    current = state.nodesById[current.parentNodeId]
  }
  return chain
}
