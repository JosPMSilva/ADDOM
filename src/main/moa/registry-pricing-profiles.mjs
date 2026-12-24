import { listRegistryProviders } from '../api-clients/model-registry.mjs'

const MAX_PROFILES = 200

function clean(value) {
  return String(value ?? '').trim()
}

function toPer1k(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  return n / 1000
}

// Per-1k-token pricing rows for every registry model that lists a price.
export function deriveRegistryPricingProfiles() {
  const out = []
  const seen = new Set()
  const providers = listRegistryProviders()
  for (const provider of providers) {
    const providerId = clean(provider?.id || provider?.providerId).toLowerCase()
    if (!providerId) continue
    const models = Array.isArray(provider?.models) ? provider.models : []
    for (const model of models) {
      if (out.length >= MAX_PROFILES) return out
      // Deprecated models are hidden from new selection but stored roles still run them.
      const modelId = clean(model?.id)
      if (!modelId) continue
      const pricing = model?.pricing && typeof model.pricing === 'object' ? model.pricing : null
      if (!pricing) continue
      const key = `${providerId}:${modelId.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        providerId,
        model: modelId,
        inputUsdPer1kTokens: toPer1k(pricing.inputUsdPer1M),
        outputUsdPer1kTokens: toPer1k(pricing.outputUsdPer1M),
        reasoningUsdPer1kTokens: 0,
      })
    }
  }
  return out
}
