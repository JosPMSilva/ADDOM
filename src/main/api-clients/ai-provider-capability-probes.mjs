import { recordLocalProviderAvailability } from '../moa/local-provider-availability.mjs'
import { readHiddenProviderIds } from '../moa/paused-providers.mjs'
import { recordOpenRouterLiveModels, readOpenRouterLiveSnapshot, resetOpenRouterLiveModels } from '../../common/api-clients/openrouter-live-model-cache.mjs'
import { __resetLocalContextCache, findLocalContext, readLMStudioLoadedContexts, readOllamaLoadedContexts, readOllamaModelDetails, readOllamaConfiguredContext } from './local-model-context.mjs'
import {
  PROVIDER_POLICY,
  fetchJsonWithPolicy,
} from './provider-policy.mjs'
import {
  buildStaticProviderManifest,
} from './model-registry.mjs'
import {
  normalizeOpenRouterLiveModelRow,
} from '../../common/api-clients/openrouter-live-models.mjs'
import {
  applyContextMetadataToEntry,
  canonicalizeRequestedModel,
  cloneManifestEntry,
  cloneModels,
  inferReasoning,
  isLikelyOllamaThinkingModelId,
  isOllamaCloudAliasModelId,
  normalizeModelList,
} from '../../common/api-clients/ai-provider-model-utils.mjs'
import {
  buildMergedCatalogCapabilities,
  buildOpenRouterLiveCapabilities,
  buildUnknownModelCapabilities,
  canExecuteResolvedToolSurface,
  dynamicModelCacheKey,
  mergeDynamicDiscoveredModels,
  modelCapabilityCacheKey,
  normalizeCapabilities,
  readCachedCapabilities,
  readDynamicRemoteModels,
} from './ai-provider-capability-probes-support.mjs'

const CURATED_MANIFEST = buildStaticProviderManifest()
const dynamicRemoteModelCache = new Map()
const modelCapabilityCache = new Map()
const MODEL_CAPABILITY_CACHE_TTL_MS = 10 * 60 * 1000

export { canExecuteResolvedToolSurface }

export function __resetDynamicModelCache() {
  resetOpenRouterLiveModels()
  __resetLocalContextCache()
  dynamicRemoteModelCache.clear()
  modelCapabilityCache.clear()
  localProbeSnapshots.clear()
  localProbesInFlight.clear()
}

function isAbortError(error, abortSignal = null) {
  return abortSignal?.aborted === true
    || String(error?.name || '').trim() === 'AbortError'
    || String(error?.code || '').trim() === 'ABORT_ERR'
}

function throwIfAborted(abortSignal) {
  if (!abortSignal?.aborted) return
  if (abortSignal.reason instanceof Error) throw abortSignal.reason
  const error = new Error('Capability probe aborted.')
  error.name = 'AbortError'
  throw error
}

async function resolveOpenRouterLiveCapabilities({
  apiKey = '',
  modelId = '',
  forceRefresh = false,
  abortSignal = null,
} = {}) {
  const normalizedModelId = String(modelId || '').trim()
  if (!normalizedModelId) return null

  const cachedModels = readDynamicRemoteModels(dynamicRemoteModelCache, 'openrouter', apiKey, { forceRefresh: false })
  let models = forceRefresh ? [] : cachedModels
  if (models.length === 0) {
    try {
      models = await fetchOpenRouterManifestModels({ abortSignal })
      // An empty list means the fetch or row format failed; keep the curated routes usable.
      if (Array.isArray(models) && models.length > 0) {
        recordOpenRouterLiveModels(models)
        dynamicRemoteModelCache.set(dynamicModelCacheKey('openrouter', apiKey), {
          models: cloneModels(models),
          fetchedAt: Date.now(),
        })
      }
    } catch (error) {
      if (isAbortError(error, abortSignal)) throw error
      models = cachedModels
    }
  }

  if (models.length === 0) return null
  const match = models.find((row) => String(row?.id || '').trim().toLowerCase() === normalizedModelId.toLowerCase())
  if (!match) return null
  return buildOpenRouterLiveCapabilities(normalizedModelId, match)
}

function resolveDefaultCapabilities(providerId, modelId, authMethod = 'api_key') {
  return buildMergedCatalogCapabilities(providerId, modelId, authMethod)
    || buildUnknownModelCapabilities(providerId, modelId, authMethod)
}

export function getCachedModelCapabilities(providerId, modelId, { allowExpired = false, authMethod = 'api_key' } = {}) {
  const canonical = canonicalizeRequestedModel(providerId, modelId)
  if (!canonical.providerId || !canonical.effectiveModelId) return null
  if (allowExpired) {
    const key = modelCapabilityCacheKey(canonical.providerId, canonical.effectiveModelId, authMethod)
    const cached = modelCapabilityCache.get(key)
    return cached && typeof cached === 'object' ? { ...cached } : null
  }
  return readCachedCapabilities(modelCapabilityCache, canonical.providerId, canonical.effectiveModelId, {
    forceRefresh: false,
    authMethod,
    ttlMs: MODEL_CAPABILITY_CACHE_TTL_MS,
  })
}

function writeCachedCapabilities(providerId, modelId, capabilities, { authMethod = 'api_key' } = {}) {
  const cacheKey = modelCapabilityCacheKey(providerId, modelId, authMethod)
  const normalized = normalizeCapabilities(capabilities, resolveDefaultCapabilities(providerId, modelId, authMethod))
  modelCapabilityCache.set(cacheKey, normalized)
  return normalized
}

// A live model list is read again once it is this old, so models a provider adds show up without a manual
// refresh. A failed read keeps the last list.
export const REMOTE_MODEL_LIST_TTL_MS = 60 * 60 * 1000

export async function applyDynamicRemoteModels(entry, {
  apiKey = '',
  forceRefresh = false,
  fetcher = null,
} = {}) {
  if (!entry || typeof entry !== 'object') return
  if (typeof fetcher !== 'function') return

  const providerId = String(entry.id || '').trim()
  if (!providerId) return

  const fallbackModels = normalizeModelList(entry.models)
  const cacheKey = dynamicModelCacheKey(providerId, apiKey)
  const cached = providerId === 'openrouter' ? readOpenRouterLiveSnapshot() : dynamicRemoteModelCache.get(cacheKey)

  const cachedFresh = (Date.now() - Number(cached?.fetchedAt || 0)) < REMOTE_MODEL_LIST_TTL_MS
  if (!forceRefresh && cachedFresh && Array.isArray(cached?.models) && cached.models.length > 0) {
    if (providerId === 'openrouter') recordOpenRouterLiveModels(cached.models, cached.fetchedAt)
    entry.models = mergeDynamicDiscoveredModels(
      providerId,
      cloneModels(cached.models),
      fallbackModels,
    )
    entry.modelSource = 'dynamic'
    applyContextMetadataToEntry(entry)
    return
  }

  try {
    const rawModels = await Promise.resolve(fetcher({
      providerId,
      apiKey,
      forceRefresh: !!forceRefresh,
      entry,
    }))
    const discoveredModels = normalizeModelList(Array.isArray(rawModels) ? rawModels : [])
    if (discoveredModels.length > 0) {
      const fetchedAt = Date.now()
      if (providerId === 'openrouter') recordOpenRouterLiveModels(discoveredModels, fetchedAt)
      dynamicRemoteModelCache.set(cacheKey, {
        models: cloneModels(discoveredModels),
        fetchedAt,
      })
      entry.models = mergeDynamicDiscoveredModels(
        providerId,
        discoveredModels,
        fallbackModels,
      )
      entry.modelSource = 'dynamic'
      applyContextMetadataToEntry(entry)
      return
    }
  } catch {
    // Non-fatal: keep curated fallback.
  }

  // A failed read keeps the last list the provider gave, however old.
  const retained = Array.isArray(cached?.models) && cached.models.length > 0 ? cached : null
  entry.models = retained ? mergeDynamicDiscoveredModels(providerId, retained.models, fallbackModels) : fallbackModels
  entry.modelSource = retained ? 'dynamic' : 'static'
  applyContextMetadataToEntry(entry)
}

export async function __testApplyDynamicRemoteModels(entry, options = {}) {
  await applyDynamicRemoteModels(entry, options)
}

async function fetchJson(url, init = {}) {
  return fetchJsonWithPolicy(url, init, PROVIDER_POLICY.modelFetch)
}

// Ollama and LM Studio on this machine: a refused connection means the server is not running.
async function fetchLocalJson(url, init = {}) {
  return fetchJsonWithPolicy(url, init, PROVIDER_POLICY.localProbe)
}

export async function probeOllamaModelCapabilities(modelId, { abortSignal = null } = {}) {
  const model = String(modelId || '').trim()
  if (!model) return null
  try {
    const data = await fetchLocalJson('http://localhost:11434/api/show', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: model }),
      signal: abortSignal,
    })
    recordLocalProviderAvailability('ollama', true)
    const rawCaps = Array.isArray(data?.capabilities) ? data.capabilities : []
    const caps = rawCaps.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean)
    const thinkingValues = Array.isArray(data?.thinking?.values) ? data.thinking.values : null
    const reasoningEvidence = thinkingValues ? 'provider_thinking_values' : caps.length ? 'provider_capabilities' : 'unknown'
    const reasoningEffortLevels = thinkingValues
      ? [...new Set(thinkingValues.flatMap(value => value === false ? ['none'] : value === true ? ['on'] : typeof value === 'string' ? [value] : []))] : []
    const loaded = findLocalContext(await readOllamaLoadedContexts(fetchLocalJson, abortSignal), model)
    const configured = readOllamaConfiguredContext(data)
    const context = loaded.localContextActive || !configured.contextWindowTokens ? loaded : configured
    if (!caps.length && !thinkingValues) return { ...resolveDefaultCapabilities('ollama', model), ...context,
      reasoningEvidence, reasoningEffortLevels, reasoningProbeAttempted: true, checkedAt: Date.now() }
    const supportsTools = caps.includes('tools')
    const supportsReasoning = thinkingValues ? thinkingValues.some(value => value !== false) : caps.includes('thinking')
    return {
      providerId: 'ollama',
      modelId: model,
      ...context,
      supportsTools,
      supportsVision: caps.includes('vision'),
      supportsReasoning,
      reasoningEvidence, reasoningEffortLevels, reasoningProbeAttempted: true,
      source: 'provider_probe',
      checkedAt: Date.now(),
      note: `Ollama capabilities: ${caps.join(', ')}`,
    }
  } catch (err) {
    if (isAbortError(err, abortSignal)) throw err
    const localAvailable = Number(err?.statusCode || err?.status || 0) > 0
    recordLocalProviderAvailability('ollama', localAvailable)
    if (!isOllamaCloudAliasModelId(model)) throw err
    return {
      providerId: 'ollama',
      modelId: model,
      supportsTools: false,
      supportsReasoning: isLikelyOllamaThinkingModelId(model),
      source: 'unknown',
      localAvailable,
      checkedAt: Date.now(),
      note: 'Ollama cloud alias detected via local Ollama; /api/show probe unavailable, tool support left unverified.',
    }
  }
}

export async function probeLMStudioModelCapabilities(modelId, { abortSignal = null } = {}) {
  const model = String(modelId || '').trim()
  if (!model) return null
  let data
  try {
    data = await fetchLocalJson('http://localhost:1234/v1/models', { signal: abortSignal })
    recordLocalProviderAvailability('lmstudio', true)
  } catch (error) {
    if (!isAbortError(error, abortSignal)) recordLocalProviderAvailability('lmstudio', false)
    throw error
  }
  const rows = Array.isArray(data?.data) ? data.data : []
  const match = rows.find((row) => String(row?.id || '').trim().toLowerCase() === model.toLowerCase())
  const context = findLocalContext(await readLMStudioLoadedContexts(fetchLocalJson, abortSignal), model)
  let nativeModel = null
  try {
    const native = await fetchLocalJson('http://localhost:1234/api/v1/models', { signal: abortSignal })
    nativeModel = (Array.isArray(native?.models) ? native.models : []).find((row) => row.key === model
      || row.loaded_instances?.some((instance) => instance.id === model))
  } catch (error) {
    if (isAbortError(error, abortSignal)) throw error
  }
  const allowed = nativeModel?.capabilities?.reasoning?.allowed_options
  const reasoningEffortLevels = Array.isArray(allowed)
    ? [...new Set(allowed.filter((value) => typeof value === 'string'))] : []
  if (nativeModel) return {
    providerId: 'lmstudio', modelId: model, ...context,
    supportsVision: nativeModel.capabilities?.vision === true,
    supportsTools: typeof nativeModel.capabilities?.trained_for_tool_use === 'boolean'
      ? nativeModel.capabilities.trained_for_tool_use : Array.isArray(match?.capabilities) ? match.capabilities.includes('tools') : true,
    supportsReasoning: Array.isArray(allowed) ? reasoningEffortLevels.some((level) => level !== 'off')
      : match?.capabilities?.includes('thinking') || inferReasoning('lmstudio', model),
    reasoningEffortLevels, reasoningEvidence: Array.isArray(allowed) ? 'provider_capabilities' : 'unknown',
    reasoningProbeAttempted: true, source: 'provider_probe', checkedAt: Date.now(),
  }
  if (!match || !Array.isArray(match.capabilities)) {
    return {
      providerId: 'lmstudio',
      modelId: model,
      ...context,
      supportsTools: true,
      supportsReasoning: inferReasoning('lmstudio', model),
      reasoningEvidence: 'unknown', reasoningEffortLevels: [], reasoningProbeAttempted: true,
      source: 'provider_default',
      checkedAt: Date.now(),
      note: 'LM Studio docs state all models support at least some degree of tool use, but this model did not expose a capabilities array; tool quality remains unverified.',
    }
  }
  const caps = match.capabilities.map((value) => String(value || '').trim().toLowerCase()).filter(Boolean)
  const supportsTools = caps.includes('tools')
  const supportsReasoning = caps.includes('thinking') || inferReasoning('lmstudio', model)
  return {
    providerId: 'lmstudio',
    modelId: model,
    ...context,
    supportsTools,
    supportsReasoning,
    reasoningEvidence: caps.length ? 'provider_capabilities' : 'unknown', reasoningEffortLevels: [], reasoningProbeAttempted: true,
    source: 'provider_probe',
    checkedAt: Date.now(),
    note: `LM Studio capabilities: ${caps.join(', ')}`,
  }
}

export async function resolveProviderCapabilities({
  providerId,
  apiKey = '',
  modelId,
  authMethod = 'api_key',
  forceRefresh = false,
  failOnProbeError = false,
  probeCapabilities = null,
  abortSignal = null,
} = {}) {
  void apiKey
  throwIfAborted(abortSignal)
  const canonical = canonicalizeRequestedModel(providerId, modelId)
  const provider = canonical.providerId
  const model = canonical.effectiveModelId
  const fallback = resolveDefaultCapabilities(provider, model, authMethod)
  if (!provider || !model) return fallback

  const cached = readCachedCapabilities(modelCapabilityCache, provider, model, {
    forceRefresh,
    authMethod,
    ttlMs: ['lmstudio', 'ollama'].includes(provider) ? 30000 : MODEL_CAPABILITY_CACHE_TTL_MS,
  })
  if (cached && !(cached.probeFailed === true && ['lmstudio', 'ollama'].includes(provider))) {
    if (failOnProbeError && cached.probeFailed === true) {
      throw new Error(String(cached.note || `Capability probe failed for ${provider}:${model}.`))
    }
    return cached
  }

  try {
    const probe = typeof probeCapabilities === 'function'
      ? await probeCapabilities(model, { abortSignal })
      : (
        provider === 'openrouter' && fallback.source !== 'merged_catalog'
          ? await resolveOpenRouterLiveCapabilities({
            apiKey,
            modelId: model,
            forceRefresh,
            abortSignal,
          })
          : null
      )
    return writeCachedCapabilities(provider, model, {
      ...(probe || fallback),
      authMethod,
    }, { authMethod })
  } catch (err) {
    if (isAbortError(err, abortSignal)) throw err
    if (failOnProbeError) {
      throw new Error(String(err?.message || `Capability probe failed for ${provider}:${model}.`), { cause: err })
    }
    return writeCachedCapabilities(provider, model, {
      ...fallback,
      authMethod,
      source: fallback.source,
      checkedAt: Date.now(),
      note: String(
        err?.message
        || (
          fallback.source === 'merged_catalog'
            ? 'Capability probe failed; using merged catalog capabilities.'
            : 'Capability probe failed; leaving capability state unknown.'
        )
      ),
      probeFailed: true,
    }, { authMethod })
  }
}

export function markToolsUnsupported(providerId, modelId, err = null, { authMethod = 'api_key' } = {}) {
  const canonical = canonicalizeRequestedModel(providerId, modelId)
  const fallback = resolveDefaultCapabilities(canonical.providerId, canonical.effectiveModelId, authMethod)
  const existing = readCachedCapabilities(modelCapabilityCache, canonical.providerId, canonical.effectiveModelId, {
    authMethod,
    ttlMs: MODEL_CAPABILITY_CACHE_TTL_MS,
  }) || fallback
  return writeCachedCapabilities(canonical.providerId, canonical.effectiveModelId, {
    ...existing,
    authMethod,
    supportsTools: false,
    source: 'runtime_error',
    checkedAt: Date.now(),
    note: String(err?.message || err || existing.note || 'Provider rejected tool-calling for this model.'),
  }, { authMethod })
}

function invalidateLocalCapabilityCache(providerId) {
  for (const key of modelCapabilityCache.keys()) {
    if (key.startsWith(`${providerId}::`)) modelCapabilityCache.delete(key)
  }
}

async function probeOllamaManifestEntry(entry) {
  if (!entry) return
  try {
    const data = await fetchLocalJson('http://localhost:11434/api/tags')
    const contexts = await readOllamaLoadedContexts(fetchLocalJson)
    entry.localAvailable = true
    invalidateLocalCapabilityCache('ollama')
    // A loaded model's window is the one it runs with; any other gets the window it would be served
    // with, or its last loaded one when Ollama reports none (as the per-model probe does).
    // An embedding-only model cannot answer a chat, so it is not offered as one.
    entry.models = normalizeModelList((await Promise.all((data.models || []).map(async (row) => {
      const loaded = findLocalContext(contexts, row.name)
      const { chatUnavailable, ...details } = await readOllamaModelDetails(fetchLocalJson, row.name)
      if (chatUnavailable) return null
      return { id: row.name, label: row.name, ...details, ...(loaded.localContextActive || !details.contextWindowTokens ? loaded : {}) }
    }))).filter(Boolean))
    applyContextMetadataToEntry(entry)
    entry.modelSource = 'dynamic'
    if (entry.models.length > 0) entry.defaultModel = entry.models[0].id
  } catch {
    entry.localAvailable = false
  }
  recordLocalProviderAvailability('ollama', entry.localAvailable)
}

async function probeLMStudioManifestEntry(entry) {
  if (!entry) return
  try {
    const data = await fetchLocalJson('http://localhost:1234/v1/models')
    const contexts = await readLMStudioLoadedContexts(fetchLocalJson)
    entry.localAvailable = true
    invalidateLocalCapabilityCache('lmstudio')
    entry.models = normalizeModelList((data.data || []).map((row) => ({ id: row.id, label: row.id, ...findLocalContext(contexts, row.id) })))
    applyContextMetadataToEntry(entry)
    entry.modelSource = 'dynamic'
    if (entry.models.length > 0) entry.defaultModel = entry.models[0].id
  } catch {
    entry.localAvailable = false
  }
  recordLocalProviderAvailability('lmstudio', entry.localAvailable)
}

async function fetchOpenRouterManifestModels({ abortSignal = null } = {}) {
  const data = await fetchJson('https://openrouter.ai/api/v1/models', { signal: abortSignal })
  if (!Array.isArray(data?.data)) throw new Error('Invalid OpenRouter model list.')
  const rows = data.data
  return normalizeModelList(
    rows
      .map((row) => normalizeOpenRouterLiveModelRow(row))
      .filter(Boolean),
  )
}

async function fetchOpenAIManifestModels(apiKey = '') {
  const normalizedApiKey = String(apiKey || '').trim()
  if (!normalizedApiKey) {
    throw new Error('An OpenAI API key is required to discover model eligibility.')
  }
  const data = await fetchJson('https://api.openai.com/v1/models', {
    headers: {
      authorization: `Bearer ${normalizedApiKey}`,
    },
  })
  // The ChatGPT plan answers with Codex's catalog ({models:[{slug, visibility, …}]}); its
  // selectable models are the listed ones the API route serves.
  if (Array.isArray(data?.models)) {
    return normalizeModelList(data.models
      .filter((row) => row?.visibility === 'list' && row?.supported_in_api !== false)
      .map((row) => ({ id: String(row?.slug || '').trim(), label: String(row?.display_name || row?.slug || '').trim(),
        listingSource: 'chatgpt_plan' })))
  }
  const rows = Array.isArray(data?.data) ? data.data : []
  return normalizeModelList(rows.map((row) => ({
    id: String(row?.id || '').trim(),
    label: String(row?.id || '').trim(),
  })))
}

// Local servers (Ollama, LM Studio): a recent probe answers at once and a new probe refreshes it in
// the background, so the burst of listings at startup does not wait on localhost each time. An
// older answer, the first listing, and a forced refresh wait for the probe, so a server started a
// moment ago still shows up.
const LOCAL_PROBE_REUSE_MS = 15_000
const localProbeSnapshots = new Map()
const localProbesInFlight = new Map()

const copyProbedEntry = (entry) => ({ ...entry, models: (entry.models || []).map((model) => ({ ...model })) })

function refreshLocalProbe(entry, probe) {
  if (!localProbesInFlight.has(entry.id)) {
    const fresh = copyProbedEntry(entry)
    const pending = probe(fresh)
      .then(() => {
        localProbeSnapshots.set(entry.id, { entry: fresh, probedAt: Date.now() })
        return fresh
      })
      .finally(() => localProbesInFlight.delete(entry.id))
    localProbesInFlight.set(entry.id, pending)
  }
  return localProbesInFlight.get(entry.id)
}

async function applyLocalProbe(entry, probe, { forceRefresh = false } = {}) {
  if (!entry) return
  const cached = localProbeSnapshots.get(entry.id)
  const recent = !forceRefresh && cached && (Date.now() - cached.probedAt) < LOCAL_PROBE_REUSE_MS
  const pending = refreshLocalProbe(entry, probe)
  pending.catch(() => {})
  Object.assign(entry, copyProbedEntry(recent ? cached.entry : await pending))
}

export async function getProviderManifest({ forceRefresh = false, discoverOpenRouter = false } = {}) {
  const manifest = CURATED_MANIFEST.map(cloneManifestEntry)
  const openrouterEntry = manifest.find((provider) => provider.id === 'openrouter')
  const ollamaEntry = manifest.find((provider) => provider.id === 'ollama')
  const lmstudioEntry = manifest.find((provider) => provider.id === 'lmstudio')

  await Promise.all([
    discoverOpenRouter || readOpenRouterLiveSnapshot() ? applyDynamicRemoteModels(openrouterEntry, {
      forceRefresh,
      fetcher: fetchOpenRouterManifestModels,
    }) : null,
    applyLocalProbe(ollamaEntry, probeOllamaManifestEntry, { forceRefresh }),
    readHiddenProviderIds().includes('lmstudio') ? null : applyLocalProbe(lmstudioEntry, probeLMStudioManifestEntry, { forceRefresh }),
  ])

  for (const entry of manifest) {
    applyContextMetadataToEntry(entry)
  }

  return manifest
}

export async function getProviderModels({
  providerId = '',
  apiKey = '',
  forceRefresh = false,
} = {}) {
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  if (!normalizedProviderId) return []

  const entry = CURATED_MANIFEST.find((provider) => String(provider?.id || '').trim().toLowerCase() === normalizedProviderId)
  if (!entry) return []

  const clonedEntry = cloneManifestEntry(entry)

  if (normalizedProviderId === 'openrouter') {
    await applyDynamicRemoteModels(clonedEntry, {
      forceRefresh,
      fetcher: fetchOpenRouterManifestModels,
    })
  } else if (normalizedProviderId === 'openai') {
    await applyDynamicRemoteModels(clonedEntry, {
      apiKey,
      forceRefresh,
      fetcher: () => fetchOpenAIManifestModels(apiKey),
    })
  } else if (normalizedProviderId === 'ollama') {
    await probeOllamaManifestEntry(clonedEntry)
  } else if (normalizedProviderId === 'lmstudio') {
    await probeLMStudioManifestEntry(clonedEntry)
  }

  applyContextMetadataToEntry(clonedEntry)
  return cloneModels(Array.isArray(clonedEntry.models) ? clonedEntry.models : [])
}
