import { summarizeSubagentActivity } from './agent-subagent-activity.mjs'
import { answeredAtCallLimit, collectSubagentResults } from './agent-subagent-results.mjs'

export function createManagedNodeSettlementNotifier({
  repository,
  conversationRepository,
  resultsByNode,
  activeExecutions,
  runNodeSettledListeners,
  terminalStatuses,
} = {}) {
  function notifyNodeSettled(runId, nodeId) {
    const settledListener = runNodeSettledListeners.get(runId)
    if (!settledListener) return
    const settledGraph = repository.getRunGraph(runId)
    const settledNode = settledGraph?.nodes?.find((candidate) => candidate.id === nodeId)
    if (!settledNode || settledNode.parentNodeId !== settledGraph.run.rootNodeId || !terminalStatuses.has(settledNode.status)) return
    const conversationId = conversationRepository.getConversationBindingForNode(settledNode.id)?.conversationId || ''
    const providerResult = resultsByNode.get(settledNode.id) || null
    const conversationIds = Object.fromEntries(settledGraph.nodes.map((node) => [node.id,
      conversationRepository.getConversationBindingForNode(node.id)?.conversationId]))
    const subagentActivity = summarizeSubagentActivity(settledGraph, repository.listEvents(runId), conversationIds).get(settledNode.id) || null
    const subagentResults = providerResult?.partial === true || answeredAtCallLimit(providerResult?.legacyResult)
      ? collectSubagentResults(settledGraph, settledNode.id, resultsByNode) : null
    try {
      settledListener({
        runId, nodeId: settledNode.id, conversationId, node: settledNode, providerResult,
        ...(subagentActivity ? { subagentActivity } : {}),
        ...(subagentResults ? { subagentResults } : {}),
      })
    } catch (err) {
      console.warn('[agent-runtime] onNodeSettled listener failed', err?.message || err)
    }
  }

  function notifyCancelledQueuedAttempts(cancelledAttemptIds = [], { runId = '' } = {}) {
    if (!runId || !Array.isArray(cancelledAttemptIds) || cancelledAttemptIds.length === 0) return
    const graph = repository.getRunGraph(runId)
    if (!graph) return
    const activeNodeIds = new Set(graph.attempts.filter((a) => activeExecutions.has(a.id)).map((a) => a.nodeId))
    const cancelledSet = new Set(cancelledAttemptIds)
    const queuedCancelledNodes = new Set(graph.attempts
      .filter((a) => cancelledSet.has(a.id) && !activeExecutions.has(a.id) && !activeNodeIds.has(a.nodeId))
      .map((a) => a.nodeId))
    for (const nodeId of queuedCancelledNodes) notifyNodeSettled(runId, nodeId)
  }

  return { notifyNodeSettled, notifyCancelledQueuedAttempts }
}
