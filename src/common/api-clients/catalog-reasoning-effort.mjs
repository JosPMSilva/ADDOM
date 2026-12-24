// Effort values each provider documents for these routes, and the SDK option
// each one sets. A model's own catalog values narrow the list further.
// Shared by the request transform and the composer's effort control.
const CATALOG_EFFORT_ROUTES = {
  ollama: {
    key: 'openaiCompatible',
    values: ['none', 'on', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
    build: (effort) => ({ reasoningEffort: effort === 'on' ? 'high' : effort }),
  },
  lmstudio: {
    key: 'openaiCompatible',
    values: ['off', 'on', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
    build: (effort) => ({ reasoningEffort: effort }),
  },
  mistral: {
    key: 'mistral',
    control: 'mistral:reasoningeffort',
    values: ['none', 'high'],
    read: (options) => options?.reasoningEffort,
    build: (effort) => ({ reasoningEffort: effort }),
    modelRoutes: {
      // Mistral's reasoning guide (2026-12-12): Large 4 always reasons, takes low, medium and high,
      // and rejects none. The Mistral SDK (4.0.73) accepts none, low, high and max, so medium waits.
      'mistral-large-4-0': {
        key: 'mistral',
        control: 'mistral:reasoningeffort',
        values: ['low', 'high'],
        read: (options) => options?.reasoningEffort,
        build: (effort) => ({ reasoningEffort: effort }),
      },
    },
  },
  openrouter: {
    key: 'openrouter',
    control: 'openrouter:reasoning.effort',
    values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
    read: (options) => options?.reasoning?.effort,
    build: (effort) => ({ reasoning: { effort } }),
  },
  deepseek: {
    key: 'deepseek',
    control: 'deepseek:reasoningeffort',
    values: ['none', 'low', 'high', 'max'],
    read: (options) => options?.reasoningEffort,
    // On the OpenAI-format wire thinking.type turns thinking off;
    // reasoning_effort takes low, high and max only.
    build: (effort) => effort === 'none'
      ? { reasoningEffort: undefined, thinking: { type: 'disabled' } }
      : { reasoningEffort: effort, thinking: { type: 'enabled' } },
  },
  moonshot: {
    key: 'moonshot',
    control: 'moonshot:reasoningeffort',
    values: ['low', 'high', 'max'],
    read: (options) => options?.reasoningEffort,
    build: (effort) => ({ reasoningEffort: effort }),
  },
  gemini: {
    key: 'google',
    control: 'google:thinkingconfig.thinkinglevel',
    // Gemini 4 thinking levels (Google's thinking guide, 2026-12-20); each model lists its own.
    values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    read: (options) => options?.thinkingConfig?.thinkingLevel,
    build: (effort) => ({ thinkingConfig: { thinkingLevel: effort } }),
  },
  grok: {
    key: 'xai',
    control: 'xai:reasoningeffort',
    // Responses reasoning.effort; other levels wait until each model is checked live.
    values: ['low', 'high'],
    read: (options) => options?.reasoningEffort,
    build: (effort) => ({ reasoningEffort: effort }),
    modelRoutes: {
      // The xAI SDK documents low, medium, high and xhigh for Grok 4.6.
      'grok-4.6': {
        key: 'xai',
        control: 'xai:reasoningeffort',
        values: ['low', 'medium', 'high', 'xhigh'],
        read: (options) => options?.reasoningEffort,
        build: (effort) => ({ reasoningEffort: effort }),
      },
    },
  },
  groq: {
    key: 'groq',
    control: 'groq:reasoningeffort',
    values: ['none', 'default', 'low', 'medium', 'high'],
    read: (options) => options?.reasoningEffort,
    build: (effort) => ({ reasoningEffort: effort }),
  },
}

const trim = (value) => String(value || '').trim()

export const CATALOG_EFFORT_PROVIDER_IDS = Object.freeze(Object.keys(CATALOG_EFFORT_ROUTES))

const ALL_CATALOG_EFFORT_VALUES = new Set(Object.values(CATALOG_EFFORT_ROUTES)
  .flatMap((route) => [route, ...Object.values(route.modelRoutes || {})]).flatMap((route) => route.values))

function resolveEffortRoute(providerId, model) {
  const route = CATALOG_EFFORT_ROUTES[trim(providerId).toLowerCase()]
  return route?.modelRoutes?.[model?.id] || route
}

export function isCatalogEffortProvider(providerId = '') {
  return Object.hasOwn(CATALOG_EFFORT_ROUTES, trim(providerId).toLowerCase())
}

// A stored effort for a catalog route: a value some route documents, or provider_default.
export function normalizeCatalogReasoningEffort(value = '', { providerId = '' } = {}) {
  const effort = trim(value).toLowerCase()
  if (['ollama', 'lmstudio'].includes(providerId) && /^[a-z][a-z0-9_-]{0,63}$/.test(effort)) return effort
  return ALL_CATALOG_EFFORT_VALUES.has(effort) ? effort : 'provider_default'
}

// The effort values this model offers on its route, in the route's order; empty when it has none.
export function listCatalogEffortValues(providerId = '', registryModel = null) {
  const route = resolveEffortRoute(providerId, registryModel)
  if (!route || !registryModel) return []
  if (['ollama', 'lmstudio'].includes(trim(providerId).toLowerCase())) {
    const confirmed = ['provider_thinking_values', 'provider_capabilities'].includes(registryModel.reasoningEvidence)
      && registryModel.probeFailed !== true
    if (!confirmed) return []
    const discovered = (registryModel.reasoningEffortLevels || []).filter((value) =>
      typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(value) && value !== 'provider_default')
    return [...new Set([...route.values.filter((value) => discovered.includes(value)), ...discovered])]
  }
  if (trim(providerId).toLowerCase() === 'openrouter' && registryModel.openrouterLive) {
    // A generic reasoning flag does not identify the model's accepted levels.
    const efforts = registryModel.openrouterLive.reasoning?.supported_efforts
    return route.values.filter((value) => Array.isArray(efforts) && efforts.includes(value))
  }
  const controls = Array.isArray(registryModel?.capabilities?.reasoning?.providerControls)
    ? registryModel.capabilities.reasoning.providerControls.map((entry) => trim(entry).toLowerCase())
    : []
  if (!controls.includes(route.control) || route.skipModels?.includes(registryModel?.id)) return []
  const sources = [
    registryModel?.defaultProviderOptions,
    ...(Array.isArray(registryModel?.variants) ? registryModel.variants.map((variant) => variant?.providerOptions) : []),
  ]
  const offered = new Set(sources.map((options) => trim(route.read(options?.[route.key])).toLowerCase()))
  return route.values.filter((value) => offered.has(value))
}

// The effort the catalog sends when none is chosen; empty when unknown.
export function readCatalogDefaultEffort(providerId = '', registryModel = null) {
  const route = resolveEffortRoute(providerId, registryModel)
  if (!route?.read || !registryModel) return ''
  return trim(route.read(registryModel.defaultProviderOptions?.[route.key])).toLowerCase()
}

// The chosen effort for a catalog route: the options to send, or the value
// that cannot be sent. provider_default and an empty value keep the catalog.
export function resolveCatalogReasoningEffort({ providerId = '', runtimeSettings = null, registryModel = null } = {}) {
  const id = trim(providerId).toLowerCase()
  const route = resolveEffortRoute(id, registryModel)
  const effort = trim(runtimeSettings?.reasoningEffort).toLowerCase()
  if (!route || !effort || effort === 'provider_default') return null
  const supported = listCatalogEffortValues(id, registryModel)
  return supported.includes(effort)
    ? { effort, options: { [route.key]: route.build(effort) } }
    : { effort, unsupported: true, supported }
}
