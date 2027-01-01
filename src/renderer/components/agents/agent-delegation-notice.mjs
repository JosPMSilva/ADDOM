// What a running delegation was granted, from its grant and the helpers it admitted,
// so the main chat can say it in one line. Counts come from the effective
// grant only; nothing here is read from the request's wording.
export function delegationNoticeFacts({ policy = null, consumedExtraAgents = 0 } = {}) {
  if (!policy || !Array.isArray(policy.branches)) return null
  const effortLowered = policy.branches
    .filter((branch) => branch?.requestedEffort && branch.requestedEffort !== 'provider_default' && branch.effortCeiling && branch.effortCeiling !== branch.requestedEffort)
    .reduce((sum, branch) => sum + (Number(branch.copies) || 1), 0)
  const extraLimit = Math.max(0, Number(policy.extraAgentLimit) || 0)
  const extraUsed = Math.max(0, Number(consumedExtraAgents) || 0)
  const limitReached = extraLimit > 0 && extraUsed >= extraLimit
  // Only a setting that held the agents back leaves the user something to change.
  return { extraLimit, extraUsed, effortLowered, limitReached, limited: limitReached || effortLowered > 0 }
}

/** What a run's Agents group says it was given: the authority owner's current grant. */
export function selectDelegationNotice(runsById, runId) {
  const run = runsById?.[runId]
  if (!run) return null
  const owner = runsById[run.authorityOwnerRunId] || run
  return { policy: owner.delegationPolicy || run.delegationPolicy || null, consumedExtraAgents: owner.consumedExtraAgents || 0 }
}
