import { openAIWindowTokens } from './openai-input-cap.mjs'
import {
  canonicalizeRegistryModelSelection,
  listRegistryProviders,
  listRegistryModelsForProvider,
  resolveRegistryModel,
} from './model-registry.mjs'
import { readOpenRouterLiveModel } from './openrouter-live-model-cache.mjs'

const DEFAULT_FALLBACK_LIMIT = 32_000
const MIN_PREFIX_LENGTH = 6
const VERIFIED_FALLBACK_DATE = '2026-03-06'
const REGISTERED_PROVIDER_IDS = new Set(
  listRegistryProviders()
    .map((provider) => String(provider?.id || provider?.providerId || '').trim().toLowerCase())
    .filter(Boolean),
)

function normalizeProvenance(value) {
  return String(value || '').trim().toLowerCase()
}

function normalizeModelId(value = '') {
  return String(value || '').trim()
}

function buildEstimatedPrefixCandidates(providerId = '') {
  const models = listRegistryModelsForProvider(providerId, { includeDeprecated: true })
  const candidates = []
  const seen = new Set()

  for (const model of models) {
    const limitTokens = Number.isFinite(model?.contextWindowTokens)
      ? Math.max(0, Math.round(Number(model.contextWindowTokens)))
      : null
    if (!Number.isFinite(limitTokens) || limitTokens <= 0) continue

    const maxOutputTokens = Number.isFinite(model?.maxOutputTokens)
      ? Math.max(0, Math.round(Number(model.maxOutputTokens)))
      : null
    const verifiedAt = String(model?.verifiedAt || '').trim() || VERIFIED_FALLBACK_DATE
    const prefixes = [
      normalizeModelId(model?.id),
      ...(Array.isArray(model?.aliases) ? model.aliases.map((alias) => normalizeModelId(alias)) : []),
    ]

    for (const prefix of prefixes) {
      if (!prefix || prefix.length < MIN_PREFIX_LENGTH) continue
      const normalizedPrefix = prefix.toLowerCase()
      if (seen.has(normalizedPrefix)) continue
      seen.add(normalizedPrefix)
      candidates.push({
        prefix,
        limitTokens,
        ...(Number.isFinite(maxOutputTokens) ? { maxOutputTokens } : {}),
        verifiedAt,
      })
    }
  }

  return candidates.sort((left, right) => String(right.prefix).length - String(left.prefix).length)
}

const PREFIX_LIMIT_CACHE = new Map()

function resolveEstimatedPrefixCandidates(providerId = '') {
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  if (!normalizedProviderId) return []
  if (PREFIX_LIMIT_CACHE.has(normalizedProviderId)) {
    return PREFIX_LIMIT_CACHE.get(normalizedProviderId)
  }
  const candidates = REGISTERED_PROVIDER_IDS.has(normalizedProviderId)
    ? buildEstimatedPrefixCandidates(normalizedProviderId)
    : []
  PREFIX_LIMIT_CACHE.set(normalizedProviderId, candidates)
  return candidates
}

export function deriveContextLimitPrecision(provenance = '') {
  const p = normalizeProvenance(provenance)
  if (p === 'exact') return 'exact'
  if (p === 'provider' || p === 'openrouter_live' || p === 'lmstudio_live' || p === 'ollama_live') return 'exact'
  if (p === 'openrouter_fallback' || p === 'verified_fallback') return 'verified_fallback'
  return 'estimated'
}

export function resolveModelContextLimit(providerId, modelId, options = {}) {
  const resolved = resolveDeclaredModelContextLimit(providerId, modelId, options)
  if (String(providerId || '').trim().toLowerCase() !== 'openai') return resolved
  // OpenAI's input cap for the model and route, plus the model output (openai-input-cap.mjs).
  const window = openAIWindowTokens(modelId, resolved.maxOutputTokens, options.authMethod || 'api_key')
  if (resolved.limitTokens <= window) return resolved
  return { ...resolved, limitTokens: window, source: 'openai_input_cap', provenance: 'openai_input_cap',
    note: 'OpenAI input cap for this model and route, plus the model output.' }
}

function resolveDeclaredModelContextLimit(providerId, modelId, {
  fallbackLimit = DEFAULT_FALLBACK_LIMIT,
  liveModel = null,
} = {}) {
  const provider = String(providerId ?? '').trim().toLowerCase()
  const model = String(modelId ?? '').trim()
  const modelKey = model.toLowerCase()
  const safeFallback = Number.isFinite(fallbackLimit)
    ? Math.max(8_000, Math.round(fallbackLimit))
    : DEFAULT_FALLBACK_LIMIT

  if (!provider || !model) {
    const source = 'estimated'
    return {
      limitTokens: safeFallback,
      source,
      provenance: source,
      precision: deriveContextLimitPrecision(source),
      lastVerified: null,
      note: 'Missing provider/model; using conservative fallback.',
    }
  }

  const canonicalSelection = canonicalizeRegistryModelSelection(provider, model)
  const resolvedProvider = String(canonicalSelection.providerId || provider).trim().toLowerCase()
  const resolvedModel = String(canonicalSelection.modelId || model).trim()
  if (provider === 'openrouter' && !liveModel?.openrouterLive) liveModel = readOpenRouterLiveModel(resolvedModel) || liveModel
  const localSource = `${provider}_live`
  const liveModelId = String(liveModel?.id || liveModel?.modelId || '').trim().toLowerCase()
  const liveLimit = Number(liveModel?.contextWindowTokens)
  if (['lmstudio', 'ollama'].includes(provider) && liveModelId === modelKey
    && (!liveModel?.providerId || liveModel.providerId === provider)
    && liveModel?.contextWindowSource === localSource && Number.isSafeInteger(liveLimit) && liveLimit > 0) {
    return { limitTokens: liveLimit, maxOutputTokens: Math.floor(liveLimit / 4), source: localSource,
      provenance: localSource, precision: 'exact', lastVerified: liveModel.contextWindowLastVerified || null,
      note: 'Loaded local model context window.' }
  }
  const registry = resolveRegistryModel(resolvedProvider, resolvedModel)
  const matchingOpenRouterLive = provider === 'openrouter' && [modelKey, resolvedModel.toLowerCase()].includes(liveModelId)
    && (!liveModel?.providerId || liveModel.providerId === provider)
    && (liveModel?.openrouterLive || liveModel?.source === 'openrouter_live')
  const liveOutput = matchingOpenRouterLive ? Number(liveModel.maxOutputTokens || liveModel.openrouterLive?.topProvider?.max_completion_tokens) : 0
  const maxOutput = Number.isSafeInteger(liveOutput) && liveOutput > 0 ? liveOutput : registry?.model?.maxOutputTokens
  if (matchingOpenRouterLive && Number.isInteger(liveLimit) && liveLimit > 0) {
    return {
      limitTokens: liveLimit,
      ...(Number.isFinite(maxOutput) ? { maxOutputTokens: maxOutput } : {}),
      source: 'openrouter_live', provenance: 'openrouter_live',
      precision: 'exact', lastVerified: null, note: 'Live OpenRouter route metadata.',
    }
  }
  if (Number.isFinite(registry?.model?.contextWindowTokens)) {
    const source = String(registry?.model?.contextSource || 'registry')
    return {
      limitTokens: registry.model.contextWindowTokens,
      ...(Number.isFinite(maxOutput) ? { maxOutputTokens: maxOutput } : {}),
      source,
      provenance: source,
      precision: deriveContextLimitPrecision(source),
      lastVerified: registry?.model?.verifiedAt || null,
      note: canonicalSelection.reason === 'deprecated_replacement' || registry?.isDeprecated
        ? `Curated model registry (deprecated; replacement: ${resolvedModel || registry?.replacementModelId || 'n/a'}).`
        : (canonicalSelection.changed || registry?.matchedBy === 'alias'
            ? `Curated model registry via alias -> ${registry?.canonicalModelId || resolvedModel}.`
            : 'Curated model registry.'),
    }
  }

  const resolvedModelKey = resolvedModel.toLowerCase() || modelKey
  const prefixHit = resolveEstimatedPrefixCandidates(resolvedProvider).find((entry) => (
    resolvedModelKey.startsWith(String(entry.prefix).toLowerCase())
  ))
  if (prefixHit) {
    const source = 'estimated'
    return {
      limitTokens: prefixHit.limitTokens,
      ...(Number.isFinite(prefixHit.maxOutputTokens) ? { maxOutputTokens: prefixHit.maxOutputTokens } : {}),
      source,
      provenance: source,
      precision: deriveContextLimitPrecision(source),
      lastVerified: prefixHit.verifiedAt || VERIFIED_FALLBACK_DATE,
      note: `Estimated from generated catalog family prefix (${resolvedProvider}:${prefixHit.prefix || '*'})`,
    }
  }

  const source = 'estimated'
  return {
    limitTokens: safeFallback,
    maxOutputTokens: null,
    source,
    provenance: source,
    precision: deriveContextLimitPrecision(source),
    lastVerified: VERIFIED_FALLBACK_DATE,
    note: 'Unknown custom model; using conservative fallback.',
  }
}

export function attachModelContextMetadata(providerId, model = {}, { authMethod = 'api_key' } = {}) {
  const resolved = resolveModelContextLimit(providerId, model.id, { liveModel: model, authMethod })
  return {
    ...model,
    contextWindow: resolved.limitTokens,
    // The input cap is the window this route can use, so the manifest says it everywhere.
    ...(resolved.source === 'openai_input_cap' ? { contextWindowTokens: resolved.limitTokens } : {}),
    contextWindowSource: resolved.source,
    contextWindowProvenance: resolved.provenance,
    contextWindowPrecision: resolved.precision,
    contextWindowLastVerified: resolved.lastVerified,
    ...(Number.isFinite(resolved.maxOutputTokens) ? { maxOutputTokens: resolved.maxOutputTokens } : {}),
  }
}
