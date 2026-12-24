// These are reported usage facts, never inferred from the current connection settings.
const text = value => typeof value === 'string' ? value.trim().slice(0, 200) : ''
const count = value => Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0

export function usageConnection(usage = {}) {
  if (usage.costBasis === 'local_no_charge' || usage.localNoCharge) return 'local'
  if (usage.authMethod === 'chatgpt_plan' || usage.costBasis === 'included_in_plan' || usage.includedInPlan) return 'plan'
  return usage.authMethod === 'api_key' ? 'api_key' : 'unknown'
}

function usageRow(usage, identity = {}) {
  const authMethod = text(usage.authMethod || usage.rawProviderUsage?.authMethod)
  const costBasis = text(usage.costBasis || usage.rawProviderUsage?.costBasis)
  const connection = usageConnection({ ...usage, authMethod, costBasis })
  const available = usage.costAvailable === true || (typeof usage.connection === 'string' && usage.costUsd != null)
  return {
    agentId: text(identity.agentId ?? usage.agentId),
    agentLabel: text(identity.agentLabel ?? usage.agentLabel),
    providerId: text(identity.providerId ?? usage.providerId),
    modelId: text(identity.modelId ?? usage.modelId),
    authMethod, connection, costBasis,
    inputTokens: count(usage.inputTokens), outputTokens: count(usage.outputTokens),
    totalTokens: count(usage.totalTokens ?? (count(usage.inputTokens) + count(usage.outputTokens))),
    cachedReadTokens: count(usage.cachedReadTokens ?? usage.cachedInputTokens),
    cachedWriteTokens: count(usage.cachedWriteTokens),
    costUsd: connection === 'plan' ? null : connection === 'local' ? 0
      : available && Number.isFinite(Number(usage.costUsd)) ? Math.max(0, Number(usage.costUsd)) : null,
    partialCost: usage.partialCost === true || costBasis === 'partial_reported_tokens',
  }
}

export function usageBreakdown(usage = {}, identity = {}) {
  const validRows = Array.isArray(usage.breakdown) && usage.breakdown.length <= 4096
    && usage.breakdown.every(row => row && typeof row === 'object' && !Array.isArray(row))
  const rows = validRows ? usage.breakdown.map(row => usageRow(row, {
    ...identity, agentId: row.agentId || identity.agentId, agentLabel: row.agentLabel || identity.agentLabel,
    providerId: row.providerId || identity.providerId, modelId: row.modelId || identity.modelId,
  })) : []
  // An incomplete/invalid split must not replace a measured aggregate or silently lose tokens.
  if (rows.length && ['inputTokens', 'outputTokens', 'totalTokens'].every(key =>
    rows.reduce((sum, row) => sum + row[key], 0) === count(usage[key] ?? (key === 'totalTokens' ? count(usage.inputTokens) + count(usage.outputTokens) : 0)),
  )) return rows
  return [usageRow(usage, identity)]
}

export function groupUsageBreakdown(rows = []) {
  const grouped = new Map()
  for (const row of rows) {
    const key = JSON.stringify([row.agentId, row.providerId, row.modelId, row.connection])
    const previous = grouped.get(key)
    if (!previous) { grouped.set(key, { ...row }); continue }
    for (const name of ['inputTokens', 'outputTokens', 'totalTokens', 'cachedReadTokens', 'cachedWriteTokens']) previous[name] += row[name]
    previous.partialCost ||= row.partialCost || (previous.costUsd === null) !== (row.costUsd === null)
    previous.costUsd = previous.costUsd === null && row.costUsd === null ? null : (previous.costUsd || 0) + (row.costUsd || 0)
  }
  return [...grouped.values()]
}
