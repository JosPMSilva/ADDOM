// Read authority at the operation/model boundary. Execution ancestry grows on
// follow-ups; only the bound participant decides subagent nesting.
export function readManagedDelegationAuthority({ runAuthority, runId, nodeId }) {
  const snapshot = runAuthority.getForRun({ runId })
  const participant = runAuthority.getParticipantForNode({ runId, nodeId })
  if (!snapshot.delegationPolicy || !Number.isSafeInteger(participant?.logicalDepth)
    || participant.logicalDepth < 1 || !participant.branchTaskId) {
    throw new TypeError('Agent delegation authority is unavailable')
  }
  return { delegationPolicy: snapshot.delegationPolicy, consumedExtraAgents: snapshot.consumedExtraAgents,
    logicalDepth: participant.logicalDepth, branchTaskId: participant.branchTaskId }
}
