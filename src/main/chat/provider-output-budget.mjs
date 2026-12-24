import { resolveRegistryModel } from '../../common/api-clients/model-registry.mjs'

// Thinking and answer text share the provider's output budget. Reserve room for both.
export function resolveAnthropicOutputBudget({ modelId = '', runtimeSettings = null, requestContext = {} } = {}) {
  const model = resolveRegistryModel('anthropic', modelId)?.model
  const supportsThinking = model?.capabilities?.reasoning?.supported === true || model?.reasoning === true
  const settings = runtimeSettings?.anthropic || runtimeSettings || {}
  const variantId = String(requestContext.modelVariantId || requestContext.variantId || settings.modelVariantId || settings.variantId || '').trim().toLowerCase()
  const variants = model?.variants || []
  const variant = variantId ? variants.find(entry => String(entry.id).toLowerCase() === variantId) : variants.find(entry => entry.default === true)
  const scopedRequest = requestContext?.anthropic || {}
  const requestedEffort = Object.hasOwn(scopedRequest, 'reasoningEffort') ? scopedRequest.reasoningEffort : settings.reasoningEffort
  const explicitEffort = String(requestedEffort || '').trim().toLowerCase()
  const effort = (explicitEffort === 'provider_default' ? '' : explicitEffort)
    || String(variant?.providerOptions?.anthropic?.effort || model?.defaultProviderOptions?.anthropic?.effort || '').trim().toLowerCase()
  const desired = supportsThinking ? (['xhigh', 'max'].includes(effort) ? 128_000 : 64_000) : 16_000
  const ceiling = Number(model?.maxOutputTokens || model?.limits?.output || 0)
  return ceiling > 0 ? Math.min(desired, ceiling) : desired
}
