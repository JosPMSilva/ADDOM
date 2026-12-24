import { resolveRegistryModel } from '../api-clients/model-registry.mjs'
import { estimateDispatchedPromptOccupancy } from './context-occupancy-estimator.mjs'
import { isLocalNoChargeRoute } from '../../common/chat/local-provider-cost.mjs'
import { readOpenRouterLiveModel } from '../../common/api-clients/openrouter-live-model-cache.mjs'

// Verified Fast/Standard ratios for the OpenAI models whose Fast option ADDOM exposes.
const OPENAI_FAST_TOKEN_MULTIPLIERS = Object.freeze({
  'gpt-6.3-astra': 2, 'gpt-6.2-astra': 2, 'gpt-6.2-sol': 2, 'gpt-6-astra': 2, 'gpt-6.1-sol': 2, 'gpt-6.1-terra': 2, 'gpt-6-sol': 2, 'gpt-6-luna': 2,
  'gpt-5.6-sol': 2, 'gpt-5.6-terra': 2, 'gpt-5.4': 2,
  'gpt-5.5': 2.5,
})

function clean(value) {
  return String(value ?? '').trim()
}

function clampPositiveInt(value, fallback = 0) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return Math.max(0, Number(fallback || 0) || 0)
  return Math.max(0, Math.round(n))
}

function resolveEstimatedOutputTokens({ mode = 'execute', maxOutputTokens = 0 } = {}) {
  const safeMode = clean(mode).toLowerCase() || 'execute'
  const baseByMode = safeMode === 'plan' ? 700 : safeMode === 'thinking' ? 1400 : 1100
  const safeMaxOutput = clampPositiveInt(maxOutputTokens, 0)
  return safeMaxOutput > 0 ? Math.min(safeMaxOutput, baseByMode) : baseByMode
}

function resolvePricingMeta(providerId = '', model = '', serviceTier = '') {
  const resolved = resolveRegistryModel(providerId, model)
  let pricing = resolved?.model?.pricing && typeof resolved.model.pricing === 'object' ? resolved.model.pricing : null
  if (clean(providerId).toLowerCase() === 'openrouter') {
    const live = readOpenRouterLiveModel(resolved?.canonicalModelId || model)
    if (live?.pricing) pricing = { ...pricing, ...live.pricing }
  }
  if (clean(providerId).toLowerCase() !== 'openai' && clean(serviceTier).toLowerCase() === 'fast') {
    // Fast is a distinct capability price card, not a universal multiplier.
    pricing = resolved?.model?.capabilities?.processing?.fast?.tokenPricing || null
  }
  const notes = clean(pricing?.notes || resolved?.model?.notes)
  const providerKey = clean(providerId).toLowerCase()
  const hasRequestFeeCaveat = providerKey === 'perplexity' || notes.toLowerCase().includes('request-fee')
  return { pricing, notes, hasRequestFeeCaveat, canonicalModelId: resolved?.canonicalModelId || '' }
}

function resolveReportedTierMultiplier(providerId, serviceTier, modelId, inputTokens) {
  if (clean(providerId).toLowerCase() !== 'openai') return 1
  const tier = clean(serviceTier).toLowerCase()
  if (!tier || tier === 'default' || tier === 'standard') return 1
  if (tier !== 'priority' && tier !== 'fast') return null
  if (['gpt-5.4', 'gpt-5.5'].includes(modelId) && inputTokens > 272000) return null
  return OPENAI_FAST_TOKEN_MULTIPLIERS[modelId] ?? null
}

function utcClock(at) {
  if (at === null || at === undefined || at === '') return null
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return null
  const day = date.getUTCDay()
  return { timestamp: date.getTime(), weekday: day >= 1 && day <= 5,
    hour: date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600 }
}

function insideUtcWeekdayHours(windows, clock) {
  return clock.weekday && windows.some(([start, end]) => clock.hour >= start && clock.hour < end)
}

// A tier with a time window applies only when the request time is known.
// Without one no timed tier matches, and the base (peak) price applies.
function tierMatchesTime(tier, clock) {
  if (tier.effectiveFrom || tier.effectiveUntil) {
    if (!clock) return false
    if (tier.effectiveFrom && !(clock.timestamp >= Date.parse(tier.effectiveFrom))) return false
    if (tier.effectiveUntil && !(clock.timestamp < Date.parse(tier.effectiveUntil))) return false
  }
  const inside = Array.isArray(tier.utcWeekdayHours) ? tier.utcWeekdayHours : null
  const outside = Array.isArray(tier.outsideUtcWeekdayHours) ? tier.outsideUtcWeekdayHours : null
  if (!inside && !outside) return true
  if (!clock) return false
  if (inside && !insideUtcWeekdayHours(inside, clock)) return false
  if (outside && insideUtcWeekdayHours(outside, clock)) return false
  return true
}

export function resolveEffectiveTokenPricing(pricing = null, estimatedInputTokens = 0, { at = Date.now() } = {}) {
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) return null
  const safeEstimatedInputTokens = clampPositiveInt(estimatedInputTokens, 0)
  const tiers = Array.isArray(pricing.tiers)
    ? pricing.tiers.filter((tier) => tier && typeof tier === 'object' && !Array.isArray(tier))
    : []
  const clock = utcClock(at)

  const matchingTier =
    tiers
      .filter((tier) => tierMatchesTime(tier, clock))
      .filter((tier) => {
        const min = Number.isFinite(tier.minPromptTokens) ? Number(tier.minPromptTokens) : null
        const max = Number.isFinite(tier.maxPromptTokens) ? Number(tier.maxPromptTokens) : null
        if (min != null && safeEstimatedInputTokens < min) return false
        if (max != null && safeEstimatedInputTokens > max) return false
        return true
      })
      .sort((left, right) => {
        const leftMin = Number.isFinite(left?.minPromptTokens) ? Number(left.minPromptTokens) : -1
        const rightMin = Number.isFinite(right?.minPromptTokens) ? Number(right.minPromptTokens) : -1
        return rightMin - leftMin || (Date.parse(right.effectiveFrom) || 0) - (Date.parse(left.effectiveFrom) || 0)
      })[0] || null

  if (!matchingTier) return pricing
  return {
    ...pricing,
    ...matchingTier,
    tiers,
    appliedTierId: String(matchingTier.id || '').trim() || null,
  }
}

export function estimateSingleTurnCost({
  providerId = '',
  model = '',
  authMethod = '',
  serviceTier = '',
  mode = 'execute',
  history = [],
  activeToolDefinitions = {},
  modelContext = {},
  countAnchor = null,
  requestContext = null,
  providerRuntimeSettings = null,
  threadId = '',
  at = Date.now(),
} = {}) {
  const safeProviderId = clean(providerId)
  const safeModel = clean(model)
  const contextLimitTokens = clampPositiveInt(modelContext?.limitTokens, 0)
  const maxOutputTokens = clampPositiveInt(modelContext?.maxOutputTokens, 0)
  const prompt = estimateDispatchedPromptOccupancy({ history, activeToolDefinitions, providerId, model, authMethod,
    countAnchor, requestContext, providerRuntimeSettings, threadId })
  const estimatedInputTokens = clampPositiveInt(prompt.tokenEstimate, 0)
  const estimatedOutputTokens = resolveEstimatedOutputTokens({
    mode,
    maxOutputTokens,
  })
  const estimatedTotalTokens = clampPositiveInt(estimatedInputTokens + estimatedOutputTokens, 0)

  const pricingMeta = resolvePricingMeta(safeProviderId, safeModel, serviceTier)
  const effectivePricing = resolveEffectiveTokenPricing(pricingMeta?.pricing, estimatedInputTokens, { at })
  const inputUsdPer1M = effectivePricing?.inputUsdPer1M
  const outputUsdPer1M = effectivePricing?.outputUsdPer1M
  const tierMultiplier = resolveReportedTierMultiplier(safeProviderId, serviceTier, pricingMeta.canonicalModelId, estimatedInputTokens)
  const included = authMethod === 'chatgpt_plan'
  const local = isLocalNoChargeRoute(safeProviderId, safeModel)
  // Perplexity bills an Agent API run as a whole; no rate card predicts it.
  const canPrice = !included && safeProviderId.toLowerCase() !== 'perplexity'
    && tierMultiplier !== null && Number.isFinite(inputUsdPer1M) && Number.isFinite(outputUsdPer1M)
  const estimatedUsd = local ? 0 : canPrice
    ? ((estimatedInputTokens / 1_000_000) * inputUsdPer1M + (estimatedOutputTokens / 1_000_000) * outputUsdPer1M) * tierMultiplier
    : null
  const usdAvailable = estimatedUsd != null
  const estimateConfidence = !usdAvailable
    ? 'token_only'
    : pricingMeta.hasRequestFeeCaveat
      ? 'partial_request_fee'
      : 'token_plus_pricing'
  const pricingWarning = pricingMeta.hasRequestFeeCaveat
    ? pricingMeta.notes || 'Provider uses request-fee components; token-only pricing is partial.'
    : ''

  return {
    providerId: safeProviderId,
    model: safeModel,
    mode: clean(mode) || 'execute',
    estimatedInputTokens,
    promptRawInputEstimateTokens: prompt.diagnostics.rawTokenEstimate,
    inputCountSource: prompt.countSource,
    estimatedOutputTokens,
    estimatedTotalTokens,
    estimatedUsd,
    usdAvailable,
    estimateConfidence,
    pricingWarning,
    costBasis: included ? 'included_in_plan' : local ? 'local_no_charge' : 'pre_turn_estimate',
    source: 'pre_turn',
    contextLimitTokens,
    maxOutputTokens,
  }
}

function optionalTokenCount(value) {
  return value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Math.round(Number(value))
    : null
}

function hasCompleteOpenAIRawUsage(usage) {
  const raw = usage?.raw
  if (!raw || typeof raw !== 'object') return true
  const hasCount = (keys) => keys.some((key) => optionalTokenCount(raw[key]) !== null)
  return hasCount(['inputTokens', 'promptTokens', 'input_tokens', 'prompt_tokens', 'promptTokenCount', 'prompt_token_count'])
    && hasCount(['outputTokens', 'completionTokens', 'output_tokens', 'completion_tokens'])
}

// Price per search, flat for every model and tier (developers.openai.com/api/docs/pricing, read 2026-12-22).
const OPENAI_WEB_SEARCH_USD = 10 / 1000

/** Estimate the bill from measured tokens; registry rates cannot confirm the provider invoice. */
export function priceReportedTokenUsage({ providerId = '', model = '', authMethod = '', serviceTier = '', usage = {}, at = Date.now() } = {}) {
  usage ||= {}
  if (authMethod === 'chatgpt_plan') return { costUsd: null, costAvailable: false, costBasis: 'included_in_plan' }
  if (isLocalNoChargeRoute(providerId, model)) return { costUsd: 0, costAvailable: true, costBasis: 'local_no_charge' }
  const reportedCost = usage.raw?.cost
  if (clean(providerId).toLowerCase() === 'openrouter'
    && typeof reportedCost === 'number' && Number.isFinite(reportedCost) && reportedCost >= 0) {
    return { costUsd: reportedCost, costAvailable: true, costBasis: 'provider_reported' }
  }
  // Agent API presets may run another backend model and bill tool calls; only
  // the run's reported USD total is a defensible price, never the old Sonar rates.
  if (clean(providerId).toLowerCase() === 'perplexity') {
    const total = reportedCost?.total_cost
    return typeof total === 'number' && Number.isFinite(total) && total >= 0
      && clean(reportedCost.currency).toUpperCase() === 'USD'
      ? { costUsd: total, costAvailable: true, costBasis: 'provider_reported' }
      : { costUsd: null, costAvailable: false, costBasis: 'unavailable' }
  }
  const input = optionalTokenCount(usage.inputTokens)
  const output = optionalTokenCount(usage.outputTokens)
  const meta = resolvePricingMeta(providerId, model, serviceTier)
  const pricing = resolveEffectiveTokenPricing(meta.pricing, input || 0, { at })
  const tierMultiplier = resolveReportedTierMultiplier(providerId, serviceTier, meta.canonicalModelId, input || 0)
  if (
    input === null ||
    output === null ||
    usage.inputTokensReported === false ||
    usage.outputTokensReported === false ||
    (optionalTokenCount(usage.totalTokens) > input + output) ||
    (clean(providerId).toLowerCase() === 'openai' && !hasCompleteOpenAIRawUsage(usage)) ||
    tierMultiplier === null ||
    !Number.isFinite(pricing?.inputUsdPer1M) ||
    !Number.isFinite(pricing?.outputUsdPer1M)
  ) {
    return { costUsd: null, costAvailable: false, costBasis: 'unavailable' }
  }
  const read = Math.min(
    input,
    optionalTokenCount(usage.inputTokenDetails?.cacheReadTokens ?? usage.cachedInputTokens ?? usage.inputTokenDetails?.cachedTokens) || 0,
  )
  const write = Math.min(input - read, optionalTokenCount(usage.inputTokenDetails?.cacheWriteTokens) || 0)
  const readRate = Number.isFinite(pricing.cacheReadUsdPer1M) ? pricing.cacheReadUsdPer1M : pricing.inputUsdPer1M
  const writeRate = Number.isFinite(pricing.cacheWriteUsdPer1M) ? pricing.cacheWriteUsdPer1M : pricing.inputUsdPer1M
  const costUsd =
    ((input - read - write) * pricing.inputUsdPer1M +
      read * readRate +
      write * writeRate +
      output * pricing.outputUsdPer1M) /
    1000000 * tierMultiplier
    + (clean(providerId).toLowerCase() === 'openai' ? (optionalTokenCount(usage.webSearchCalls) || 0) * OPENAI_WEB_SEARCH_USD : 0)
  return {
    costUsd,
    costAvailable: true,
    costBasis: meta.hasRequestFeeCaveat ? 'partial_reported_tokens' : 'reported_tokens',
  }
}
