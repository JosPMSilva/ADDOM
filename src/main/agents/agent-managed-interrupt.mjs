export function createManagedInterrupt({
  approvalRouter,
  controlService,
  requireOwnedTarget,
} = {}) {
  return function interruptAgent({ owner, targetNodeId: reference, reason }) {
    const targetNodeId = requireOwnedTarget(owner, reference).target.id
    const result = controlService.stopSubtree({
      runId: owner.runId,
      nodeId: targetNodeId,
      reason,
    })
    approvalRouter.revokeDescendantGrants({
      runId: owner.runId,
      ancestorNodeId: targetNodeId,
      reason: 'ancestor_cancelled',
    })
    return {
      interrupted: result.cancelledAttemptIds.length > 0,
      ...result,
    }
  }
}

export function createManagedRootInterrupt({
  approvalRouter,
  controlService,
  repository,
} = {}) {
  return function interruptAgentFromRoot({ runId, targetNodeId, reason = 'interrupted_by_orchestrator' }) {
    const graph = repository.getRunGraph(runId)
    if (!graph) throw new TypeError(`Agent run ${runId} was not found`)
    const target = graph.nodes.find((node) => node.id === targetNodeId && node.id !== graph.run.rootNodeId)
    if (!target) throw new TypeError(`Agent node ${targetNodeId} was not found in run ${runId}`)
    const result = controlService.stopSubtree({ runId, nodeId: target.id, reason })
    approvalRouter.revokeDescendantGrants({ runId, ancestorNodeId: target.id, reason: 'ancestor_cancelled' })
    return { interrupted: result.cancelledAttemptIds.length > 0, targetNodeId: target.id, ...result }
  }
}
