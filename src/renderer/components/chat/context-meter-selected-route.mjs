export function applySelectedContextMeterRoute(usage = {}, manifest = null, options = {}) {
  const providerId = String(options.selectedProviderId || '')
  const modelId = String(options.selectedModelId || '')
  const authMethod = String(options.selectedAuthMethod || '')
  if (!providerId || !modelId) return usage
  // A route without a sign-in field (local providers list none) is a key route, as usage records it.
  const keyRoute = (value) => String(value || '') || 'api_key'
  if (usage.providerId === providerId && usage.modelId === modelId && keyRoute(usage.authMethod) === keyRoute(authMethod)) return usage
  const limit = Number(manifest?.contextWindowTokens || manifest?.contextWindow || 0)
  return {
    ...usage,
    providerId,
    modelId,
    authMethod,
    modelLimit: 0,
    providerOccupancyTokens: null,
    providerVerifiedThreadOccupancyTokens: null,
    providerUsageAvailable: false,
    occupancySource: 'estimated_history',
    occupancyConfidence: 'rough_estimate',
    threadOccupancyConfidence: 'rough_estimate',
    threadOccupancySource: 'estimated_history',
    threadOccupancyProvenance: 'rough_estimate',
    threadOccupancyMethod: 'history_estimate',
    providerUsageSemantics: 'estimate_only',
    source: 'estimated',
    limitProvenance: 'estimated',
    limitPrecision: 'estimated',
    limitLastVerified: '',
    ...(limit > 0 ? {} : { contextRemainingTokens: 0, remainingTokens: 0 }),
  }
}
