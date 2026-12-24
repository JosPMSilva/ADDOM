import { normalizeUsage } from '../api-clients/ai-provider-stream-utils.mjs'
import { priceReportedTokenUsage } from './chat-cost-estimator.mjs'

/** A compact HTTP request adds spend; its token usage is not the new context-window size. */
export function buildStandaloneCompactionUsagePayload({
  threadId = '', turnId = '', providerId = 'openai', model = '', usage = null, usageId = '', round = 1, authMethod = 'api_key',
  usageKind = 'compaction', serviceTier = '',
} = {}) {
  const normalizedUsage = normalizeUsage(usage)
  const requestId = String(usageId || '').trim()
  if (!normalizedUsage || !requestId || !threadId || !turnId) return null
  return {
    threadId: String(threadId),
    turnId: String(turnId),
    providerId: String(providerId || 'openai').trim().toLowerCase(),
    modelId: String(model),
    authMethod,
    usageId: requestId,
    usageKind,
    spendOnly: true,
    usagePlane: 'provider_request_spend',
    round: Math.max(1, Math.round(Number(round) || 1)),
    usage: normalizedUsage,
    providerUsageAvailable: true,
    providerInputTokens: normalizedUsage.inputTokens,
    providerOutputTokens: normalizedUsage.outputTokens,
    providerCachedReadTokens: normalizedUsage.inputTokenDetails?.cacheReadTokens ?? normalizedUsage.cachedInputTokens ?? 0,
    providerCachedWriteTokens: normalizedUsage.inputTokenDetails?.cacheWriteTokens ?? 0,
    ...priceReportedTokenUsage({ providerId, model, authMethod, serviceTier, usage: normalizedUsage }),
  }
}
