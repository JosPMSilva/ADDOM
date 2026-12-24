import { mapProviderContextUsage } from './context-usage-provider-mapping.mjs'
import { canonicalizeRegistryModelSelection } from '../../common/api-clients/model-registry.mjs'
import { priceReportedTokenUsage } from './chat-cost-estimator.mjs'
import { localWindowEstimateContradicted, unverifiedLocalContext } from '../../common/chat/local-context-window.mjs'

function asTokenCount(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.max(0, Math.round(n)) : 0
}

function asTokenCountOrNull(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.max(0, Math.round(n)) : null
}

function safeNumber(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function deriveLimitPrecision(source = '') {
  const s = String(source || '').trim().toLowerCase()
  if (s === 'provider' || s === 'exact') return 'exact'
  if (s === 'openrouter_fallback' || s === 'verified_fallback') return 'verified_fallback'
  return 'estimated'
}

export function buildChatUsagePayload({
  model = '',
  threadId = '',
  turnId = '',
  providerId = '',
  usage = {},
  providerResponseMeta = null,
  modelContext = {},
  promptOccupancyEstimateTokens = 0,
  promptRawInputEstimateTokens = 0,
  rollingUsage = {},
  round = 1,
  sourceOverride = '',
  limitProvenanceOverride = '',
  limitPrecisionOverride = '',
  occupancySourceOverride = '',
  usagePlane = 'thread_context',
  providerUsageAvailable = undefined,
  authMethod = '',
  transportMode = '',
  promptOccupancyEstimateConfidence = 'rough_estimate',
  promptOccupancyEstimateMethod = 'history_estimate',
} = {}) {
  const usageInput = asTokenCount(usage?.inputTokens)
  const usageOutput = asTokenCount(usage?.outputTokens)
  const usageReasoning = asTokenCount(usage?.reasoningTokens)
  const usageTotal = asTokenCount(usage?.totalTokens) || (usageInput + usageOutput)

  const providerInputLimitTokens = asTokenCountOrNull(providerResponseMeta?.inputLimitTokens)
  if (providerInputLimitTokens === null && localWindowEstimateContradicted({ providerId,
    modelLimit: modelContext.limitTokens, limitPrecision: modelContext.precision,
    source: modelContext.source, providerInputTokens: usageInput })) {
    modelContext = unverifiedLocalContext(modelContext)
  }
  const providerRemainingContextTokens = asTokenCountOrNull(
    providerResponseMeta?.remainingContextTokens
    ?? providerResponseMeta?.contextRemainingTokens
    ?? providerResponseMeta?.remainingTokens,
  )
  const modelLimit = providerInputLimitTokens ?? Math.max(0, safeNumber(modelContext?.limitTokens, 0))
  const normalizedAuthMethod = String(authMethod || providerResponseMeta?.authMethod || (providerId ? 'api_key' : '')).trim()
  const normalizedTransportMode = String(transportMode || '').trim()
  const normalizedUsagePlane = String(usagePlane || 'thread_context').trim() || 'thread_context'
  const dispatch = providerResponseMeta?.dispatchEnvelope
  const fullThreadDispatch = dispatch?.version === 1 && dispatch.scope === 'full_request'
    && normalizedUsagePlane === 'thread_context' && dispatch.usagePlane === 'thread_context'
    && dispatch.ownerId === threadId && dispatch.turnId === turnId
    && dispatch.providerId === providerId
    // The envelope records the model actually sent; a saved alias resolves to it.
    && dispatch.model === canonicalizeRegistryModelSelection(providerId, model || providerResponseMeta?.modelId).modelId
    && Number.isFinite(dispatch.inputTokens) && dispatch.inputTokens >= 0
  const occupancyTelemetry = mapProviderContextUsage({
    providerId,
    usage: fullThreadDispatch && providerUsageAvailable === false ? null : usage,
    providerResponseMeta,
    promptOccupancyEstimateTokens,
    promptOccupancyEstimateConfidence,
    promptOccupancyEstimateMethod,
    authMethod: normalizedAuthMethod,
    requestScope: fullThreadDispatch ? 'full_request' : '',
  })
  if (fullThreadDispatch) {
    Object.assign(occupancyTelemetry, {
      estimatedOccupancyTokens: dispatch.inputTokens, estimatedThreadOccupancyTokens: dispatch.inputTokens,
    })
    if (occupancyTelemetry.providerOccupancyTokens === null) Object.assign(occupancyTelemetry, {
      effectiveOccupancyTokens: dispatch.inputTokens, threadOccupancyTokens: dispatch.inputTokens,
      providerOccupancyTokens: null, providerVerifiedThreadOccupancyTokens: null, threadOccupancyAvailable: true,
      occupancySource: 'dispatch_envelope', occupancyConfidence: 'rough_estimate', occupancyMethod: dispatch.method,
      threadOccupancySource: 'dispatch_envelope', threadOccupancyConfidence: 'rough_estimate',
      threadOccupancyMethod: dispatch.method, threadOccupancyProvenance: dispatch.envelopeHash,
    })
  }
  const rawOccupancyTokens = Math.max(0, safeNumber(occupancyTelemetry?.effectiveOccupancyTokens, 0))
  const occupancyTokens = rawOccupancyTokens
  const contextRemainingTokens = providerRemainingContextTokens ?? Math.max(0, modelLimit - occupancyTokens)
  const source = String(sourceOverride || (providerInputLimitTokens !== null ? 'provider' : modelContext?.source) || 'estimated')
  const provenance = String(limitProvenanceOverride || (providerInputLimitTokens !== null ? 'provider_response_meta' : modelContext?.provenance) || source || 'estimated')
  const precision = String(limitPrecisionOverride || (providerInputLimitTokens !== null ? 'exact' : modelContext?.precision) || deriveLimitPrecision(provenance))
  const normalizedProviderUsageAvailable = typeof providerUsageAvailable === 'boolean'
    ? providerUsageAvailable
    : occupancyTelemetry.providerUsageAvailable
  const rollingTotalTokens = Math.max(0, safeNumber(rollingUsage?.totalTokens, 0))
  const maxOutputTokens = asTokenCountOrNull(providerResponseMeta?.maxOutputTokens)
    ?? asTokenCountOrNull(modelContext?.maxOutputTokens)

  return {
    threadId: String(threadId || ''),
    ...(dispatch ? { dispatchEnvelope: dispatch } : {}),
    turnId: String(turnId || ''),
    ...(providerId ? { providerId: String(providerId) } : {}),
    ...(model || providerResponseMeta?.modelId ? { modelId: String(model || providerResponseMeta.modelId) } : {}),
    ...priceReportedTokenUsage({ providerId, model: model || providerResponseMeta?.modelId, authMethod: normalizedAuthMethod,
      serviceTier: providerResponseMeta?.serviceTier || providerResponseMeta?.processingMode,
      usage: normalizedProviderUsageAvailable ? usage : null }),
    usage: {
      inputTokens: usageInput,
      outputTokens: usageOutput,
      totalTokens: usageTotal,
      ...(usageReasoning > 0 ? { reasoningTokens: usageReasoning } : {}),
    },
    modelLimit,
    ...(maxOutputTokens !== null ? { maxOutputTokens } : {}),
    source,
    limitProvenance: provenance,
    limitPrecision: precision,
    limitLastVerified: modelContext?.lastVerified ? String(modelContext.lastVerified) : '',
    occupancySource: String(occupancySourceOverride || occupancyTelemetry.occupancySource || 'estimated_history'),
    occupancyConfidence: String(occupancyTelemetry.occupancyConfidence || 'rough_estimate'),
    occupancyMethod: String(occupancyTelemetry.occupancyMethod || 'history_estimate'),
    providerUsageSemantics: String(occupancyTelemetry.providerUsageSemantics || 'estimate_only'),
    providerInputTokens: occupancyTelemetry.providerInputTokens,
    promptRawInputEstimateTokens: asTokenCount(promptRawInputEstimateTokens),
    providerInputNoCacheTokens: occupancyTelemetry.providerInputNoCacheTokens,
    providerCachedReadTokens: occupancyTelemetry.providerCachedReadTokens,
    providerCachedWriteTokens: occupancyTelemetry.providerCachedWriteTokens,
    providerOutputTokens: occupancyTelemetry.providerOutputTokens,
    providerReasoningTokens: occupancyTelemetry.providerReasoningTokens,
    providerTotalTokens: occupancyTelemetry.providerTotalTokens,
    providerBilledInputTokens: occupancyTelemetry.providerBilledInputTokens,
    providerBilledTotalTokens: occupancyTelemetry.providerBilledTotalTokens,
    providerOccupancyTokens: occupancyTelemetry.providerOccupancyTokens,
    estimatedOccupancyTokens: occupancyTelemetry.estimatedOccupancyTokens,
    effectiveOccupancyTokens: occupancyTelemetry.effectiveOccupancyTokens,
    threadOccupancyTokens: occupancyTelemetry.threadOccupancyTokens,
    threadOccupancyAvailable: occupancyTelemetry.threadOccupancyAvailable,
    threadOccupancySource: occupancyTelemetry.threadOccupancySource,
    threadOccupancyConfidence: occupancyTelemetry.threadOccupancyConfidence,
    threadOccupancyMethod: occupancyTelemetry.threadOccupancyMethod,
    threadOccupancyProvenance: occupancyTelemetry.threadOccupancyProvenance,
    estimatedThreadOccupancyTokens: occupancyTelemetry.estimatedThreadOccupancyTokens,
    providerVerifiedThreadOccupancyTokens: occupancyTelemetry.providerVerifiedThreadOccupancyTokens,
    contextOccupancyTokens: occupancyTokens,
    contextRemainingTokens,
    remainingTokens: contextRemainingTokens,
    usagePlane: normalizedUsagePlane,
    providerUsageAvailable: normalizedProviderUsageAvailable,
    ...(providerResponseMeta?.providerSessionBoundary === true ? { providerSessionBoundary: true } : {}),
    contextCompactionGeneration: Math.max(0, safeNumber(providerResponseMeta?.contextCompactionGeneration, 0)),
    latestMeasuredTurnTokens: usageTotal,
    sessionSpendTokens: rollingTotalTokens,
    ...(normalizedAuthMethod ? { authMethod: normalizedAuthMethod } : {}),
    ...(normalizedTransportMode ? { transportMode: normalizedTransportMode } : {}),
    rollingInputTokens: Math.max(0, safeNumber(rollingUsage?.inputTokens, 0)),
    rollingOutputTokens: Math.max(0, safeNumber(rollingUsage?.outputTokens, 0)),
    rollingReasoningTokens: Math.max(0, safeNumber(rollingUsage?.reasoningTokens, 0)),
    rollingTotalTokens,
    round: Math.max(1, Math.round(safeNumber(round, 1))),
  }
}
