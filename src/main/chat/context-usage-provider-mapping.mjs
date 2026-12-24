function asTokenCountOrNull(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.max(0, Math.round(n))
}

function deriveThreadOccupancyProvenance({
  occupancySource = '',
  occupancyConfidence = '',
} = {}) {
  const normalizedSource = String(occupancySource || '').trim().toLowerCase()
  const normalizedConfidence = String(occupancyConfidence || '').trim().toLowerCase()
  if (normalizedSource === 'provider_thread_context' && normalizedConfidence === 'provider_verified') {
    return 'provider_verified'
  }
  if (normalizedConfidence === 'provider_mapped') return 'provider_mapped'
  if (normalizedConfidence === 'calibrated_estimate') return 'calibrated_estimate'
  if (normalizedConfidence === 'rough_estimate') return 'rough_estimate'
  return 'unavailable'
}

function pickTokenCount(...values) {
  for (const value of values) {
    const n = asTokenCountOrNull(value)
    if (n !== null) return n
  }
  return null
}

function deriveNoCacheTokens({
  inputTokens = null,
  noCacheTokens = null,
  cacheReadTokens = null,
  cacheWriteTokens = null,
} = {}) {
  const explicitNoCacheTokens = asTokenCountOrNull(noCacheTokens)
  if (explicitNoCacheTokens !== null) return explicitNoCacheTokens
  const totalInputTokens = asTokenCountOrNull(inputTokens)
  if (totalInputTokens === null) return null
  const cacheRead = asTokenCountOrNull(cacheReadTokens) ?? 0
  const cacheWrite = asTokenCountOrNull(cacheWriteTokens) ?? 0
  return Math.max(0, totalInputTokens - cacheRead - cacheWrite)
}

function hasProviderUsage(base = {}) {
  return [
    base.providerInputTokens,
    base.providerOutputTokens,
    base.providerReasoningTokens,
    base.providerTotalTokens,
    base.providerCachedReadTokens,
    base.providerCachedWriteTokens,
    base.providerBilledInputTokens,
    base.providerBilledTotalTokens,
    base.providerOccupancyTokens,
  ].some((value) => Number.isFinite(value) && value >= 0)
}

function buildBaseProviderUsage(usage = null) {
  const providerInputTokens = pickTokenCount(usage?.inputTokens)
  const providerCachedReadTokens = pickTokenCount(
    usage?.inputTokenDetails?.cacheReadTokens,
    usage?.cachedInputTokens,
    usage?.inputTokenDetails?.cachedTokens,
  )
  const providerCachedWriteTokens = pickTokenCount(usage?.inputTokenDetails?.cacheWriteTokens)
  const providerInputNoCacheTokens = deriveNoCacheTokens({
    inputTokens: providerInputTokens,
    noCacheTokens: usage?.inputTokenDetails?.noCacheTokens,
    cacheReadTokens: providerCachedReadTokens,
    cacheWriteTokens: providerCachedWriteTokens,
  })
  const providerReasoningTokens = pickTokenCount(
    usage?.reasoningTokens,
    usage?.outputTokenDetails?.reasoningTokens,
  )
  const providerOutputTokens = pickTokenCount(usage?.outputTokens)
  const providerTotalTokens = pickTokenCount(
    usage?.totalTokens,
    providerInputTokens !== null || providerOutputTokens !== null
      ? (providerInputTokens ?? 0) + (providerOutputTokens ?? 0)
      : null,
  )

  return {
    providerInputTokens,
    providerInputNoCacheTokens,
    providerCachedReadTokens,
    providerCachedWriteTokens,
    providerOutputTokens,
    providerReasoningTokens,
    providerTotalTokens,
    providerBilledInputTokens: providerInputTokens,
    providerBilledTotalTokens: providerTotalTokens,
    providerUsageAvailable: false,
    providerOccupancyTokens: null,
    occupancySource: 'estimated_history',
    occupancyConfidence: 'rough_estimate',
    occupancyMethod: 'history_estimate',
    providerUsageSemantics: 'estimate_only',
  }
}

function buildOccupancyTelemetry({
  base = {},
  estimatedOccupancyTokens = 0,
  providerOccupancyTokens = null,
  providerInputTokens = base.providerInputTokens ?? null,
  providerInputNoCacheTokens = base.providerInputNoCacheTokens ?? null,
  providerCachedReadTokens = base.providerCachedReadTokens ?? null,
  providerCachedWriteTokens = base.providerCachedWriteTokens ?? null,
  providerOutputTokens = base.providerOutputTokens ?? null,
  providerReasoningTokens = base.providerReasoningTokens ?? null,
  providerTotalTokens = base.providerTotalTokens ?? null,
  providerBilledInputTokens = base.providerBilledInputTokens ?? null,
  providerBilledTotalTokens = base.providerBilledTotalTokens ?? null,
  occupancySource = 'estimated_history',
  occupancyConfidence = 'rough_estimate',
  occupancyMethod = 'history_estimate',
  providerUsageSemantics = 'estimate_only',
} = {}) {
  const effectiveProviderOccupancyTokens = asTokenCountOrNull(providerOccupancyTokens)
  const normalizedEstimatedTokens = asTokenCountOrNull(estimatedOccupancyTokens)
  const effectiveEstimateTokens = normalizedEstimatedTokens ?? 0
  const effectiveOccupancyTokens = effectiveProviderOccupancyTokens ?? effectiveEstimateTokens
  const normalizedOccupancySource = String(occupancySource || 'estimated_history')
  const normalizedOccupancyConfidence = String(occupancyConfidence || 'rough_estimate')
  const normalizedOccupancyMethod = String(occupancyMethod || 'history_estimate')
  const threadOccupancyProvenance = deriveThreadOccupancyProvenance({
    occupancySource: normalizedOccupancySource,
    occupancyConfidence: normalizedOccupancyConfidence,
  })
  const providerVerifiedThreadOccupancyTokens = (
    normalizedOccupancySource === 'provider_thread_context'
    && normalizedOccupancyConfidence === 'provider_verified'
  )
    ? effectiveOccupancyTokens
    : null

  const providerUsage = {
    providerInputTokens: asTokenCountOrNull(providerInputTokens),
    providerInputNoCacheTokens: asTokenCountOrNull(providerInputNoCacheTokens),
    providerCachedReadTokens: asTokenCountOrNull(providerCachedReadTokens),
    providerCachedWriteTokens: asTokenCountOrNull(providerCachedWriteTokens),
    providerOutputTokens: asTokenCountOrNull(providerOutputTokens),
    providerReasoningTokens: asTokenCountOrNull(providerReasoningTokens),
    providerTotalTokens: asTokenCountOrNull(providerTotalTokens),
    providerBilledInputTokens: asTokenCountOrNull(providerBilledInputTokens),
    providerBilledTotalTokens: asTokenCountOrNull(providerBilledTotalTokens),
    providerOccupancyTokens: effectiveProviderOccupancyTokens,
  }

  return {
    ...providerUsage,
    estimatedOccupancyTokens: normalizedEstimatedTokens,
    effectiveOccupancyTokens,
    occupancySource: normalizedOccupancySource,
    occupancyConfidence: normalizedOccupancyConfidence,
    occupancyMethod: normalizedOccupancyMethod,
    providerUsageSemantics: String(providerUsageSemantics || 'estimate_only'),
    providerUsageAvailable: hasProviderUsage(providerUsage),
    threadOccupancyTokens: effectiveOccupancyTokens,
    threadOccupancyAvailable: effectiveProviderOccupancyTokens !== null || normalizedEstimatedTokens !== null,
    threadOccupancySource: normalizedOccupancySource,
    threadOccupancyConfidence: normalizedOccupancyConfidence,
    threadOccupancyMethod: normalizedOccupancyMethod,
    threadOccupancyProvenance,
    estimatedThreadOccupancyTokens: normalizedEstimatedTokens,
    providerVerifiedThreadOccupancyTokens,
  }
}


function mapAnthropicUsage({
  fullRequest = false, usage = null,
  base = {},
  estimatedOccupancyTokens = 0,
  estimatedOccupancyConfidence = 'rough_estimate',
  estimatedOccupancyMethod = 'history_estimate',
} = {}) {
  const raw = usage?.raw && typeof usage.raw === 'object' ? usage.raw : null
  const rawInputTokens = pickTokenCount(raw?.input_tokens, raw?.inputTokens)
  const rawCacheReadTokens = pickTokenCount(
    raw?.cache_read_input_tokens,
    raw?.cacheReadInputTokens,
    raw?.cacheReadTokens,
  )
  const rawCacheWriteTokens = pickTokenCount(
    raw?.cache_creation_input_tokens,
    raw?.cacheCreationInputTokens,
    raw?.cacheWriteTokens,
  )
  const rawOutputTokens = pickTokenCount(raw?.output_tokens, raw?.outputTokens)
  const providerOccupancyTokens = rawInputTokens === null
    ? null
    : rawInputTokens + (rawCacheReadTokens ?? 0) + (rawCacheWriteTokens ?? 0)
  const providerInputNoCacheTokens = rawInputTokens
  const providerOutputTokens = rawOutputTokens ?? base.providerOutputTokens
  const providerTotalTokens = providerOccupancyTokens === null && providerOutputTokens === null
    ? null
    : (providerOccupancyTokens ?? 0) + (providerOutputTokens ?? 0)
  const providerContextOccupancyTokens = fullRequest ? providerOccupancyTokens : providerTotalTokens ?? providerOccupancyTokens

  return buildOccupancyTelemetry({
    base,
    estimatedOccupancyTokens,
    providerOccupancyTokens: providerContextOccupancyTokens,
    providerInputTokens: providerOccupancyTokens,
    providerInputNoCacheTokens,
    providerCachedReadTokens: rawCacheReadTokens ?? base.providerCachedReadTokens,
    providerCachedWriteTokens: rawCacheWriteTokens ?? base.providerCachedWriteTokens,
    providerOutputTokens,
    providerReasoningTokens: base.providerReasoningTokens,
    providerTotalTokens,
    providerBilledInputTokens: base.providerBilledInputTokens,
    providerBilledTotalTokens: base.providerBilledTotalTokens,
    occupancySource: providerContextOccupancyTokens !== null ? 'provider_last_request' : 'estimated_history',
    occupancyConfidence: providerContextOccupancyTokens !== null ? 'provider_mapped' : estimatedOccupancyConfidence,
    occupancyMethod: providerContextOccupancyTokens !== null
      ? fullRequest ? 'anthropic_prompt_input_raw_plus_cache' : 'anthropic_current_turn_total_raw_plus_cache'
      : estimatedOccupancyMethod,
    providerUsageSemantics: fullRequest ? 'anthropic_full_prompt_raw_input_plus_cache' : 'anthropic_top_level_current_turn_plus_cache_vs_billed_iterations',
  })
}

export function mapProviderContextUsage({
  providerId = '',
  usage = null,
  promptOccupancyEstimateTokens = 0,
  promptOccupancyEstimateConfidence = 'rough_estimate',
  promptOccupancyEstimateMethod = 'history_estimate',
  requestScope = '',
} = {}) {
  const fullRequest = requestScope === 'full_request'
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  const estimatedOccupancyTokens = asTokenCountOrNull(promptOccupancyEstimateTokens) ?? 0
  const estimatedOccupancyConfidence = String(promptOccupancyEstimateConfidence || 'rough_estimate')
  const estimatedOccupancyMethod = String(promptOccupancyEstimateMethod || 'history_estimate')
  const base = buildBaseProviderUsage(usage)

  if (normalizedProviderId === 'anthropic') {
    return mapAnthropicUsage({
      fullRequest, usage,
      base,
      estimatedOccupancyTokens,
      estimatedOccupancyConfidence,
      estimatedOccupancyMethod,
    })
  }

  const providerLastRequestTokens = fullRequest ? base.providerInputTokens : base.providerTotalTokens ?? base.providerInputTokens
  const directProviderOccupancy = buildOccupancyTelemetry({
    base,
    ...(fullRequest ? {
      occupancySource: 'provider_last_request',
      occupancyConfidence: ['openai', 'gemini', 'groq', 'mistral', 'perplexity'].includes(normalizedProviderId)
        ? 'provider_verified' : 'provider_mapped',
      occupancyMethod: 'provider_prompt_input_tokens',
    } : {}),
    estimatedOccupancyTokens,
    providerOccupancyTokens: providerLastRequestTokens,
    providerInputTokens: base.providerInputTokens,
    providerInputNoCacheTokens: base.providerInputNoCacheTokens,
    providerCachedReadTokens: base.providerCachedReadTokens,
    providerCachedWriteTokens: base.providerCachedWriteTokens,
    providerOutputTokens: base.providerOutputTokens,
    providerReasoningTokens: base.providerReasoningTokens,
    providerTotalTokens: base.providerTotalTokens,
    providerBilledInputTokens: base.providerBilledInputTokens,
    providerBilledTotalTokens: base.providerBilledTotalTokens,
  })

  switch (normalizedProviderId) {
    case 'openai':
      return {
        ...directProviderOccupancy,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'provider_verified',
        occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
        providerUsageSemantics: fullRequest ? 'openai_full_prompt_input_tokens' : 'openai_last_request_total_tokens',
      }
    case 'gemini':
      return {
        ...directProviderOccupancy,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'provider_verified',
        occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
        providerUsageSemantics: fullRequest ? 'gemini_full_prompt_input_tokens' : 'gemini_last_request_total_tokens',
      }
    case 'groq':
      return {
        ...directProviderOccupancy,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'provider_verified',
        occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
        providerUsageSemantics: fullRequest ? 'groq_full_prompt_input_tokens' : 'groq_last_request_total_tokens',
      }
    case 'mistral':
      return {
        ...directProviderOccupancy,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'provider_verified',
        occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
        providerUsageSemantics: fullRequest ? 'mistral_full_prompt_input_tokens' : 'mistral_last_request_total_tokens',
      }
    case 'perplexity':
      return {
        ...directProviderOccupancy,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'provider_verified',
        occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
        providerUsageSemantics: fullRequest ? 'perplexity_full_prompt_input_tokens' : 'perplexity_last_request_total_tokens',
      }
    case 'grok':
      return {
        ...directProviderOccupancy,
        occupancySource: 'provider_last_request',
        occupancyConfidence: 'provider_mapped',
        occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
        providerUsageSemantics: fullRequest ? 'xai_full_prompt_input_tokens' : 'xai_last_request_total_tokens_cache_heuristic',
      }
    case 'openrouter':
    case 'moonshot':
    case 'deepseek':
    case 'lmstudio':
    case 'ollama':
      if (directProviderOccupancy.providerUsageAvailable) {
        return {
          ...directProviderOccupancy,
          occupancySource: 'provider_last_request',
          occupancyConfidence: 'provider_mapped',
          occupancyMethod: fullRequest ? 'provider_prompt_input_tokens' : 'provider_last_total_tokens',
          providerUsageSemantics: fullRequest ? 'openai_compatible_full_prompt_input_tokens' : 'openai_compatible_last_request_total_tokens',
        }
      }
      return buildOccupancyTelemetry({
        base,
        estimatedOccupancyTokens,
        occupancySource: 'estimated_history',
        occupancyConfidence: estimatedOccupancyConfidence,
        occupancyMethod: estimatedOccupancyMethod,
        providerUsageSemantics: 'openai_compatible_usage_missing',
      })
    default:
      return buildOccupancyTelemetry({
        base,
        estimatedOccupancyTokens,
        providerInputTokens: base.providerInputTokens,
        providerInputNoCacheTokens: base.providerInputNoCacheTokens,
        providerCachedReadTokens: base.providerCachedReadTokens,
        providerCachedWriteTokens: base.providerCachedWriteTokens,
        providerOutputTokens: base.providerOutputTokens,
        providerReasoningTokens: base.providerReasoningTokens,
        providerTotalTokens: base.providerTotalTokens,
        providerBilledInputTokens: base.providerBilledInputTokens,
        providerBilledTotalTokens: base.providerBilledTotalTokens,
        occupancySource: 'estimated_history',
        occupancyConfidence: estimatedOccupancyConfidence,
        occupancyMethod: estimatedOccupancyMethod,
        providerUsageSemantics: base.providerUsageAvailable ? 'provider_usage_unclassified_estimate_backed' : 'estimate_only',
      })
  }
}
