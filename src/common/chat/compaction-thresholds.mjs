import { resolvePriceStepCompactionTokens, resolveLongContextPriceStepTokens } from './price-step-compaction.mjs'
import { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget } from './provider-truncation-budget-policy.mjs'
import { MAX_AUTO_COMPACT_TOKEN_LIMIT, normalizeAutoCompactTokenLimit, resolveEffectiveAutoCompactTokens } from './auto-compact-setting.mjs'
import { resolveRegistryModel } from '../api-clients/model-registry.mjs'
import { OPENAI_COMPACTION_SHARE } from '../api-clients/openai-input-cap.mjs'

// Automatic compaction keeps max(15 % of the window, 16k) free; the 16k floor
// applies only from a 32k window. OpenAI compacts at its own share instead (openai-input-cap.mjs).
const HEADROOM_SHARE = 0.15
const HEADROOM_FLOOR = 16_000
export const windowCompactionPoint = U => U > 0 ? U - Math.max(Math.floor(U * HEADROOM_SHARE), U >= 2 * HEADROOM_FLOOR ? HEADROOM_FLOOR : 0) : 0

// U is already the effective input ceiling after output reserve and provider
// constraints. The trigger setting is independent of the map input ceiling.
export function resolveCompactionThresholds({ inputLimitTokens, providerId = '', model = '', authMethod = 'api_key',
  compactionTriggerTokens = 0, configuredTriggerTokens = 0 } = {}) {
  providerId = String(providerId).trim().toLowerCase()
  model = String(model).trim()
  authMethod = authMethod === 'chatgpt_plan' ? authMethod : 'api_key'
  const U = Math.max(0, Math.floor(Number(inputLimitTokens) || 0))
  // The provider "compact at" value is the user's override: it replaces the
  // price-step and /auto-compact defaults.
  const userTokens = Number.isSafeInteger(configuredTriggerTokens) && configuredTriggerTokens > 0 ? configuredTriggerTokens : 0
  const priceTriggerTokens = resolvePriceStepCompactionTokens({ providerId, modelId: model, authMethod, modelLimitTokens: U })
  // Without a user value the chat compacts at the window point; only the
  // price-step default may compact earlier.
  const windowPoint = providerId === 'openai' ? Math.floor(U * OPENAI_COMPACTION_SHARE) : windowCompactionPoint(U)
  const priceSource = userTokens ? 'user_trigger_override' : priceTriggerTokens ? 'default' : 'not_applicable'
  const candidates = [windowPoint, ...(userTokens ? [userTokens] : [priceTriggerTokens, compactionTriggerTokens])]
    .filter(n => Number.isFinite(n) && n > 0)
  const triggerTokens = U > 0 ? Math.floor(Math.min(...candidates)) : 0
  const step = authMethod === 'api_key' ? resolveLongContextPriceStepTokens(providerId, model) : 0
  return { version: 3, inputLimitTokens: U, triggerTokens, requestedTriggerTokens: userTokens || null,
    providerTriggerTokens: Number(compactionTriggerTokens) || 0, priceTriggerTokens, priceSource, priceNotice: step > 0 && triggerTokens > step
      ? { code: 'higher_context_price_tier', atPromptTokens: step + 1, accepted: true } : null,
    route: { providerId, model, authMethod } }
}

// The point a chat on this route compacts at, worked out as the chat does from the
// model's window and output limit. The meter and the settings show it before any turn.
export function resolveRouteCompactionPoint({ providerId = '', model = '', authMethod = 'api_key', windowTokens = 0,
  maxOutputTokens = null, userTokens = 0 } = {}) {
  const outputLimit = Number(maxOutputTokens) > 0 ? maxOutputTokens : resolveRegistryModel(providerId, model)?.model?.maxOutputTokens
  const budget = buildProviderTruncationEffectivePromptBudget({ modelContextLimitTokens: windowTokens, maxOutputTokens: outputLimit })
  // The same input limit the chat plans against: the send gate (window less the output and safety
  // reserves, and on Ollama the silent-truncation margin), never above the window less the output reserve.
  const limited = applyProviderInputLimits(budget, { providerId, model, authMethod })
  const gate = limited.effectivePromptBudgetTokens
  const inputLimitTokens = Math.max(0, Math.min(budget.limitTokens - budget.outputReserveTokens, gate))
  const user = normalizeAutoCompactTokenLimit(userTokens, 0)
  const priceStep = resolvePriceStepCompactionTokens({ providerId, modelId: model, modelLimitTokens: budget.limitTokens, authMethod })
  // An exact provider input cap (OpenAI) is the most the route ever sends, so the meter and the
  // compaction setting measure against it instead of the model's whole window.
  return { ...resolveCompactionThresholds({ inputLimitTokens, providerId, model, authMethod, configuredTriggerTokens: user,
    compactionTriggerTokens: resolveEffectiveAutoCompactTokens(user, budget.limitTokens, priceStep) }),
  inputCapTokens: limited.inputCapApplied === true ? inputLimitTokens : 0 }
}

// The latest point a chat on this route can compact at: the window less room for the reply and
// the next turn. A higher "compact at" value would only be held to it, so it is refused.
export function resolveRouteMaxCompactAtTokens(options = {}) {
  return resolveRouteCompactionPoint({ ...options, userTokens: MAX_AUTO_COMPACT_TOKEN_LIMIT }).triggerTokens
}
