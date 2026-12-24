import { resolveProviderModelAdapter } from '../../../common/api-clients/provider-model-adapters.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'
import { listCatalogEffortValues } from '../../../common/api-clients/catalog-reasoning-effort.mjs'
import { ANTHROPIC_REASONING_EFFORT_OPTIONS } from '../chat/chat-composer-control-rail-labels.mjs'

/**
 * The effort levels a role's route offers, from the same sources the composer's effort menu
 * reads: the OpenAI adapter (by sign-in route), Anthropic's effort control, else the catalog.
 * Empty when the route has no known control, so the form shows nothing.
 */
export function roleEffortOptions(provider = null, modelId = '') {
  const providerId = String(provider?.id || '').trim().toLowerCase()
  const model = String(modelId || '').trim()
  if (!providerId || !model) return []
  if (providerId === 'openai') {
    const support = resolveProviderModelAdapter('openai', model, { authMethod: provider?.authMethod }).openaiRuntimeSupport
    return Array.isArray(support?.reasoningEffortOptions) ? [...support.reasoningEffortOptions] : []
  }
  if (providerId === 'anthropic') {
    const controls = resolveProviderModelAdapter('anthropic', model)?.reasoningProviderControls
    return Array.isArray(controls) && controls.includes('anthropic:effort') ? [...ANTHROPIC_REASONING_EFFORT_OPTIONS] : []
  }
  const registryModel = resolveRegistryModel(providerId, model)?.model || null
  if (providerId === 'openrouter') {
    // A live OpenRouter row carries the levels the route accepts, as in the composer's effort menu.
    const liveRow = (Array.isArray(provider?.models) ? provider.models : []).find((entry) => String(entry?.id || '').trim() === model)
    if (liveRow?.openrouterLive) return listCatalogEffortValues(providerId, { ...(registryModel || { id: model }), openrouterLive: liveRow.openrouterLive })
  }
  return listCatalogEffortValues(providerId, registryModel)
}
