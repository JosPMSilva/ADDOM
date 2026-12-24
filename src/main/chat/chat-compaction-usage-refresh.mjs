import { normalizeCompactionLifecycle } from '../../common/chat/compaction-lifecycle.mjs'
import { countSourceConfidence } from './context-count-layers.mjs'

function normalizeId(value = '') {
  return String(value || '').trim()
}

function asTokenCountOrNull(value = null) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.max(0, Math.round(n))
}

function asTokenCount(value = null) {
  return asTokenCountOrNull(value) ?? 0
}

function normalizeUsageRecord(usage = {}) {
  const inputTokens = asTokenCount(usage?.inputTokens)
  const outputTokens = asTokenCount(usage?.outputTokens)
  const reasoningTokens = asTokenCountOrNull(usage?.reasoningTokens)
  const totalTokens = asTokenCountOrNull(usage?.totalTokens)
    ?? (inputTokens + outputTokens + (reasoningTokens ?? 0))
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    ...(reasoningTokens !== null ? { reasoningTokens } : {}),
  }
}

function resolveVerifiedOccupancyTokens({
  modelLimit = null,
  remainingContextTokens = null,
  threadOccupancyTokens = null,
} = {}) {
  const explicitOccupancy = asTokenCountOrNull(threadOccupancyTokens)
  if (explicitOccupancy !== null) return explicitOccupancy
  const limit = asTokenCountOrNull(modelLimit)
  const remaining = asTokenCountOrNull(remainingContextTokens)
  if (limit !== null && remaining !== null) {
    return Math.max(0, limit - remaining)
  }
  return null
}

// The compaction's own estimate of the next request's parts, so the meter can
// show them before that request is measured.
function normalizeCompactionBreakdown(value = null) {
  if (!value || typeof value !== 'object') return null
  const parts = ['fixedTokens', 'summaryTokens', 'historyTokens'].map((key) => asTokenCountOrNull(value[key]))
  if (parts.some((part) => part === null) || parts[0] + parts[1] + parts[2] <= 0) return null
  const [fixedTokens, summaryTokens, historyTokens] = parts
  return { fixedTokens, summaryTokens, historyTokens }
}

export function buildCompactionUsageRefreshPayload({
  threadId = '',
  turnId = '',
  usage = {},
  modelLimit = null,
  remainingContextTokens = null,
  threadOccupancyTokens = null,
  estimatedAfterTokens = null,
  estimatedAfterBreakdown = null,
  strategy = '',
  scope = '',
  compactionSource = '',
  status = 'applied',
  usageRefreshState = '',
  authMethod = '',
  transportMode = '',
  providerUsageSemantics = '',
  providerId = '',
  modelId = '',
  countSource = '',
  countExactness = '',
} = {}) {
  const lifecycle = normalizeCompactionLifecycle({
    strategy,
    scope,
    compactionSource,
    status,
    usageRefreshState,
    remainingContextTokens,
    threadOccupancyTokens,
    estimatedAfterTokens,
  })
  if (!lifecycle.strategy) return null

  const normalizedUsage = usage && typeof usage === 'object' && !Array.isArray(usage)
    ? normalizeUsageRecord(usage)
    : normalizeUsageRecord({})
  const limit = asTokenCountOrNull(modelLimit)
  const remaining = asTokenCountOrNull(remainingContextTokens)
  const verifiedOccupancyTokens = resolveVerifiedOccupancyTokens({
    modelLimit: limit,
    remainingContextTokens: remaining,
    threadOccupancyTokens,
  })
  const estimatedOccupancy = asTokenCountOrNull(estimatedAfterTokens)
  const payload = {
    threadId: normalizeId(threadId),
    turnId: normalizeId(turnId),
    usage: normalizedUsage,
    compactionStrategy: lifecycle.strategy,
    compactionScope: lifecycle.scope,
    compactionSource: lifecycle.source,
    usageRefreshState: lifecycle.usageRefreshState,
    occupancySource: 'unavailable',
    occupancyConfidence: 'unavailable',
    occupancyMethod: lifecycle.usageRefreshState === 'recalculating'
      ? 'compaction_recalculation_pending'
      : 'unavailable',
    providerUsageSemantics: providerUsageSemantics || (
      lifecycle.usageRefreshState === 'recalculating'
        ? 'compaction_recalculation_pending'
        : 'occupancy_unavailable'
    ),
    providerUsageAvailable: false,
    ...(limit !== null ? { modelLimit: limit } : {}),
    // The route lets the next turn's usage lookup find this post-compaction count.
    ...(normalizeId(providerId) ? { providerId: normalizeId(providerId) } : {}),
    ...(normalizeId(modelId) ? { modelId: normalizeId(modelId) } : {}),
    ...(normalizeId(authMethod) ? { authMethod: normalizeId(authMethod).toLowerCase() } : {}),
    ...(normalizeId(transportMode) ? { transportMode: normalizeId(transportMode).toLowerCase() } : {}),
  }

  if (lifecycle.usageRefreshState === 'verified' && (remaining !== null || verifiedOccupancyTokens !== null)) {
    return {
      ...payload,
      source: 'provider',
      limitProvenance: 'provider_response_meta',
      limitPrecision: 'exact',
      providerUsageSemantics: providerUsageSemantics || 'provider_thread_context',
      providerUsageAvailable: true,
      occupancySource: 'provider_thread_context',
      occupancyConfidence: 'provider_verified',
      occupancyMethod: 'provider_thread_context',
      ...(remaining !== null ? { contextRemainingTokens: remaining, remainingTokens: remaining } : {}),
      ...(verifiedOccupancyTokens !== null
        ? {
            contextOccupancyTokens: verifiedOccupancyTokens,
            effectiveOccupancyTokens: verifiedOccupancyTokens,
            providerOccupancyTokens: verifiedOccupancyTokens,
            threadOccupancyTokens: verifiedOccupancyTokens,
            threadOccupancyAvailable: true,
            threadOccupancySource: 'provider_thread_context',
            threadOccupancyConfidence: 'provider_verified',
            threadOccupancyMethod: 'provider_thread_context',
            threadOccupancyProvenance: 'provider_verified',
            providerVerifiedThreadOccupancyTokens: verifiedOccupancyTokens,
          }
        : {
            threadOccupancyAvailable: false,
            threadOccupancySource: 'unavailable',
            threadOccupancyConfidence: 'unavailable',
            threadOccupancyMethod: 'unavailable',
            threadOccupancyProvenance: 'unavailable',
            providerVerifiedThreadOccupancyTokens: null,
          }),
    }
  }

  if (lifecycle.usageRefreshState === 'estimated' && estimatedOccupancy !== null) {
    // An anchored count (provider-measured request plus estimated changes) is
    // reported as calibrated, a bare estimate as rough.
    const confidence = countSource ? countSourceConfidence(countSource, countExactness) : 'rough_estimate'
    return {
      ...payload,
      source: 'estimated',
      limitProvenance: 'estimated',
      limitPrecision: 'estimated',
      estimatedOccupancyTokens: estimatedOccupancy,
      effectiveOccupancyTokens: estimatedOccupancy,
      contextOccupancyTokens: estimatedOccupancy,
      threadOccupancyTokens: estimatedOccupancy,
      threadOccupancyAvailable: true,
      threadOccupancySource: 'thread_local_estimate',
      threadOccupancyConfidence: confidence,
      threadOccupancyMethod: 'compaction_estimate',
      threadOccupancyProvenance: confidence,
      estimatedThreadOccupancyTokens: estimatedOccupancy,
      providerVerifiedThreadOccupancyTokens: null,
      occupancySource: 'thread_local_estimate',
      occupancyConfidence: confidence,
      occupancyMethod: 'compaction_estimate',
      providerUsageSemantics: providerUsageSemantics || 'compaction_estimate_only',
      ...(countSource ? { countSource } : {}),
      ...(normalizeCompactionBreakdown(estimatedAfterBreakdown)
        ? { compactionBreakdown: normalizeCompactionBreakdown(estimatedAfterBreakdown) } : {}),
      ...(limit !== null
        ? {
            contextRemainingTokens: Math.max(0, limit - estimatedOccupancy),
            remainingTokens: Math.max(0, limit - estimatedOccupancy),
          }
        : {}),
    }
  }

  return {
    ...payload,
    source: 'estimated',
    limitProvenance: 'estimated',
    limitPrecision: 'estimated',
    threadOccupancyTokens: 0,
    threadOccupancyAvailable: false,
    threadOccupancySource: 'unavailable',
    threadOccupancyConfidence: 'unavailable',
    threadOccupancyMethod: payload.occupancyMethod,
    threadOccupancyProvenance: 'unavailable',
    estimatedThreadOccupancyTokens: null,
    providerVerifiedThreadOccupancyTokens: null,
  }
}
