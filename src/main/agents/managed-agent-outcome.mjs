function clean(value) {
  return String(value ?? '').trim()
}

export function resolveManagedStagedChanges(providerResult = null) {
  const legacy = providerResult?.legacyResult
  if (Array.isArray(legacy?.stagedChanges) && legacy.stagedChanges.length > 0) return legacy.stagedChanges
  if (Array.isArray(providerResult?.stagedChanges) && providerResult.stagedChanges.length > 0) return providerResult.stagedChanges
  return []
}

// Canonical projection from a managed provider result + node metadata into a root/delegation agent outcome.
export function projectManagedAgentOutcome({
  providerResult = null,
  node = null,
  runId = '',
  nodeId = '',
  helperId = '',
  shortId = '',
  subagentActivity = null,
  subagentResults = null,
  fallback = null,
} = {}) {
  const legacy = providerResult?.legacyResult
  const stagedChanges = resolveManagedStagedChanges(providerResult)
  const outcome = legacy
    ? { ...legacy, stagedChanges }
    : (typeof fallback === 'function'
      ? fallback({ stagedChanges })
      : {
          status: node?.status === 'cancelled' ? 'aborted' : (node?.status || 'failed'),
          error: clean(node?.errorSummary),
          output: clean(node?.resultSummary),
          stagedChanges,
        })
  outcome.managedRunId = clean(runId)
  outcome.nodeId = clean(nodeId || node?.id)
  outcome.helperId = clean(helperId)
  if (clean(shortId)) outcome.shortId = clean(shortId)
  if (subagentActivity) outcome.subagentActivity = subagentActivity
  if (subagentResults) outcome.subagentResults = subagentResults
  return outcome
}
