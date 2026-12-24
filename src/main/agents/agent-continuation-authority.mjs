/** Read the last execution's authority; a conversation never gets a fresh grant. */
export function conversationAuthorityContinuation({ projection, getRunGraph, runAuthority }) {
  const prior = [...(projection?.turns || [])].reverse().find(turn => turn.executionRunId)
  const graph = prior ? getRunGraph?.(prior.executionRunId) : null
  const run = graph?.run
  const node = graph?.nodes?.find(candidate => candidate.id === prior.executionNodeId)
  const responseLanguage = run?.delegationPolicy?.responseLanguage || ''
  // A conversation from a run with no delegation grant has none to inherit. It gets Off, not the panel's current grant.
  if (!run?.participantLedger && !run?.authorityOwnerRunId) return { responseLanguage, branchTaskId: node?.taskId || '' }
  if (!runAuthority) throw new TypeError('a continuation under a grant requires the run authority')
  const snapshot = runAuthority.getForRun({ runId: run.id })
  const participant = runAuthority.getParticipantForRun({ runId: run.id, participantId: projection.conversation.id })
  const branch = snapshot.delegationPolicy.branches.find(candidate => candidate.taskId === participant.branchTaskId)
  if (!branch) throw new TypeError('continuation branch is no longer owned')
  return { authorityOwnerRunId: snapshot.ownerRunId, authoritySourceConversationId: participant.participantId,
    delegationPolicy: snapshot.delegationPolicy, participantId: participant.participantId,
    branchTaskId: participant.branchTaskId, logicalDepth: participant.logicalDepth,
    requestedEffort: branch.requestedEffort, responseLanguage: snapshot.delegationPolicy.responseLanguage || responseLanguage }
}
