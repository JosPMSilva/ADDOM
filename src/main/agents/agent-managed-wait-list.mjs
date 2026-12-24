import { isManagedDescendant } from './agent-managed-runtime-values.mjs'

export function createManagedWaitAndList({
  repository,
  conversationRepository,
  scheduler,
  eventStore,
  statusDraft,
  draft,
  suspendedContinuations,
  pumpUntil,
  requireOwner,
  requireOwnedTarget,
  terminalStatuses,
} = {}) {
  async function waitAgent({ owner, targetNodeId }) {
    const { target } = requireOwnedTarget(owner, targetNodeId)
    let graph = repository.getRunGraph(owner.runId)
    let currentTarget = graph.nodes.find((node) => node.id === target.id)
    if (!terminalStatuses.has(currentTarget.status)) {
      const ownerAttempt = graph.attempts.find((attempt) => attempt.id === owner.attemptId)
      const ownerNode = graph.nodes.find((node) => node.id === owner.nodeId)
      const waitingNode = { ...ownerNode, status: 'waiting' }
      const waitingAttempt = { ...ownerAttempt, status: 'waiting' }
      eventStore.appendMany([
        statusDraft('node', ownerNode.status, 'waiting', waitingNode, waitingAttempt, `wait:${target.id}`),
        statusDraft('attempt', ownerAttempt.status, 'waiting', waitingAttempt, waitingAttempt, `wait:${target.id}`),
        draft('agent_waiting', {
          runId: owner.runId,
          nodeId: owner.nodeId,
          parentNodeId: ownerNode.parentNodeId,
          attemptId: owner.attemptId,
          payload: { reason: `waiting_for:${target.id}` },
          suffix: `${owner.attemptId}:${target.id}`,
        }),
      ])
      if (!scheduler.suspendAttempt(owner.attemptId)) {
        throw new TypeError(`Attempt ${owner.attemptId} could not release its scheduler lease`)
      }
      const grant = new Promise((resolve) => {
        suspendedContinuations.set(owner.attemptId, { resolve })
      })
      await pumpUntil(() => {
        const latest = repository.getRunGraph(owner.runId)
          .nodes.find((node) => node.id === target.id)
        return terminalStatuses.has(latest.status)
      })
      scheduler.resumeWaiting(owner.attemptId)
      await pumpUntil(() => !suspendedContinuations.has(owner.attemptId))
      await grant
      graph = repository.getRunGraph(owner.runId)
      currentTarget = graph.nodes.find((node) => node.id === target.id)
    }
    return {
      nodeId: currentTarget.id,
      targetNodeId: currentTarget.id,
      status: currentTarget.status,
      resultSummary: currentTarget.resultSummary,
      errorSummary: currentTarget.errorSummary,
    }
  }

  function listAgents({ owner, scope = 'children' }) {
    const { graph, node } = requireOwner(owner)
    const shortIds = conversationRepository.getShortIdsForRun(owner.runId)
    return graph.nodes
      .filter((candidate) => (scope === 'descendants'
        ? isManagedDescendant(candidate, node.id)
        : candidate.parentNodeId === node.id))
      .map((candidate) => ({
        agentId: shortIds.get(candidate.id) || candidate.id,
        nodeId: candidate.id,
        parentNodeId: candidate.parentNodeId,
        role: candidate.roleLabel,
        taskSummary: candidate.taskSummary,
        status: candidate.status,
        depth: candidate.depth,
        providerId: candidate.providerId,
        modelId: candidate.modelId,
      }))
  }

  return { waitAgent, listAgents }
}
