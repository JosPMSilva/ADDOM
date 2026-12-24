import { isManagedDescendant } from './agent-managed-runtime-values.mjs'

const MAX_LISTED_CANDIDATES = 12
const ENDED_STATUSES = new Set(['completed', 'failed', 'cancelled', 'interrupted'])

function shortIdMapForGraph(graph, conversationRepository = null) {
  const map = new Map()
  const fromRepo = graph?.run?.id && typeof conversationRepository?.getShortIdsForRun === 'function'
    ? conversationRepository.getShortIdsForRun(graph.run.id)
    : null
  if (fromRepo instanceof Map) {
    for (const [nodeId, shortId] of fromRepo.entries()) {
      if (nodeId && shortId) map.set(nodeId, shortId)
    }
  }
  for (const node of Array.isArray(graph?.nodes) ? graph.nodes : []) {
    const explicit = String(node?.shortId || '').trim()
    if (node?.id && explicit && !map.has(node.id)) map.set(node.id, explicit)
  }
  return map
}

function describeCandidate(node, shortIds) {
  const id = shortIds?.get(node.id) || node.id
  return `${id} (${node.roleLabel || 'agent'}, ${node.status})`
}

// Collaboration tools take stable agent IDs. An ID, stored short alias, or an
// exact display name resolves only among the agents the caller may address,
// and a name only when exactly one of them carries it; otherwise the refusal
// lists the IDs the caller can use. `outsideReason` names an ID that exists
// outside that set.
function resolveReference({ graph, ownerNode, reference, candidates, outsideReason, conversationRepository = null }) {
  const shortIds = shortIdMapForGraph(graph, conversationRepository)
  const ref = String(reference ?? '').trim()
  const refLower = ref.toLowerCase()
  const byId = candidates.find((node) => node.id === ref || (shortIds.get(node.id) || '').toLowerCase() === refLower)
  if (byId) return byId
  const outside = graph.nodes.some((node) => node.id === ref || (shortIds.get(node.id) || '').toLowerCase() === refLower)
  const named = outside
    ? []
    : candidates.filter((node) => node.roleLabel === reference)
  if (named.length === 1) return named[0]
  const listed = (named.length > 1 ? named : candidates).slice(0, MAX_LISTED_CANDIDATES)
  const reason = outside
    ? outsideReason(ref)
    : named.length > 1 ? `More than one agent is named "${ref}"` : `Agent node ${ref} was not found`
  const ownerDisplayId = shortIds.get(ownerNode.id) || ownerNode.id
  const parentDisplayId = ownerNode.parentNodeId
    ? (shortIds.get(ownerNode.parentNodeId) || ownerNode.parentNodeId)
    : ''
  const parent = parentDisplayId ? ` Your parent is ${parentDisplayId}.` : ''
  const options = listed.length > 0 ? ` Agents you can address: ${listed.map((node) => describeCandidate(node, shortIds)).join('; ')}.` : ''
  throw new TypeError(`${reason}. Use its agent_id. You are ${ownerDisplayId}.${parent}${options}`)
}

export function createManagedOwnership({ repository, conversationRepository = null } = {}) {
  function requireOwner(owner) {
    const graph = repository.getRunGraph(owner?.runId)
    if (!graph) throw new TypeError(`Agent run ${owner?.runId} was not found`)
    const node = graph.nodes.find((candidate) => candidate.id === owner.nodeId)
    const attempt = graph.attempts.find((candidate) => candidate.id === owner.attemptId)
    if (!node || !attempt || attempt.nodeId !== node.id) {
      throw new TypeError('Agent collaboration owner is not an active node attempt')
    }
    return { graph, node, attempt }
  }

  // Collaboration that changes other agents needs an owner that is still running: a cancelled or
  // finished attempt, or a stale one from before a retry, keeps matching ids but has no authority.
  function requireLiveOwner(owner) {
    const found = requireOwner(owner)
    const ended = (status) => ENDED_STATUSES.has(status)
    if (owner?.abortSignal?.aborted || ended(found.graph.run?.status)
      || ended(found.node.status) || ended(found.attempt.status)) {
      throw new TypeError('owner_ended: the asking agent is no longer running, so it cannot act on other agents')
    }
    return found
  }

  function requireOwnedTarget(owner, targetNodeId) {
    const { graph, node: ownerNode } = requireLiveOwner(owner)
    const owned = graph.nodes.filter((candidate) => isManagedDescendant(candidate, ownerNode.id))
    const target = resolveReference({ graph, ownerNode, reference: targetNodeId, candidates: owned, conversationRepository,
      outsideReason: (id) => `Agent node ${id} is not owned by ${shortIdMapForGraph(graph, conversationRepository).get(ownerNode.id) || ownerNode.id}` })
    if (!isManagedDescendant(target, ownerNode.id)) {
      throw new TypeError(`Agent node ${targetNodeId} is not owned by ${ownerNode.id}`)
    }
    return { graph, ownerNode, target }
  }

  // Messages go to the caller's parent or its own descendants, never to a
  // sibling or another branch, whether named by ID or by display name.
  function resolveMessageTarget(owner, targetNodeId) {
    const { graph, node: ownerNode } = requireLiveOwner(owner)
    const candidates = graph.nodes.filter((candidate) => (
      candidate.id === ownerNode.parentNodeId || isManagedDescendant(candidate, ownerNode.id)
    ))
    const normalizedRef = String(targetNodeId || '').trim()
    const effectiveRef = ownerNode.parentNodeId && normalizedRef.toLowerCase() === 'parent'
      && !graph.nodes.some((candidate) => candidate.id === normalizedRef)
      ? ownerNode.parentNodeId
      : targetNodeId
    const target = resolveReference({ graph, ownerNode, reference: effectiveRef, candidates, conversationRepository,
      outsideReason: (id) => `Agent ${id} is not your parent or one of your own agents, so you cannot message it` })
    return { graph, target }
  }

  return Object.freeze({ requireLiveOwner, requireOwnedTarget, requireOwner, resolveMessageTarget })
}
