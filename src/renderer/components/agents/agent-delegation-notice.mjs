// What a running delegation was granted, from its grant and the helpers it admitted,
// so the main chat can say it in one line. Counts come from the effective
// grant only; nothing here is read from the request's wording.
export function delegationNoticeFacts({ policy = null, consumedExtraAgents = 0 } = {}) {
  if (!policy || !Array.isArray(policy.branches)) return null
  const requested = Math.max(1, Number(policy.requestedCount) || policy.branches.reduce((sum, branch) => sum + (Number(branch?.copies) || 1), 0))
  const effortLowered = policy.branches
    .filter((branch) => branch?.requestedEffort && branch.requestedEffort !== 'provider_default' && branch.effortCeiling && branch.effortCeiling !== branch.requestedEffort)
    .reduce((sum, branch) => sum + (Number(branch.copies) || 1), 0)
  return {
    requested,
    step: String(policy.effectiveStep || 'off'),
    extraLimit: Math.max(0, Number(policy.extraAgentLimit) || 0),
    extraUsed: Math.max(0, Number(consumedExtraAgents) || 0),
    effortLowered,
  }
}

/** What a run's Agents group says it was given: the authority owner's current grant. */
export function selectDelegationNotice(runsById, runId) {
  const run = runsById?.[runId]
  if (!run) return null
  const owner = runsById[run.authorityOwnerRunId] || run
  return { policy: owner.delegationPolicy || run.delegationPolicy || null, consumedExtraAgents: owner.consumedExtraAgents || 0 }
}
