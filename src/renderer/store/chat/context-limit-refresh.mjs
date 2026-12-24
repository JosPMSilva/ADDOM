export function refreshContextLimitFromError(current, payload = {}) {
  const limit = Number(payload.contextLimitError?.limitTokens)
  if (!Number.isSafeInteger(limit) || limit <= 0) return current
  const occupancy = Number(current?.threadOccupancyTokens ?? current?.contextOccupancyTokens ?? 0)
  return {
    ...current,
    ...(payload.providerId ? { providerId: payload.providerId } : {}),
    ...(payload.model || payload.modelId ? { modelId: payload.model || payload.modelId } : {}),
    modelLimit: limit,
    source: 'provider_reported',
    limitProvenance: 'provider_reported',
    limitPrecision: 'exact',
    contextRemainingTokens: Math.max(0, limit - occupancy),
    remainingTokens: Math.max(0, limit - occupancy),
  }
}
