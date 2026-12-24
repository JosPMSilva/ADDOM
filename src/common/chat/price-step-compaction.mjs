import { resolveRegistryModel } from '../api-clients/model-registry.mjs'
import { isAutoCompactProvider, MIN_AUTO_COMPACT_TOKEN_LIMIT, resolveEffectiveAutoCompactTokens } from './auto-compact-setting.mjs'

// Some models bill the whole request at a higher rate once the prompt passes a size
// (Haiku 5.5 past 100k). Without a "compact at" value, those routes compact a little before it.
export const PRICE_STEP_COMPACTION_RATIO = 0.95
const DEFAULT_SOFT_TRIGGER_PERCENT = 85

// The largest prompt still billed at the base rate, from the registry's pricing tiers; 0 when there is no step.
export function resolveLongContextPriceStepTokens(providerId = '', modelId = '') {
  if (!String(providerId || '').trim() || !String(modelId || '').trim()) return 0
  const tiers = resolveRegistryModel(providerId, modelId)?.model?.pricing?.tiers
  if (!Array.isArray(tiers)) return 0
  const starts = tiers.map((tier) => Number(tier?.minPromptTokens)).filter((value) => Number.isFinite(value) && value > 1)
  return starts.length > 0 ? Math.min(...starts) - 1 : 0
}

// 100k at the base rate gives 95k. Account sign-ins are not billed per token, and a step the
// usual percent trigger already compacts before needs no earlier default.
export function resolvePriceStepCompactionTokens({
  providerId = '',
  modelId = '',
  modelLimitTokens = 0,
  authMethod = '',
  softTriggerPercent = DEFAULT_SOFT_TRIGGER_PERCENT,
} = {}) {
  // The plan route is not billed per token, so there is no price tier to stay under.
  if (String(authMethod || '').trim().toLowerCase() === 'chatgpt_plan') return 0
  const step = resolveLongContextPriceStepTokens(providerId, modelId)
  if (step <= 0) return 0
  const tokens = Math.floor((step * PRICE_STEP_COMPACTION_RATIO) / 1_000) * 1_000
  if (tokens < MIN_AUTO_COMPACT_TOKEN_LIMIT) return 0
  const window = Math.max(0, Math.round(Number(modelLimitTokens) || 0))
  const percent = Number(softTriggerPercent)
  const usualTrigger = window > 0
    ? Math.floor(window * ((Number.isFinite(percent) && percent > 0 && percent < 100 ? percent : DEFAULT_SOFT_TRIGGER_PERCENT) / 100))
    : 0
  if (window > 0 && tokens >= usualTrigger) return 0
  return tokens
}

// The token count at which a thread on this route compacts: the user's setting for the provider, else
// the route's default; 0 when neither applies.
export function resolveCompactionTriggerTokens({ providerId = '', modelId = '', modelLimitTokens = 0, configuredTokens = 0, authMethod = 'api_key' } = {}) {
  return resolveEffectiveAutoCompactTokens(isAutoCompactProvider(providerId) ? configuredTokens : 0, modelLimitTokens,
    resolvePriceStepCompactionTokens({ providerId, modelId, modelLimitTokens, authMethod }))
}
