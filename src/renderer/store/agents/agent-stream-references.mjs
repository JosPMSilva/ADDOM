import { agentCutOffReason, agentDisplayStatus } from './agent-display-status.mjs'
import {
  ATTENTION_PRIORITY, agentConversationIdentity, selectAgentDescendantSummary, selectCompletedDescendantAgents, selectStartedDescendantAgents,
} from './agent-run-selectors.mjs'
import { isHeadingOnlyThought } from '../../components/chat/live-execution-stream-thoughts.mjs'
import { nodeKey, TERMINAL_STATUSES } from './agent-run-normalizers.mjs'

// A safety cap only: the row ellipsizes at its own width, so wide windows show
// the whole line instead of a fixed 96-character cut.
const PREVIEW_LIMIT = 400

/**
 * Tools that hand work to agents, and therefore mark where children belong in the stream: by tool
 * name, and by the kind the stream gives those rows ("agent" for delegation, "agent_start" for
 * spawn). A follow-up reads as a message to an agent, so it is recognised by its tool name.
 */
const DELEGATION_TOOL_KINDS = Object.freeze(new Set([
  'delegate_to_agents',
  'delegate_tasks',
  'spawn_agent',
  'followup_agent',
  'agent',
  'agent_start',
]))

const DELEGATION_TOOL_NAMES = new Set([
  'delegate_to_agents', 'delegate_tasks', 'spawn_agent', 'followup_agent',
])

export function isAgentDelegationToolKind(toolKind = '') {
  const normalized = String(toolKind || '').trim().toLowerCase()
  if (!normalized) return false
  return DELEGATION_TOOL_KINDS.has(normalized) || normalized.startsWith('delegate_')
}

// A Markdown heading line ("## Result") only titles what follows, and a code fence marker only
// opens or closes a block, so the first line with content is shown. A line ending in a colon
// introduces the answer under it ("The first heading is:" / "# prelaunch"), so that line joins it.
const HEADING_LINE = /^#{1,6}\s/
const FENCE_LINE = /^(?:`{3,}|~{3,})/

function firstLine(value = '') {
  const lines = String(value || '').split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean)
  const index = lines.findIndex((entry) => !HEADING_LINE.test(entry) && !FENCE_LINE.test(entry))
  let line = lines[index] ?? lines[0] ?? ''
  const next = index >= 0 && line.endsWith(':') ? lines.slice(index + 1).find((entry) => !FENCE_LINE.test(entry)) : ''
  if (next) line = `${line} ${next.replace(HEADING_LINE, '').trim()}`
  return line.length > PREVIEW_LIMIT ? `${line.slice(0, PREVIEW_LIMIT - 1)}…` : line
}

function delegationIdFromRootTask(taskSummary = '') {
  const match = String(taskSummary || '').trim().match(/^Delegation\s+(\S+)$/)
  return match ? match[1] : ''
}

/**
 * A reference carries the child's identity, truthful status, and one short line of result — never
 * its prose. Reading the child's own words stays a deliberate step into its conversation.
 *
 * One reference is one helper conversation: a follow-up runs as a new node of the same conversation,
 * so its runs share a row. The row sits where the conversation started and opens, reports and
 * previews its latest run; the helpers it started are counted across all of its runs.
 */
function toReference(state, members) {
  const first = members[0]
  const { run, node } = members[members.length - 1]
  const attempt = state.attemptsById?.[node.attemptId] || null
  const status = agentDisplayStatus(node, attempt)
  let attentionStatus = null, attentionPriority = 0, descendantCount = 0
  const started = new Set(), completed = new Set()
  for (const member of members) {
    const own = agentDisplayStatus(member.node, state.attemptsById?.[member.node.attemptId] || null)
    const descendants = selectAgentDescendantSummary(state, member.run.id, member.node.id)
    for (const candidate of [own, descendants.attentionStatus]) {
      const priority = ATTENTION_PRIORITY[candidate] || 0
      if (priority > attentionPriority) { attentionPriority = priority; attentionStatus = candidate }
    }
    descendantCount += descendants.total
    for (const identity of selectStartedDescendantAgents(state, member.run.id, member.node.id)) started.add(identity)
    for (const identity of selectCompletedDescendantAgents(state, member.run.id, member.node.id)) completed.add(identity)
  }
  const rootNode = state.nodesById?.[first.run.rootNodeId] || null
  const delegationId = String(first.run.delegationId || delegationIdFromRootTask(rootNode?.taskSummary) || '').trim()
  return {
    key: nodeKey(first.run.id, first.node.id),
    runId: run.id,
    // Every run of this conversation, oldest first, so the row anchors at its first delegation.
    runIds: members.map((member) => member.run.id),
    members: members.map((member) => ({ runId: member.run.id, nodeId: member.node.id })),
    ...(delegationId ? { delegationId } : {}),
    nodeId: node.id,
    label: node.metadata?.agentDefinition?.label || node.roleLabel || node.taskSummary || node.id,
    providerId: node.providerId,
    modelId: node.modelId,
    metadata: node.metadata,
    exclusiveUsage: node.exclusiveUsage,
    task: firstLine(node.taskSummary),
    status,
    cutOffReason: agentCutOffReason(node, attempt),
    localModelWaitReason: node.localModelWaitReason || '',
    attentionStatus,
    descendantCount,
    // What the row and the turn header show: each helper once, as in selectTurnSubagentCount.
    descendantAgents: started.size,
    descendantCompleted: completed.size,
    preview: firstLine(node.errorSummary || node.resultSummary || ''),
    spawnedAt: Number(first.node.createdAt || 0),
    startedAt: Number(node.startedAt || node.createdAt || 0),
  }
}

function groupByConversation(state, entries) {
  const groups = new Map()
  const ordered = [...entries].sort((left, right) => Number(left.node.createdAt || 0) - Number(right.node.createdAt || 0))
  for (const entry of ordered) {
    const identity = agentConversationIdentity(entry.node)
    if (!groups.has(identity)) groups.set(identity, [])
    groups.get(identity).push(entry)
  }
  return [...groups.values()].map((members) => toReference(state, members))
    .sort((left, right) => left.spawnedAt - right.spawnedAt)
}

/**
 * Direct children of every run root belonging to this turn, one per helper conversation.
 * Grandchildren stay inside the child's own conversation so the parent stream never grows a second tree.
 */
export function selectTurnAgentReferences(state, turnId, scope = null) {
  if (scope?.nodeId) return selectNodeTurnAgentReferences(state, scope)
  const turn = String(turnId || '')
  if (!turn) return []
  const entries = []
  for (const run of Object.values(state?.runsById || {})) {
    if (String(run?.turnId || '') !== turn) continue
    const childIds = state.childIdsByParent?.[nodeKey(run.id, run.rootNodeId)] || []
    for (const childId of childIds) {
      const node = state.nodesById?.[childId]
      if (node) entries.push({ run, node })
    }
  }
  return groupByConversation(state, entries)
}

/**
 * An agent's own turn shows the agents it started, as the chat does for its turns: the direct
 * children of that node created from this turn's first event until the next turn began.
 */
function selectNodeTurnAgentReferences(state, { runId = '', nodeId = '', from = 0, until = Infinity } = {}) {
  const run = state?.runsById?.[runId]
  if (!run) return []
  const entries = []
  for (const childId of state.childIdsByParent?.[nodeKey(runId, nodeId)] || []) {
    const node = state.nodesById?.[childId]
    const createdAt = Number(node?.createdAt || 0)
    if (node && createdAt >= Number(from || 0) && createdAt < Number(until ?? Infinity)) entries.push({ run, node })
  }
  return groupByConversation(state, entries)
}

/**
 * Helpers the turn's agents started, each counted once: a follow-up to the same helper is another
 * run of one conversation, not another helper. A cut-off helper still counts, so the header agrees
 * with the agent rows.
 */
export function selectTurnSubagentCount(state, turnId, scope = null) {
  const identities = new Set()
  for (const reference of selectTurnAgentReferences(state, turnId, scope)) {
    for (const member of reference.members) {
      for (const identity of selectStartedDescendantAgents(state, member.runId, member.nodeId)) identities.add(identity)
    }
  }
  return identities.size
}

/** The turn's whole team, including nested helpers. Without a graph, the counts in the
   delegation's own result apply. */
export function selectTurnCutOffCount(state, turnId, scope = null) {
  const references = selectTurnAgentReferences(state, turnId, scope)
  if (!references.length) return null
  const latest = new Map(), visited = new Set(), stack = references.flatMap(row => row.members.map(member => state.nodesById[member.nodeId])).filter(Boolean)
  while (stack.length) {
    const node = stack.pop(), key = nodeKey(node.runId, node.id)
    if (visited.has(key)) continue
    visited.add(key)
    const identity = agentConversationIdentity(node), previous = latest.get(identity)
    if (!previous || Number(node.createdAt || 0) >= Number(previous.createdAt || 0)) latest.set(identity, node)
    for (const childId of state.childIdsByParent?.[key] || []) if (state.nodesById[childId]) stack.push(state.nodesById[childId])
  }
  return [...latest.values()].filter(node => agentDisplayStatus(node, state.attemptsById?.[node.attemptId]) === 'cut_off').length
}

/**
 * Cheap value that changes only when a reference would render differently, so turn blocks can
 * subscribe to agent state without re-rendering on every unrelated event.
 */
export function agentReferenceFingerprint(state, turnId, scope = null) {
  const parts = []
  // The header shows the union across references, which can change while each reference's own count does not.
  const subagents = new Set()
  for (const reference of selectTurnAgentReferences(state, turnId, scope)) {
    for (const member of reference.members) {
      for (const identity of selectStartedDescendantAgents(state, member.runId, member.nodeId)) subagents.add(identity)
    }
    parts.push([
      reference.key,
      reference.nodeId,
      reference.label,
      reference.providerId,
      reference.modelId,
      reference.metadata?.agentDefinition?.reasoningEffort || '',
      reference.status,
      reference.cutOffReason,
      reference.localModelWaitReason,
      reference.attentionStatus || '',
      reference.descendantCount,
      reference.descendantAgents,
      reference.descendantCompleted,
      reference.preview.length,
      reference.startedAt,
    ].join('|'))
  }
  if (parts.length > 0) parts.push(`subagents|${subagents.size}`, `cutoffs|${selectTurnCutOffCount(state, turnId, scope)}`)
  return parts.join('\n')
}

/** A cut-off agent failed on record, so its shown status is an ending too. */
export function isSettledReference(reference = {}) {
  return TERMINAL_STATUSES.has(reference.status) || reference.status === 'cut_off'
}

export function allReferencesTerminal(references = []) {
  return references.length > 0 && references.every(isSettledReference)
}

export function highestAttentionStatus(references = []) {
  let status = null
  let highest = 0
  for (const reference of references) {
    const priority = ATTENTION_PRIORITY[reference.attentionStatus] || 0
    if (priority > highest) {
      highest = priority
      status = reference.attentionStatus
    }
  }
  return status
}

function isDelegationToolItem(item) {
  if (item?.kind !== 'tool') return false
  const toolName = String(item.toolName || '').trim().toLowerCase()
  // The canonical "agent" kind also covers list/interrupt tools, which spawn no children.
  return toolName ? DELEGATION_TOOL_NAMES.has(toolName) : isAgentDelegationToolKind(item.toolKind)
}

// A delegation row's start is stamped a moment after the first helper it spawns (about 1 ms), so a helper created just before a row belongs to that row. Before the first row
// nothing else can claim it; a later row takes it only from a short gap, since helpers its
// predecessor started a little earlier belong to the predecessor.
const SPAWN_BEFORE_FIRST_ROW_MS = 2_000
const SPAWN_BEFORE_LATER_ROW_MS = 20

function anchorIndexFor(anchors, reference) {
  const runIds = Array.isArray(reference?.runIds) && reference.runIds.length > 0 ? reference.runIds : [reference?.runId]
  for (const value of runIds) {
    const runId = String(value || '').trim()
    if (!runId) continue
    const byRun = anchors.find((anchor) => anchor.agentRunIds.includes(runId))
    if (byRun) return byRun.index
  }
  const delegationId = String(reference?.delegationId || '').trim()
  if (delegationId) {
    const byDelegation = anchors.find((anchor) => anchor.delegationId === delegationId)
    if (byDelegation) return byDelegation.index
  }
  const spawnedAt = Number(reference?.spawnedAt || 0)
  let match = -1
  for (const [position, anchor] of anchors.entries()) {
    if (anchor.startedAt > 0 && anchor.startedAt > spawnedAt) {
      const tolerance = position === 0 ? SPAWN_BEFORE_FIRST_ROW_MS : SPAWN_BEFORE_LATER_ROW_MS
      if (anchor.startedAt - spawnedAt <= tolerance) return anchor.index
      break
    }
    match = anchor.index
  }
  return match
}

const SETTLED_TOOL_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const WAITING_TOOL_STATES = new Set([...SETTLED_TOOL_STATES, 'queued', 'active', 'running', 'pending'])

// A finished start or delegation is said by the agents group under it ("Agents · 2"), so with
// standIn its own "Ran agent" row is left out. A message to an agent says something the group does
// not, and a failed or stopped call keeps its row.
function groupStandsInFor(item) {
  const toolName = String(item?.toolName || '').trim().toLowerCase()
  if (toolName === 'followup_agent' || item?.toolKind === 'agent_message') return false
  return SETTLED_TOOL_STATES.has(String(item?.state || '').toLowerCase())
}

// The agents' own rows say they are at work, so with standIn a wait for them says nothing more, and
// neither does a thought before it that is only a title. A failed wait, or one for an agent this turn does not
// list, keeps its row.
function withoutAgentWaits(items, references) {
  const names = new Set(references.map((reference) => reference.label))
  const kept = []
  for (const item of items) {
    if (item?.toolKind !== 'agent_wait' || !(WAITING_TOOL_STATES.has(String(item.state || '').toLowerCase()))
      || (item.agentName && !names.has(item.agentName))) {
      kept.push(item)
      continue
    }
    const thought = kept.at(-1)
    if (isHeadingOnlyThought(thought)) kept.pop()
  }
  return kept
}

/** The group of agents no step accounts for. */
export const TRAILING_AGENTS_ID = 'agents:trailing'

/**
 * Places each child reference where its delegation happened rather than at the end of the turn, so
 * the stream reads in the order the work actually occurred. Children with no matching delegation
 * row fall to the end instead of being attached to an unrelated tool.
 */
export function insertAgentReferenceGroups(items = [], references = [], { standIn = false } = {}) {
  if (references.length === 0) return items
  // The renderer regroups settled tools around these reference rows. Anchor before that
  // regrouping so settling several delegations cannot move their children past later work.
  const steps = items.flatMap((item) => item?.kind === 'cluster'
    ? (Array.isArray(item.items) ? item.items : [])
    : [item])
  const source = standIn ? withoutAgentWaits(steps, references) : steps
  const anchors = []
  source.forEach((item, index) => {
    if (!isDelegationToolItem(item)) return
    anchors.push({
      index,
      startedAt: Number(item?.expandedEvidence?.startedAt || 0),
      delegationId: String(item?.delegationId || '').trim(),
      agentRunIds: Array.isArray(item?.agentRunIds) ? item.agentRunIds.map((id) => String(id || '').trim()).filter(Boolean) : [],
    })
  })

  const byAnchor = new Map()
  const trailing = []
  for (const reference of references) {
    const index = anchors.length === 0 ? -1 : anchorIndexFor(anchors, reference)
    if (index < 0) {
      trailing.push(reference)
      continue
    }
    if (!byAnchor.has(index)) byAnchor.set(index, [])
    byAnchor.get(index).push(reference)
  }

  const next = []
  source.forEach((item, index) => {
    const grouped = byAnchor.get(index)
    if (!(grouped && standIn && groupStandsInFor(item))) next.push(item)
    if (grouped) {
      next.push({
        id: `agents:${item.id}`,
        kind: 'agents',
        references: grouped,
      })
    }
  })
  if (trailing.length > 0) {
    next.push({ id: TRAILING_AGENTS_ID, kind: 'agents', references: trailing })
  }
  return next
}
