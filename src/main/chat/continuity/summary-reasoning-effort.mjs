import { listCatalogEffortValues, isCatalogEffortProvider, readCatalogDefaultEffort } from '../../../common/api-clients/catalog-reasoning-effort.mjs'
import { resolveRegistryModel } from '../../../common/api-clients/model-registry.mjs'
import { resolveProviderModelAdapter } from '../../../common/api-clients/provider-model-adapters.mjs'
import { resolveEffortRegistryModel } from '../../api-clients/provider-model-transform.mjs'

// Levels the Anthropic effort control accepts (anthropic:effort).
const ANTHROPIC_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

// How much a level thinks. "on" and "default" think at the model's own level,
// which ADDOM treats as no lower than low.
const RANK = { none: 0, off: 0, minimal: 1, low: 2, medium: 3, on: 3, default: 3, high: 4, xhigh: 5, max: 6, ultra: 7 }

const clean = value => String(value || '').trim().toLowerCase()

// The levels this route offers for the model, and the level it uses when the
// chat leaves effort at the provider default ('' when unknown).
function routeEffortLevels(providerId, model) {
  const adapter = resolveProviderModelAdapter(providerId, model)
  const modelId = adapter?.adapterModelId || model
  if (providerId === 'openai') {
    return { values: adapter?.openaiRuntimeSupport?.reasoningEffortOptions || [], defaultEffort: '' }
  }
  const registryModel = resolveRegistryModel(providerId, modelId)?.model || null
  if (providerId === 'anthropic') {
    const controls = (registryModel?.capabilities?.reasoning?.providerControls || []).map(clean)
    if (!controls.includes('anthropic:effort')) return { values: [], defaultEffort: '' }
    return { values: ANTHROPIC_EFFORT_LEVELS, defaultEffort: clean(registryModel?.defaultProviderOptions?.anthropic?.effort) }
  }
  if (!isCatalogEffortProvider(providerId)) return { values: [], defaultEffort: '' }
  const effortModel = resolveEffortRegistryModel(providerId, modelId, { registryModel })
  return { values: listCatalogEffortValues(providerId, effortModel), defaultEffort: readCatalogDefaultEffort(providerId, effortModel) }
}

// Summary calls gather and restate facts, so they run at the route's low level
// (the level named low, else the lowest level that still thinks), never above
// the chat's effort. An explicit compaction effort always wins. Routes with no
// effort control, or where the chat's level is unknown, keep the chat's effort.
export function resolveSummaryReasoningEffort({ providerId = '', model = '', reasoningEffort = '', chatEffort = '' } = {}) {
  const explicit = clean(reasoningEffort)
  if (explicit && explicit !== 'provider_default') return explicit
  const chat = clean(chatEffort) || 'provider_default'
  const id = clean(providerId)
  const { values, defaultEffort } = routeEffortLevels(id, String(model || '').trim())
  const thinking = values.filter(value => RANK[value] > 0)
  const target = values.includes('low') ? 'low'
    : thinking.reduce((lowest, value) => (lowest && RANK[lowest] <= RANK[value] ? lowest : value), '')
  if (!target) return chat
  const current = chat === 'provider_default' ? defaultEffort : chat
  if (!Object.hasOwn(RANK, current)) return chat
  return RANK[current] < RANK[target] ? chat : target
}
