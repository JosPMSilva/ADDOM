import { isLocalNoChargeRoute } from './local-provider-cost.mjs'
import { groupUsageBreakdown, usageBreakdown } from './usage-breakdown.mjs'

function optionalCount(value) {
  return value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Math.round(Number(value))
    : null
}

function buildSpendStepEntry(payload = {}) {
  if (!payload.turnId) return null
  const usage = payload.usage || {}
  const inputTokens = optionalCount(payload.providerInputTokens ?? usage.inputTokens)
  const outputTokens = optionalCount(payload.providerOutputTokens ?? usage.outputTokens)
  if (payload.providerUsageAvailable === false || inputTokens === null || outputTokens === null) return null
  const usageId = String(payload.usageId || '').trim()
  const authMethod = String(payload.authMethod || usage.authMethod || '')
  const costBasis = String(payload.costBasis || usage.costBasis || '')
  const requestKey = usageId
    ? [payload.turnId, payload.providerId || '', payload.modelId || '', payload.usageKind || 'request', usageId]
    : [payload.turnId, payload.round || 1, payload.providerId || '', payload.modelId || '']
  requestKey.push(authMethod)
  const includedInPlan = authMethod === 'chatgpt_plan' || costBasis === 'included_in_plan'
  const localNoCharge =
    costBasis === 'local_no_charge' ||
    (isLocalNoChargeRoute(payload.providerId, payload.modelId) &&
      !payload.spendOnly &&
      (payload.costUsd == null || Number(payload.costUsd) === 0))
  const reportedCost = payload.costUsd ?? usage.costUsd
  const costUsd = localNoCharge ? 0 :
    !includedInPlan &&
    reportedCost != null &&
    Number.isFinite(Number(reportedCost)) &&
    (payload.costAvailable ?? usage.costAvailable) === true
      ? Math.max(0, Number(reportedCost))
      : null
  const cachedRead = payload.providerCachedReadTokens ?? usage.inputTokenDetails?.cacheReadTokens
    ?? usage.cachedInputTokens ?? usage.inputTokenDetails?.cachedTokens ?? usage.cachedReadTokens
  const cachedWrite = payload.providerCachedWriteTokens ?? usage.inputTokenDetails?.cacheWriteTokens ?? usage.cachedWriteTokens
  const stepBreakdown = usageBreakdown({ ...usage, inputTokens, outputTokens, authMethod, costBasis,
    costUsd, costAvailable: costUsd !== null, localNoCharge, includedInPlan,
    cachedReadTokens: cachedRead, cachedWriteTokens: cachedWrite }, {
    ...(payload.providerId === 'delegation'
      ? { agentId: `delegation:${payload.modelId || ''}`, providerId: '', modelId: '' }
      : { agentId: payload.agentId || 'assistant', agentLabel: payload.agentLabel,
        providerId: payload.providerId, modelId: payload.modelId }),
  })
  return {
    key: JSON.stringify(requestKey),
    step: {
      inputTokens,
      outputTokens,
      totalTokens: optionalCount(usage.totalTokens) ?? inputTokens + outputTokens,
      cachedReadTokens: optionalCount(cachedRead) ?? stepBreakdown.reduce((sum, row) => sum + row.cachedReadTokens, 0),
      cachedWriteTokens: optionalCount(cachedWrite) ?? stepBreakdown.reduce((sum, row) => sum + row.cachedWriteTokens, 0),
      costUsd,
      includedInPlan,
      localNoCharge,
      partialCost: costBasis === 'partial_reported_tokens',
      // A compaction's summary calls and delegated runs are spend, not the
      // turn's own request.
      compactionSummary: payload.usageKind === 'compaction_summary',
      spendOnly: payload.spendOnly === true,
      breakdown: stepBreakdown,
    },
  }
}

function summarizeSpendSteps(steps) {
  const values = Object.values(steps)
  const breakdown = groupUsageBreakdown(values.flatMap(step => step.breakdown || []))
  const byConnection = Object.fromEntries(['api_key', 'plan', 'local', 'unknown'].map(connection => {
    const rows = breakdown.filter(row => row.connection === connection)
    return [connection, {
      totalTokens: rows.reduce((sum, row) => sum + row.totalTokens, 0),
      costUsd: rows.some(row => row.costUsd !== null) ? rows.reduce((sum, row) => sum + (row.costUsd || 0), 0) : null,
      partialCost: rows.some(row => row.partialCost || (connection !== 'plan' && row.costUsd === null)),
    }]
  }))
  return {
    steps,
    breakdown, byConnection,
    requestSteps: values.filter(step => !step.compactionSummary && !step.spendOnly).length,
    inputTokens: values.reduce((sum, step) => sum + step.inputTokens, 0),
    outputTokens: values.reduce((sum, step) => sum + step.outputTokens, 0),
    totalTokens: values.reduce((sum, step) => sum + step.totalTokens, 0),
    cachedReadTokens: values.reduce((sum, step) => sum + step.cachedReadTokens, 0),
    cachedWriteTokens: values.reduce((sum, step) => sum + step.cachedWriteTokens, 0),
    costUsd: values.some((step) => step.costUsd !== null)
      ? values.reduce((sum, step) => sum + (step.costUsd || 0), 0)
      : null,
    includedInPlan: values.some((step) => step.includedInPlan) || breakdown.some(row => row.connection === 'plan'),
    localNoCharge: values.every((step) => step.localNoCharge),
    partialCost: values.some((step) => !step.includedInPlan && (step.costUsd === null || step.partialCost)),
  }
}

export function updateThreadSpend(current = null, payload = {}) {
  const entry = buildSpendStepEntry(payload)
  if (!entry) return current
  const steps = {
    ...current?.steps,
    [entry.key]: entry.step,
  }
  return summarizeSpendSteps(steps)
}

export function collectTurnSpend(activities = []) {
  const steps = {}
  let hasSteps = false
  for (const activity of activities) {
    if (activity?.eventKind !== 'chat_usage') continue
    const entry = buildSpendStepEntry(activity.spendPayload || {})
    if (!entry) continue
    steps[entry.key] = entry.step
    hasSteps = true
  }
  return hasSteps ? summarizeSpendSteps(steps) : null
}
