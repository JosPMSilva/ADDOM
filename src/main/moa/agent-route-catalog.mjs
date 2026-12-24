import { listRegistryProviders, resolveRegistryModel } from '../../common/api-clients/model-registry.mjs'
import { resolveOpenAIModelRuntimeSupport } from '../../common/api-clients/openai-model-runtime-support.mjs'
import { resolveProviderAgentReadiness } from './provider-credential-readiness.mjs'
import { preferredDirectProviderRoute } from './agent-route-preference.mjs'
import { OPENROUTER_SUPPORTED_COMPATIBILITY_ENTRIES } from '../../common/api-clients/openrouter-compatibility-data.mjs'
import { readHiddenProviderIds } from './paused-providers.mjs'

const clean = value => String(value ?? '').trim()
const lower = value => clean(value).toLowerCase()
const isLocal = provider => ['ollama', 'lmstudio'].includes(lower(provider))
const unique = values => [...new Map(values.map(value => [lower(value), clean(value)]).filter(([key]) => key)).values()]

function providerAliases(provider) {
  return unique([provider.id, provider.name, ...(provider.aliases || []),
    ...(provider.id === 'gemini' ? ['google'] : []), ...(provider.id === 'grok' ? ['xai'] : [])])
}

function reviewedSourceModel(model, providerId = '') {
  const reviewed = providerId === 'openrouter' && OPENROUTER_SUPPORTED_COMPATIBILITY_ENTRIES.find(entry => lower(entry.routeId) === lower(model.id))
  return reviewed ? resolveRegistryModel(reviewed.sourceProviderId, reviewed.sourceModelId)?.model : null
}

function modelAliases(model, providerId = '') {
  const source = reviewedSourceModel(model, providerId)
  return unique([model.id, model.label, model.name, ...(model.aliases || []),
    model.openrouterLive?.name, model.openrouterLive?.canonicalSlug,
    source?.id, source?.label, source?.name, ...(source?.aliases || [])])
}

function reasoningLevels(providerId, model, cached, authMethod) {
  if (providerId === 'openai') {
    return resolveOpenAIModelRuntimeSupport(model.id, { authMethod }).reasoningEffortOptions || []
  }
  const explicit = cached?.reasoningEffortLevels || model.reasoningEffortLevels
  if (Array.isArray(explicit)) return unique(explicit)
  // Variant ids are presentation labels (e.g. "deep"); their provider options are the actual levels.
  const levels = (model.variants || []).flatMap(variant => Object.values(variant.providerOptions || {})
    .flatMap(options => [options.reasoningEffort, options.effort, options.thinkingConfig?.thinkingLevel]))
  return unique(levels)
}

function priceFacts(providerId, model, authMethod) {
  if (isLocal(providerId)) return { cost: 'local', pricing: null }
  const own = usdRates(model.pricing)
  // OpenRouter passes provider prices through without markup, so a reviewed route can show the direct list price.
  const rates = own || usdRates(reviewedSourceModel(model, providerId)?.pricing)
  // Plan models draw on one limit in proportion to their list price, so the same band compares them.
  if (authMethod === 'chatgpt_plan') {
    return { cost: 'included_in_plan', pricing: null, plan_limit_use: rates ? priceBand(rates) : 'unknown' }
  }
  if (!rates) return { cost: 'unknown', pricing: null }
  const { input, cached, output } = rates
  return { cost: priceBand(rates),
    pricing: { input_usd_per_million: input, ...(cached === null ? {} : { cached_input_usd_per_million: cached }),
      output_usd_per_million: output, ...(own ? {} : { basis: 'direct_provider_list_price' }) } }
}

function priceBand({ input, output }) {
  return input + output <= 2 ? 'low' : input + output <= 15 ? 'medium' : 'high'
}

function usdRates(pricing) {
  const raw = pricing || {}
  const perMillion = (rate, perToken) => Number(rate ?? (perToken == null ? NaN : Number(perToken) * 1_000_000))
  const input = perMillion(raw.inputUsdPer1M, raw.prompt)
  const output = perMillion(raw.outputUsdPer1M, raw.completion)
  if (!Number.isFinite(input) || input < 0 || !Number.isFinite(output) || output < 0) return null
  const cachedRate = perMillion(raw.cacheReadUsdPer1M, raw.input_cache_read)
  return { input, output, cached: Number.isFinite(cachedRate) && cachedRate >= 0 ? cachedRate : null }
}

function mergeProviders(providerManifest) {
  const providers = new Map(listRegistryProviders().map(provider => [provider.id, provider]))
  for (const discovered of Array.isArray(providerManifest) ? providerManifest : []) {
    const id = lower(discovered.id || discovered.providerId)
    if (!id) continue
    const prior = providers.get(id) || { id, name: id, models: [] }
    const models = new Map((isLocal(id) ? [] : prior.models || []).filter(model => !model.deprecated)
      .map(model => [lower(model.id), model]))
    for (const model of discovered.models || []) {
      if (!clean(model.id) || model.deprecated) continue
      const old = models.get(lower(model.id)) || resolveRegistryModel(id, model.id)?.model || {}
      models.set(lower(model.id), { ...old, ...model, aliases: unique([...(old.aliases || []), ...(model.aliases || [])]) })
    }
    providers.set(id, { ...prior, ...discovered, id, models: [...models.values()], discovered: true })
  }
  return providers
}

// Returns the provider:model keys the requests name, so a model hidden from new
// selection (deprecated) keeps its route for a stored role or the current chat.
function addRequestedModels(providers, requests) {
  const requested = new Set()
  for (const request of requests) {
    const requestedProvider = lower(request.providerId), requestedModel = clean(request.model)
    const id = [...providers.values()].find(provider => providerAliases(provider).some(alias => lower(alias) === requestedProvider))?.id || requestedProvider
    if (!id || !requestedModel) continue
    const provider = providers.get(id) || { id, name: id, models: [] }
    const existing = provider.models.find(model => modelAliases(model, id).some(alias => lower(alias) === lower(requestedModel)))
    if (!existing) {
      const known = resolveRegistryModel(id, requestedModel)?.model
      provider.models.push(known || { id: requestedModel, label: requestedModel,
        ...(isLocal(id) && provider.discovered ? { missingLocalModel: true } : {}) })
    }
    requested.add(`${id}:${lower(existing?.id || resolveRegistryModel(id, requestedModel)?.model?.id || requestedModel)}`)
    providers.set(id, provider)
  }
  return requested
}

/** A synchronous, credential-free snapshot. The caller supplies already-discovered dynamic models. */
export function buildAgentRouteCatalog({
  moaRoles = [], getApiKey = null, getCachedCapabilities = null, resolveReadiness = null,
  requireConfiguredApiKey = true, providerManifest = null,
  providerRuntimeSettings = {}, currentProviderId = '', currentModel = '',
  hiddenProviderIds = null,
} = {}) {
  const providers = mergeProviders(providerManifest)
  const requested = addRequestedModels(providers, [...(Array.isArray(moaRoles) ? moaRoles : []), { providerId: currentProviderId, model: currentModel }])
  // Paused providers are never offered as agent routes.
  for (const providerId of readHiddenProviderIds(hiddenProviderIds)) providers.delete(providerId)
  const routes = []
  for (const provider of providers.values()) {
    for (const model of provider.models || []) {
      if (model.deprecated && !requested.has(`${provider.id}:${lower(model.id)}`)) continue
      const options = { requireConfiguredApiKey, getApiKey, getCachedCapabilities, hiddenProviderIds }
      const role = { providerId: provider.id, model: model.id }
      const readiness = typeof resolveReadiness === 'function'
        ? resolveReadiness(role, options)
        : resolveProviderAgentReadiness(provider.id, { ...options, model: model.id })
      const authMethod = clean(readiness?.authMethod) || 'api_key'
      let cached = null
      try { cached = getCachedCapabilities?.(provider.id, model.id, { authMethod }) || null } catch { /* Runtime negotiation remains authoritative. */ }
      const tools = cached?.supportsTools ?? model.supportsTools ?? model.capabilities?.toolCall?.supported
        ?? model.openrouterInferredCapabilities?.supportsTools ?? null
      let reason = readiness?.ready === true ? '' : clean(readiness?.code || readiness?.blockedReason || readiness?.canonicalErrorClass) || 'provider_not_ready'
      if (provider.localAvailable === false && isLocal(provider.id)) reason = 'local_provider_unavailable'
      else if (model.missingLocalModel) reason = 'local_model_unavailable'
      // The provider's own listing (the ChatGPT plan's, or the API key's) left this model out.
      else if (model.selectable === false) reason = 'model_not_listed'
      else if (!reason && tools === false) reason = 'delegated_model_tools_unavailable'
      const settings = providerRuntimeSettings?.[provider.id] || {}
      const hostedTools = Array.isArray(settings.enabledHostedTools) ? settings.enabledHostedTools : []
      const aliases = modelAliases(model, provider.id)
      routes.push({
        provider_id: provider.id, provider_name: clean(provider.name) || provider.id,
        provider_aliases: providerAliases(provider),
        model_id: clean(model.id), name: clean(model.openrouterLive?.name || model.label || model.name || model.id), aliases,
        status: reason ? 'unavailable' : 'ready', readiness_reason: reason,
        auth_method: authMethod,
        reasoning_levels: reasoningLevels(provider.id, model, cached, authMethod),
        // false only when the catalog or a capability probe states the model does not reason.
        reasoning_supported: (cached?.supportsReasoning === false && (!isLocal(provider.id)
          || (cached.source === 'provider_probe' && cached.reasoningEvidence !== 'unknown'))) || model.reasoning === false
          || model.capabilities?.reasoning?.supported === false ? false : null,
        tools, vision: cached?.supportsVision ?? model.vision ?? model.capabilities?.inputModalities?.includes('image') ?? null,
        web: model.web ?? (settings.hostedToolsEnabled === true && hostedTools.some(tool => ['web_search', 'web_search_preview'].includes(lower(tool)))),
        context: Number(cached?.contextWindowTokens || model.contextWindowTokens || model.limits?.context || model.openrouterLive?.contextLength || 0) || null,
        ...priceFacts(provider.id, model, authMethod), local: isLocal(provider.id),
        ...(clean(model.releaseDate) ? { release_date: clean(model.releaseDate) } : {}),
        is_current: providerAliases(provider).some(alias => lower(alias) === lower(currentProviderId))
          && aliases.some(alias => lower(alias) === lower(currentModel)),
      })
    }
  }
  for (const route of routes) {
    const preferred = preferredDirectProviderRoute(route, routes)
    if (preferred) route.preferred_route = { provider_id: preferred.provider_id, model_id: preferred.model_id,
      auth_method: preferred.auth_method }
  }
  return routes.sort((left, right) => Number(Boolean(left.preferred_route)) - Number(Boolean(right.preferred_route))
    || left.provider_id.localeCompare(right.provider_id) || left.model_id.localeCompare(right.model_id))
}

/** Resolve explicit route names without silently changing an unknown or unavailable selection. */
export function resolveAgentCatalogRoute(routes = [], request = {}) {
  const provider = lower(request.providerId || request.provider_id)
  const model = lower(request.modelId || request.model_id || request.model)
  let candidates = routes.filter(route => !provider || unique([route.provider_id, route.provider_name, ...(route.provider_aliases || [])])
    .some(alias => lower(alias) === provider))
  if (model) {
    const exact = candidates.filter(route => lower(route.model_id) === model)
    candidates = exact.length ? exact : candidates.filter(route => unique([route.model_id, route.name, ...(route.aliases || [])])
      .some(alias => lower(alias) === model))
    if (!provider) candidates = candidates.filter(route => !preferredDirectProviderRoute(route, candidates))
  } else {
    const ready = candidates.filter(route => route.status === 'ready')
    const pool = ready.length ? ready : provider ? candidates : []
    const current = pool.filter(route => route.is_current)
    candidates = current.length ? current : pool.slice(0, 1)
  }
  if (!candidates.length) return { route: null, reason: model || provider ? 'unknown_route' : 'no_ready_routes' }
  if (candidates.length > 1) {
    const current = candidates.filter(route => route.is_current && route.status === 'ready')
    if (current.length !== 1) return { route: null, reason: 'ambiguous_route' }
    candidates = current
  }
  const route = candidates[0]
  return { route, reason: route.status === 'ready' ? '' : 'route_unavailable' }
}
