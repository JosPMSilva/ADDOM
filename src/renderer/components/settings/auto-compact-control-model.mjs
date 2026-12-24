import { MIN_AUTO_COMPACT_TOKEN_LIMIT } from '../../../common/chat/auto-compact-setting.mjs'
import { resolveRouteCompactionPoint } from '../../../common/chat/compaction-thresholds.mjs'
import { autoCompactInputLimit, autoCompactMaxTokens, autoCompactModelLimit } from '../chat/composer-local-commands.mjs'

export const AUTO_COMPACT_SLIDER_MAX_PERCENT = 95
const AUTO_COMPACT_SLIDER_MIN_PERCENT = 5

// The model the percentage is measured against: the one chosen for this provider in chat, else its first model.
export function resolveAutoCompactReference({
  providerId = '',
  providers = [],
  selectedProvider = '',
  selectedModel = '',
  modelByProvider = {},
  runtimeSettings = {},
} = {}) {
  const manifest = (Array.isArray(providers) ? providers : []).find((entry) => entry?.id === providerId) || null
  const models = Array.isArray(manifest?.models) ? manifest.models : []
  const wanted = selectedProvider === providerId && selectedModel ? selectedModel : modelByProvider?.[providerId]
  const model = models.find((entry) => entry?.id === wanted) || models[0] || null
  const authMethod = String(manifest?.authMethod || '')
  const modelWindowTokens = model
    ? autoCompactModelLimit({ providerId, modelId: model.id, manifest })
    : 0
  // Without a value the chat uses the whole window, or compacts before a higher price tier.
  const point = modelWindowTokens > 0 ? resolveRouteCompactionPoint({ providerId, model: model?.id || '', authMethod,
    windowTokens: modelWindowTokens }) : null
  // The slider measures against the same limit /auto-compact checks: the route's input cap.
  const windowTokens = model ? autoCompactInputLimit({ providerId, modelId: model.id, manifest }) : 0
  const pricePoint = point?.priceSource === 'default' && point.priceTriggerTokens > 0 && point.triggerTokens === point.priceTriggerTokens
  return {
    modelId: String(model?.id || ''),
    modelLabel: String(model?.label || model?.name || model?.id || ''),
    providerId,
    runtimeSettings,
    windowTokens,
    // The latest point this model can compact at: the field refuses more and the slider stops there.
    maxTokens: model ? autoCompactMaxTokens({ providerId, modelId: model.id, manifest }) : 0,
    defaultTokens: point?.triggerTokens >= 10_000 ? Math.round(point.triggerTokens / 1_000) * 1_000 : point?.triggerTokens || 0,
    defaultSource: point ? (pricePoint ? 'price_step' : 'window') : '',
  }
}

export function autoCompactSliderBounds(windowTokens = 0, maxTokens = 0) {
  const window = Math.max(0, Number(windowTokens) || 0)
  if (window <= 0) return null
  const min = Math.max(AUTO_COMPACT_SLIDER_MIN_PERCENT, Math.ceil(MIN_AUTO_COMPACT_TOKEN_LIMIT / window * 100))
  const most = Number(maxTokens) > 0 ? Math.floor(Number(maxTokens) / window * 100) : AUTO_COMPACT_SLIDER_MAX_PERCENT
  const max = Math.min(AUTO_COMPACT_SLIDER_MAX_PERCENT, most)
  if (min > max) return null
  return { min, max }
}

// Slider steps land on whole thousands so the token field shows "128k", not "127,795".
export function tokensForPercent(percent = 0, windowTokens = 0) {
  const raw = Math.round((Number(percent) || 0) / 100 * (Number(windowTokens) || 0))
  const rounded = raw >= 10_000 ? Math.round(raw / 1_000) * 1_000 : raw
  return Math.max(MIN_AUTO_COMPACT_TOKEN_LIMIT, rounded)
}

export function percentForTokens(tokens = 0, windowTokens = 0) {
  const window = Number(windowTokens) || 0
  if (window <= 0) return 0
  return Math.round((Number(tokens) || 0) / window * 100)
}
