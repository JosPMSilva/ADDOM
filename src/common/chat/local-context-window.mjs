import { localAgentProvider } from '../api-clients/local-agent-provider.mjs'

export const UNVERIFIED_LOCAL_CONTEXT = 'local_context_unverified'

export function localWindowIsEstimate(providerId, context = {}) {
  return localAgentProvider(providerId) && context.precision !== 'exact'
    && !['ollama_live', 'lmstudio_live', 'provider_reported', 'provider'].includes(context.source)
}

export function localWindowEstimateContradicted(usage = {}) {
  return localWindowIsEstimate(usage.providerId, { precision: usage.limitPrecision, source: usage.source })
    && Number(usage.modelLimit) > 0 && Number(usage.providerInputTokens) > Number(usage.modelLimit)
}

export function unverifiedLocalContext(context) {
  return { ...context, limitTokens: 0, source: UNVERIFIED_LOCAL_CONTEXT,
    provenance: UNVERIFIED_LOCAL_CONTEXT, precision: 'estimated', lastVerified: '' }
}
