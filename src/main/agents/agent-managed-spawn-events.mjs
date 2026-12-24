// The three ownership events a managed child is queued with: its parent asked
// for it, the request was queued, and the child exists.
export function managedSpawnOwnershipEvents({ draft, graph, parent, owner, node, spawnRequestId, parentAttemptId, toolCallId = '' }) {
  const nodeId = node.id
  return [
    draft('agent_spawn_requested', {
      runId: graph.run.id,
      nodeId: parent.id,
      parentNodeId: parent.parentNodeId,
      attemptId: graph.attempts.some((attempt) => attempt.id === owner.attemptId)
        ? owner.attemptId
        : null,
      payload: {
        spawnRequestId,
        parentAttemptId,
        childNodeId: nodeId,
        ...(toolCallId ? { toolCallId } : {}),
        taskSummary: node.taskSummary,
      },
      suffix: `${spawnRequestId}:requested`,
    }),
    draft('agent_spawn_queued', {
      runId: graph.run.id,
      nodeId: parent.id,
      parentNodeId: parent.parentNodeId,
      attemptId: null,
      payload: { spawnRequestId },
      suffix: `${spawnRequestId}:queued`,
    }),
    draft('agent_spawned', {
      runId: graph.run.id,
      nodeId,
      parentNodeId: parent.id,
      attemptId: null,
      payload: {
        spawnRequestId,
        childNodeId: nodeId,
        parentAttemptId,
        ...(toolCallId ? { toolCallId } : {}),
        node,
      },
      suffix: `${spawnRequestId}:spawned`,
    }),
  ]
}
