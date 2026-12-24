// Reads a Windows-portable export of the models.dev repository.
//
// models.dev model files use schema 2 (`schema = 2`, since 2026-10-19). ADDOM's
// catalog generator reads the flat v1 model shape that models.dev publishes in
// its v1 API, so this loader translates every file the way upstream's own
// reader does (packages/core/src/translate.ts and generate.ts in
// https://github.com/anomalyco/models.dev), keeping only the fields ADDOM uses.
// TOML is parsed with smol-toml (TOML 1.0; README of 1.9.1, read 2026-12-12):
// integers come back as numbers; tables are null-prototype objects (seen live).

import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { parse as parseToml } from 'smol-toml'

function trimString(value = '') {
  return String(value || '').trim()
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function withoutUndefined(value = {}) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined))
}

export const MODELS_DEV_PROVIDER_ID_MAP = Object.freeze({
  google: 'gemini',
  moonshotai: 'moonshot',
  xai: 'grok',
})

export function mapModelsDevProviderId(upstreamProviderId = '') {
  const normalized = trimString(upstreamProviderId).toLowerCase()
  return MODELS_DEV_PROVIDER_ID_MAP[normalized] || normalized
}

// Upstream file names may hold characters Windows forbids (model ids such as
// `deepseek/deepseek-r1:free`). The export writes each one as `__<code>__`;
// the loader turns them back so ids and source paths match upstream.
const WINDOWS_INVALID_NAME_CHARS = /[<>:"\\|?*]/g
const PORTABLE_ESCAPE = /__(60|62|58|34|92|124|63|42)__/g

export function toPortablePathSegment(segment = '') {
  return String(segment).replace(WINDOWS_INVALID_NAME_CHARS, (char) => `__${char.charCodeAt(0)}__`)
}

export function fromPortablePathSegment(segment = '') {
  return String(segment).replace(PORTABLE_ESCAPE, (_match, code) => String.fromCharCode(Number(code)))
}

export function parsePortableToml(contents = '') {
  return parseToml(String(contents || ''))
}

export async function readPortableTomlFile(filePath) {
  return parsePortableToml(await readFile(filePath, 'utf8'))
}

async function pathExists(target) {
  try {
    await access(target)
    return true
  } catch {
    return false
  }
}

// --- schema 2 -> v1 translation (upstream translate.ts) ---------------------

export function toV1Modality(modality = '') {
  if (modality === 'application/pdf') return 'pdf'
  if (['decision', 'embedding', 'reranking'].includes(modality)) return 'text'
  const base = String(modality).split('/')[0]
  if (['text', 'image', 'audio', 'video'].includes(base)) return base
  throw new Error(`No v1 modality for "${modality}"`)
}

function toV1Modalities(modalities = []) {
  return [...new Set((Array.isArray(modalities) ? modalities : []).map(toV1Modality))]
}

function translateLimit(limit) {
  if (!isRecord(limit)) return undefined
  return withoutUndefined({ context: limit.context, input: limit.input, output: limit.output })
}

function translateModalities(modalities) {
  if (!isRecord(modalities)) return { modalities: undefined, attachment: undefined }
  const input = toV1Modalities(modalities.input)
  return {
    modalities: { input, output: toV1Modalities(modalities.output) },
    attachment: input.some((modality) => modality !== 'text'),
  }
}

function assertSchemaV2(toml, filePath) {
  if (toml?.schema !== 2) {
    throw new Error(`models.dev model file is not schema 2: ${filePath}`)
  }
}

// A lab model (`models/<lab>/<model>.toml`) as the v1 fields a provider model
// inherits through `base_model`. Benchmarks, license, links and weights are not
// inherited upstream, so they are left out here.
export function labModelToV1(toml = {}, filePath = '') {
  assertSchemaV2(toml, filePath)
  const capabilities = isRecord(toml.capabilities) ? toml.capabilities : {}
  const { modalities, attachment } = translateModalities(toml.modalities)
  return withoutUndefined({
    type: toml.type,
    name: toml.name,
    family: toml.family,
    attachment,
    reasoning: capabilities.reasoning?.supported,
    tool_call: capabilities.tools?.supported,
    knowledge: toml.knowledge,
    release_date: toml.release_date,
    last_updated: toml.last_updated ?? toml.release_date,
    modalities,
    open_weights: toml.open_weights,
    limit: translateLimit(toml.limit),
  })
}

function firstPrice(write) {
  return isRecord(write) ? Object.values(write)[0] : write
}

function cacheWrite(cache) {
  if (!isRecord(cache)) return undefined
  return firstPrice(cache.write) ?? firstPrice(cache.explicit?.write)
}

function isContextOnlyCondition(override) {
  return Object.keys(override?.when || {}).every((key) => key === 'context')
}

// v1 prices are per text token and vary only by context size. Media-only,
// per-character, service-tier and region prices have no v1 form.
export function costV2ToV1(cost) {
  if (!isRecord(cost)) return undefined
  const input = cost.text?.input
  const output = cost.text?.output
  if (input === undefined && output === undefined) return undefined
  const perToken = (unit) => unit === undefined || unit === 'token'
  if (output === undefined || !perToken(input?.unit) || !perToken(output.unit)) return undefined
  if (input === undefined) throw new Error('v1 cost needs text input and output prices')

  const contextTiers = new Map()
  const tier = (when) => {
    const keys = Object.keys(when)
    const context = keys.length === 1 ? when.context : undefined
    const size = context?.gt ?? context?.gte
    if (typeof size !== 'number') {
      throw new Error(`v1 cost tiers only support { context: { gt | gte } }, got ${JSON.stringify(when)}`)
    }
    // v1 loses the distinction. Keep it for ADDOM's inclusive token bounds.
    const inclusive = context.gt === undefined
    const minimum = inclusive ? size : size + 1
    let entry = contextTiers.get(minimum)
    if (entry === undefined) {
      entry = { tier: { type: 'context', size, ...(inclusive ? { inclusive } : {}) }, input: input.price, output: output.price }
      contextTiers.set(minimum, entry)
    }
    return entry
  }
  for (const override of (input.overrides ?? []).filter(isContextOnlyCondition)) {
    Object.assign(tier(override.when), withoutUndefined({
      input: override.price,
      cache_read: override.cache?.read,
      cache_write: cacheWrite(override.cache),
    }))
  }
  for (const override of (output.overrides ?? []).filter(isContextOnlyCondition)) {
    Object.assign(tier(override.when), withoutUndefined({
      output: override.price,
      reasoning: override.reasoning,
    }))
  }

  const tiers = [...contextTiers.values()]
  return withoutUndefined({
    input: input.price,
    output: output.price,
    reasoning: output.reasoning,
    cache_read: input.cache?.read,
    cache_write: cacheWrite(input.cache),
    input_audio: perToken(cost.audio?.input?.unit) ? cost.audio?.input?.price : undefined,
    output_audio: perToken(cost.audio?.output?.unit) ? cost.audio?.output?.price : undefined,
    tiers: tiers.length > 0 ? tiers : undefined,
  })
}

// v1 carries one API per model: the first `[api.<protocol>]` table. Its
// reasoning field requirement becomes v1 `interleaved`.
function translateInterleaved(api) {
  const first = Object.values(isRecord(api) ? api : {})[0]
  if (!isRecord(first)) return undefined
  const field = first.compatibility?.reasoning_field
  return field !== undefined ? { field } : first.legacy_interleaved
}

// A provider model (`providers/<p>/models/<model>.toml`) as v1 fields, before
// its `base_model` is applied.
export function providerModelToV1(toml = {}, filePath = '') {
  assertSchemaV2(toml, filePath)
  const capabilities = isRecord(toml.capabilities) ? toml.capabilities : {}
  const { modalities, attachment } = translateModalities(toml.modalities)
  return withoutUndefined({
    base_model: toml.base_model,
    base_model_omit: toml.base_model_omit,
    type: toml.type,
    name: toml.name,
    family: toml.family,
    attachment,
    reasoning: capabilities.reasoning?.supported,
    tool_call: capabilities.tools?.supported,
    structured_output: capabilities.structured_output,
    knowledge: toml.knowledge,
    release_date: toml.release_date,
    last_updated: toml.last_updated ?? toml.release_date,
    modalities,
    open_weights: toml.open_weights,
    limit: translateLimit(toml.limit),
    status: toml.status,
    cost: costV2ToV1(toml.cost),
    interleaved: translateInterleaved(toml.api),
  })
}

// --- base_model inheritance (upstream generate.ts) ---------------------------

// Objects merge key by key; arrays and scalars from the override replace the base.
export function mergeModelFields(baseValue, overrideValue) {
  if (!isRecord(baseValue) || !isRecord(overrideValue)) return overrideValue
  const merged = { ...baseValue }
  for (const [key, value] of Object.entries(overrideValue)) {
    merged[key] = key in merged ? mergeModelFields(merged[key], value) : value
  }
  return merged
}

// Removes each dotted path, then any parent object the removal left empty.
export function omitModelFields(target, fieldPaths = []) {
  for (const fieldPath of fieldPaths) {
    const parts = String(fieldPath).split('.')
    const parents = []
    let current = target
    let reachable = true
    for (const part of parts.slice(0, -1)) {
      if (!isRecord(current[part])) {
        reachable = false
        break
      }
      parents.push({ value: current, key: part })
      current = current[part]
    }
    const last = parts.at(-1)
    if (!reachable || last === undefined || !(last in current)) continue
    delete current[last]
    for (let index = parents.length - 1; index >= 0; index -= 1) {
      const parent = parents[index]
      const value = parent.value[parent.key]
      if (!isRecord(value) || Object.keys(value).length > 0) break
      delete parent.value[parent.key]
    }
  }
  return target
}

function withoutPriceKey(cost, key) {
  if (!isRecord(cost)) return cost
  const rest = { ...cost }
  delete rest[key]
  if (Array.isArray(rest.tiers)) rest.tiers = rest.tiers.map((tier) => withoutPriceKey(tier, key))
  return rest
}

// v1 has no reasoning price on a model that does not reason.
function withoutReasoningCostWhenNotReasoning(model) {
  if (model.reasoning !== false || model.cost === undefined) return model
  return { ...model, cost: withoutPriceKey(model.cost, 'reasoning') }
}

export function resolveBaseModel(providerModel, baseModel, baseModelId = '') {
  if (!baseModel) throw new Error(`Unable to resolve base_model: ${baseModelId}`)
  const overrides = { ...providerModel }
  const omit = overrides.base_model_omit
  delete overrides.base_model
  delete overrides.base_model_omit
  const merged = structuredClone(mergeModelFields(baseModel, overrides))
  omitModelFields(merged, Array.isArray(omit) ? omit : [])
  return merged
}

// --- portable tree reader ----------------------------------------------------

export const CURATED_PROVIDER_ORDER = Object.freeze([
  'openai',
  'anthropic',
  'google',
  'moonshotai',
  'xai',
  'groq',
  'mistral',
  'deepseek',
  'perplexity',
  'openrouter',
])

export async function listCuratedModelsDevProviders(vendorRoot) {
  const entries = await readdir(vendorRoot, { withFileTypes: true })
  const available = new Set(entries.filter(entry => entry.isDirectory()).map(entry => entry.name))
  return CURATED_PROVIDER_ORDER.filter(id => available.has(id))
}

async function listPortableModelFiles(currentPath) {
  const entries = await readdir(currentPath, { withFileTypes: true })
  const files = []
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const nextPath = path.join(currentPath, entry.name)
    if (entry.isDirectory()) {
      files.push(...await listPortableModelFiles(nextPath))
      continue
    }
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.toml')) files.push(nextPath)
  }
  return files
}

function relativeModelId(modelsPath, filePath) {
  return path.relative(modelsPath, filePath)
    .split(path.sep)
    .map(fromPortablePathSegment)
    .join('/')
    .replace(/\.toml$/i, '')
}

async function readLabModel(labModelsRoot, modelId, labModelCache) {
  const filePath = path.join(labModelsRoot, ...modelId.split('/').map(toPortablePathSegment)) + '.toml'
  if (!labModelCache.has(filePath)) {
    if (!await pathExists(filePath)) return null
    labModelCache.set(filePath, await readPortableTomlFile(filePath))
  }
  return labModelCache.get(filePath)
}

// Loads one provider directory as v1 data. A provider.toml with `[v1_alias]`
// has no models of its own (upstream serves another provider's models under
// its id); it is returned with `v1Alias` set and no models.
export async function loadPortableModelsDevProvider(vendorRoot, upstreamProviderId) {
  const providerPath = path.join(vendorRoot, upstreamProviderId)
  const providerFile = path.join(providerPath, 'provider.toml')
  // `opencodeai` (the OpenCode package of the default API) is v2-only upstream.
  const providerToml = { ...await readPortableTomlFile(providerFile) }
  const v1Alias = providerToml.v1_alias
  delete providerToml.v1_alias
  delete providerToml.opencodeai
  const modelsPath = path.join(providerPath, 'models')
  const labModelsRoot = path.resolve(vendorRoot, '..', 'models')
  const base = {
    upstreamProviderId,
    providerId: mapModelsDevProviderId(upstreamProviderId),
    sourcePath: providerPath,
    provider: { ...providerToml, __sourceFile: providerFile },
  }

  if (v1Alias !== undefined) {
    return { ...base, v1Alias: trimString(v1Alias?.provider), models: [] }
  }
  if (!await pathExists(modelsPath)) {
    throw new Error(`models.dev provider "${upstreamProviderId}" has no models directory`)
  }

  const models = []
  const skippedChatIds = []
  const labModelCache = new Map()
  for (const filePath of await listPortableModelFiles(modelsPath)) {
    const toml = await readPortableTomlFile(filePath)
    const id = relativeModelId(modelsPath, filePath)
    const lab = toml.base_model && (toml.v2_only !== true || !toml.type)
      ? await readLabModel(labModelsRoot, toml.base_model, labModelCache)
      : null
    if (toml.v2_only === true) {
      // Upstream defaults to chat. Inspect only the type, since other v2 fields
      // (including modalities and costs) may have no v1 representation.
      if ((toml.type ?? lab?.type ?? 'chat') === 'chat') skippedChatIds.push(id)
      continue
    }
    let model = providerModelToV1(toml, filePath)
    if (model.base_model !== undefined) {
      model = resolveBaseModel(model, lab && labModelToV1(lab, model.base_model), model.base_model)
    }
    // models.dev's default v1 view leaves decision models out (packages/core/src/filter.ts).
    if (model.type === 'decision') continue
    models.push({
      id,
      ...withoutReasoningCostWhenNotReasoning(model),
      __sourceFile: filePath,
    })
  }

  return { ...base, models, skippedChatIds }
}
