import { OPENROUTER_SUPPORTED_COMPATIBILITY_ENTRIES } from './openrouter-compatibility-data.mjs'
import {
  ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
  ANTHROPIC_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  ANTHROPIC_ADAPTIVE_REASONING_VARIANTS,
} from './model-registry-anthropic-reasoning-data.mjs'
import * as PROVIDER_REFRESH from './model-registry-provider-refresh-data.mjs'

const OPENROUTER_VERIFIED_AT = '2026-09-23'
const TERMS_VERSION = '2026-02-28'
const MISTRAL_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: ['mistral:reasoningEffort'],
})
// Leave the default to the provider; both explicit settings are documented.
const MISTRAL_REASONING_VARIANTS = Object.freeze(['none', 'high'].map((effort) => ({
  id: effort,
  label: effort,
  providerOptions: { mistral: { reasoningEffort: effort } },
})))
// Large 4 always reasons; it leaves out none (Mistral's reasoning guide, 2026-12-12).
const MISTRAL_LARGE_4_REASONING_VARIANTS = Object.freeze(['low', 'high'].map((effort) => ({
  id: effort,
  label: effort,
  providerOptions: { mistral: { reasoningEffort: effort } },
})))
const { DELEGATION_CAPABILITY, OPENAI_FAST_PROCESSING_CAPABILITY } = PROVIDER_REFRESH
const PERPLEXITY_SEARCH_RUNTIME = Object.freeze({
  supported: true,
  family: 'perplexity_search',
  surfaces: ['search'],
  mode: 'provider_owned_runtime',
  notes: 'Perplexity search is provider-owned response grounding with citations, not an executable provider tool bundle.',
})
const PERPLEXITY_RESEARCH_RUNTIME = Object.freeze({
  supported: true,
  family: 'perplexity_research',
  surfaces: ['research'],
  mode: 'provider_owned_runtime',
  notes: 'Perplexity deep research is provider-owned runtime behavior, not an executable provider tool bundle.',
})
const GOOGLE_THINKING_LEVEL_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: [
    'google:thinkingConfig.includeThoughts',
    'google:thinkingConfig.thinkingLevel',
  ],
  notes: 'Gemini 4 reasoning uses provider-supported thinking levels.',
})
function googleThinkingLevelOptions(thinkingLevel) {
  return {
    google: {
      thinkingConfig: {
        includeThoughts: true,
        thinkingLevel,
      },
    },
  }
}
function googleThinkingLevelVariants(levels, defaultLevel) {
  return Object.freeze(levels.map((level) => ({
    id: level,
    label: level.charAt(0).toUpperCase() + level.slice(1),
    ...(level === defaultLevel ? { default: true } : {}),
    providerOptions: googleThinkingLevelOptions(level),
  })))
}
// Gemini 4 thinking levels and defaults, from Google's thinking guide (read 2026-12-20).
// https://aistudio.google.com/docs/thinking
const GOOGLE_GEMINI_4_REASONING_VARIANTS = googleThinkingLevelVariants(['low', 'medium', 'high'], 'medium')
const GOOGLE_GEMINI_4_XHIGH_REASONING_VARIANTS = googleThinkingLevelVariants(['low', 'medium', 'high', 'xhigh'], 'high')
const GOOGLE_GEMINI_HELIUM_REASONING_VARIANTS = googleThinkingLevelVariants(['minimal', 'low', 'medium', 'high', 'xhigh'], 'high')
// ADDOM streams up to the default synchronous limit of 65,536 tokens.
// Carbon's 32,768 cap applies to non-streaming calls. Read 2026-12-12 and 2026-12-20.
// https://aistudio.google.com/docs/models/gemini-4-carbon
// https://aistudio.google.com/docs/models/gemini-helium
// https://aistudio.google.com/docs/thinking
function gemini4Model(id, label, pricing, { xhigh = false, minimal = false, extra = {} } = {}) {
  const { capabilities: extraCapabilities, ...rest } = extra
  const variants = minimal
    ? GOOGLE_GEMINI_HELIUM_REASONING_VARIANTS
    : (xhigh ? GOOGLE_GEMINI_4_XHIGH_REASONING_VARIANTS : GOOGLE_GEMINI_4_REASONING_VARIANTS)
  const defaultLevel = (xhigh || minimal) ? 'high' : 'medium'
  return model(id, label, 'Gemini 4', {
    authoritativeFields: ['pricing', 'limits'],
    pricing, vision: true, supportsPdf: true, contextWindowTokens: 1_048_576, maxOutputTokens: 65_536,
    defaultProviderOptions: googleThinkingLevelOptions(defaultLevel),
    variants,
    ...rest,
    capabilities: {
      reasoning: GOOGLE_THINKING_LEVEL_CAPABILITY,
      toolCall: { supported: true },
      attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
      delegation: DELEGATION_CAPABILITY,
      ...extraCapabilities,
    },
  })
}
const XAI_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: ['xai:reasoningEffort'],
  notes: 'Curated Grok reasoning variants map to xAI reasoning-effort provider options.',
})
const XAI_REASONING_DEFAULT_PROVIDER_OPTIONS = Object.freeze({
  xai: {
    reasoningEffort: 'high',
  },
})
const XAI_REASONING_VARIANTS = Object.freeze([
  {
    id: 'deep',
    label: 'Deep',
    default: true,
    providerOptions: {
      xai: {
        reasoningEffort: 'high',
      },
    },
  },
  {
    id: 'fast',
    label: 'Fast',
    providerOptions: {
      xai: {
        reasoningEffort: 'low',
      },
    },
  },
])
const GROQ_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: ['groq:reasoningEffort'],
  notes: 'Curated Groq reasoning models expose selectable reasoning effort through Groq provider options.',
})
const GROQ_REASONING_DEFAULT_PROVIDER_OPTIONS = Object.freeze({
  groq: {
    reasoningEffort: 'medium',
  },
})
const GROQ_REASONING_VARIANTS = Object.freeze([
  {
    id: 'balanced',
    label: 'Balanced',
    default: true,
    providerOptions: {
      groq: {
        reasoningEffort: 'medium',
      },
    },
  },
  {
    id: 'deep',
    label: 'Deep',
    providerOptions: {
      groq: {
        reasoningEffort: 'high',
      },
    },
  },
  {
    id: 'fast',
    label: 'Fast',
    providerOptions: {
      groq: {
        reasoningEffort: 'low',
      },
    },
  },
])
const GROQ_QWEN_REASONING_DEFAULT_PROVIDER_OPTIONS = Object.freeze({
  groq: { reasoningEffort: 'default' },
})
const GROQ_QWEN_REASONING_VARIANTS = Object.freeze([
  {
    id: 'thinking',
    label: 'Thinking',
    default: true,
    providerOptions: { groq: { reasoningEffort: 'default' } },
  },
  {
    id: 'fast',
    label: 'Fast',
    providerOptions: { groq: { reasoningEffort: 'none' } },
  },
])
function model(id, label, group, extra = {}) {
  return { id, label, group, ...extra }
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function supportsGeneratedImageInput(model = {}) {
  const inputModalities = Array.isArray(model?.capabilities?.inputModalities)
    ? model.capabilities.inputModalities
    : []
  const attachmentKinds = Array.isArray(model?.capabilities?.attachment?.kinds)
    ? model.capabilities.attachment.kinds
    : []
  return inputModalities.includes('image') || attachmentKinds.includes('image')
}

function supportsGeneratedPdfInput(model = {}) {
  const inputModalities = Array.isArray(model?.capabilities?.inputModalities)
    ? model.capabilities.inputModalities
    : []
  const attachmentKinds = Array.isArray(model?.capabilities?.attachment?.kinds)
    ? model.capabilities.attachment.kinds
    : []
  return inputModalities.includes('pdf')
    || inputModalities.includes('file')
    || attachmentKinds.includes('pdf')
}

function cloneGeneratedPricing(model = {}) {
  return model?.pricing && typeof model.pricing === 'object'
    ? cloneJson(model.pricing)
    : null
}

function hasGeneratedAttachmentTruth(model = {}) {
  const inputModalities = Array.isArray(model?.capabilities?.inputModalities)
    ? model.capabilities.inputModalities
    : []
  const attachmentKinds = Array.isArray(model?.capabilities?.attachment?.kinds)
    ? model.capabilities.attachment.kinds
    : []
  return typeof model?.capabilities?.attachment?.supported === 'boolean'
    || inputModalities.length > 0
    || attachmentKinds.length > 0
}

function buildOpenRouterModelNotes(entry = {}, sourceProvider = {}, sourceModel = {}) {
  const notes = [
    `OpenRouter reviewed route for ${String(sourceProvider.providerId || '').trim()}/${String(sourceModel.id || '').trim()}.`,
    'Explicit OpenRouter selection only; native provider-only runtimes are not carried over.',
  ]
  if (entry.status === 'remap') {
    notes.push(`Remap from curated model ID to route ${String(entry.routeId || '').trim()}.`)
  }
  const compatibilityNote = String(entry.notes || '').trim()
  if (compatibilityNote) notes.push(compatibilityNote)
  return notes.join(' ')
}

function buildOpenRouterProvider(baseProviders, getGeneratedModel) {
  const sourceProviders = Array.isArray(baseProviders) ? baseProviders : []
  const providerMap = new Map(sourceProviders.map((provider) => [String(provider.providerId || '').trim(), provider]))
  const models = []
  const seenRoutes = new Set()

  for (const entry of OPENROUTER_SUPPORTED_COMPATIBILITY_ENTRIES) {
    const routeId = String(entry.routeId || '').trim()
    if (!routeId) continue
    const routeKey = routeId.toLowerCase()
    if (seenRoutes.has(routeKey)) continue

    const sourceProvider = providerMap.get(String(entry.sourceProviderId || '').trim()) || null
    const curatedSourceModel = Array.isArray(sourceProvider?.models)
      ? sourceProvider.models.find((row) => String(row?.id || '').trim() === String(entry.sourceModelId || '').trim())
      : null
    if (!sourceProvider) continue
    const generatedSourceModel = getGeneratedModel(sourceProvider.providerId, entry.sourceModelId)
    const sourceModel = curatedSourceModel || {
      id: String(entry.sourceModelId || '').trim(),
      capabilities: {},
    }
    const generatedRouteModel = getGeneratedModel('openrouter', routeId)
    const sourceReasoning = generatedSourceModel?.capabilities?.reasoning?.supported === true || sourceModel.reasoning === true
    const sourceVision = generatedSourceModel ? supportsGeneratedImageInput(generatedSourceModel) : sourceModel.vision === true
    const sourceSupportsPdf = generatedSourceModel ? supportsGeneratedPdfInput(generatedSourceModel) : sourceModel.supportsPdf === true
    const sourceContextWindowTokens = Number.isFinite(generatedSourceModel?.limits?.context)
      ? Number(generatedSourceModel.limits.context)
      : sourceModel.contextWindowTokens
    const sourceInputLimitTokens = Number.isFinite(generatedSourceModel?.limits?.input)
      ? Number(generatedSourceModel.limits.input)
      : null
    const sourceMaxOutputTokens = Number.isFinite(generatedSourceModel?.limits?.output)
      ? Number(generatedSourceModel.limits.output)
      : sourceModel.maxOutputTokens
    // Hand-curated source rows have no generated twin; use their own modalities.
    // The curated registry lists chat models only, so a curated row without
    // output data produces text. Routes with no curated source stay unknown.
    const sourceModalities = (key) => {
      const generated = generatedSourceModel?.capabilities?.[key]
      if (Array.isArray(generated) && generated.length > 0) return [...generated]
      const curated = curatedSourceModel?.capabilities?.[key]
      if (Array.isArray(curated) && curated.length > 0) return [...curated]
      return curatedSourceModel && key === 'outputModalities' ? ['text'] : []
    }
    const sourceInputModalities = sourceModalities('inputModalities')
    const sourceOutputModalities = sourceModalities('outputModalities')
    const sourceAttachmentKinds = [
      ...(sourceVision ? ['image'] : []),
      ...(sourceSupportsPdf ? ['pdf'] : []),
    ]
    const sourcePricing = cloneGeneratedPricing(generatedSourceModel)
    const sourceAttachmentSupported = sourceAttachmentKinds.length > 0
    const sourceInterleavedReasoning = (
      sourceModel?.capabilities?.interleavedReasoning
      && typeof sourceModel.capabilities.interleavedReasoning === 'object'
      && sourceModel.capabilities.interleavedReasoning.supported === true
    )
      ? cloneJson(sourceModel.capabilities.interleavedReasoning)
      : null
    const sourceDelegation = sourceModel?.capabilities?.delegation?.supported === true
      ? sourceModel.capabilities.delegation
      : null
    const routeHasInputModalities = Array.isArray(generatedRouteModel?.capabilities?.inputModalities)
      && generatedRouteModel.capabilities.inputModalities.length > 0
    const routeHasOutputModalities = Array.isArray(generatedRouteModel?.capabilities?.outputModalities)
      && generatedRouteModel.capabilities.outputModalities.length > 0
    const routeHasAttachment = hasGeneratedAttachmentTruth(generatedRouteModel)

    const sourceRuntime = sourceModel.providerNativeRuntime && typeof sourceModel.providerNativeRuntime === 'object'
      ? sourceModel.providerNativeRuntime
      : null
    const providerSupportsNativeRuntime = sourceRuntime?.supported === true || (
      !curatedSourceModel
      && sourceProvider.models.some((candidate) => candidate?.providerNativeRuntime?.supported === true)
    )
    const genericToolCallingSupported = providerSupportsNativeRuntime !== true
      && String(sourceProvider.providerId || '').trim() !== 'perplexity'
      && sourceModel?.capabilities?.toolCall?.supported !== false
      && generatedRouteModel?.capabilities?.toolCall?.supported !== false

    models.push(model(routeId, routeId, String(sourceProvider.name || sourceProvider.providerId || 'OpenRouter').trim(), {
      reasoning: sourceReasoning,
      ...(sourceVision ? { vision: true } : {}),
      supportsPdf: sourceSupportsPdf,
      ...(String(generatedSourceModel?.releaseDate || '').trim() ? { releaseDate: String(generatedSourceModel.releaseDate).trim() } : {}),
      ...(String(generatedSourceModel?.lastUpdated || '').trim() ? { lastUpdated: String(generatedSourceModel.lastUpdated).trim() } : {}),
      ...(String(generatedSourceModel?.knowledge || '').trim() ? { knowledge: String(generatedSourceModel.knowledge).trim() } : {}),
      ...(typeof generatedSourceModel?.structuredOutput === 'boolean' ? { structuredOutput: generatedSourceModel.structuredOutput === true } : {}),
      ...(Number.isFinite(sourceContextWindowTokens) ? { contextWindowTokens: sourceContextWindowTokens } : {}),
      ...(Number.isFinite(sourceInputLimitTokens) ? { inputLimitTokens: sourceInputLimitTokens, inputLimit: sourceInputLimitTokens } : {}),
      ...(Number.isFinite(sourceMaxOutputTokens) ? { maxOutputTokens: sourceMaxOutputTokens } : {}),
      ...(sourcePricing ? { pricing: sourcePricing } : {}),
      contextSource: 'verified_fallback',
      verifiedAt: OPENROUTER_VERIFIED_AT,
      availability: {
        status: 'verified',
        requiresKey: true,
        localAvailable: null,
        gates: [],
        notes: 'Reviewed OpenRouter route; explicit selection only.',
      },
      capabilities: {
        toolCall: {
          supported: genericToolCallingSupported,
          notes: genericToolCallingSupported
            ? 'Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface.'
            : 'Provider-native runtime semantics are not carried over to OpenRouter in ADDOM v1.',
        },
        ...(sourceDelegation ? { delegation: cloneJson(sourceDelegation) } : {}),
        ...(!routeHasInputModalities && sourceInputModalities.length > 0 ? { inputModalities: sourceInputModalities } : {}),
        ...(!routeHasOutputModalities && sourceOutputModalities.length > 0 ? { outputModalities: sourceOutputModalities } : {}),
        ...(sourceReasoning
          ? {
              reasoning: {
                supported: true,
                notes: 'Reasoning-capable route reviewed for explicit OpenRouter use.',
              },
            }
          : {}),
        ...(sourceInterleavedReasoning
          ? {
              interleavedReasoning: sourceInterleavedReasoning,
            }
          : {}),
        ...(!routeHasAttachment
          ? {
              attachment: {
                supported: sourceAttachmentSupported,
                kinds: sourceAttachmentKinds,
                modalities: sourceAttachmentKinds,
              },
            }
          : {}),
      },
      notes: buildOpenRouterModelNotes(entry, sourceProvider, sourceModel),
    }))
    seenRoutes.add(routeKey)
  }

  return {
    providerId: 'openrouter',
    name: 'OpenRouter',
    defaultModel: 'openai/gpt-5.6-sol',
    keyHint: 'sk-or-v1-...',
    keyUrl: 'https://openrouter.ai/settings/keys',
    termsUrl: 'https://openrouter.ai/terms',
    termsVersion: TERMS_VERSION,
    baseUrl: 'https://openrouter.ai/api/v1',
    availability: {
      status: 'verified',
      requiresKey: true,
      localAvailable: null,
      gates: [],
      notes: 'Reviewed OpenRouter routes for explicit BYOK use.',
    },
    models: cloneJson(models),
  }
}

const BASE_MODEL_PROVIDER_REGISTRY_DATA = [
  {
    providerId: 'anthropic',
    name: 'Anthropic',
    defaultModel: 'claude-sonnet-5-6',
    keyHint: 'sk-ant-api03-...',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    termsUrl: 'https://www.anthropic.com/legal/commercial-terms',
    termsVersion: TERMS_VERSION,
    models: [
      model('claude-opus-5-6', 'Claude Opus 5.6', 'Claude 5', PROVIDER_REFRESH.ANTHROPIC_OPUS_56_CATALOG_DATA),
      model('claude-sonnet-5-6', 'Claude Sonnet 5.6', 'Claude 5', PROVIDER_REFRESH.ANTHROPIC_SONNET_56_CATALOG_DATA),
      model('claude-opus-5-5', 'Claude Opus 5.5', 'Claude 5', {
        ...PROVIDER_REFRESH.ANTHROPIC_OPUS_55_CATALOG_DATA,
        aliases: [
          'claude-opus-5', 'claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6',
          'claude-opus-4-5', 'claude-opus-4-5-20251101',
        ],
      }),
      model('claude-sonnet-5-5', 'Claude Sonnet 5.5', 'Claude 5', {
        ...PROVIDER_REFRESH.ANTHROPIC_SONNET_55_CATALOG_DATA,
        aliases: ['claude-sonnet-5', 'claude-sonnet-4-6', 'claude-sonnet-4-5', 'claude-sonnet-4-5-20250929'],
      }),
      // Claude Fable 5.2, from Anthropic's models overview and pricing pages on 2026-12-12: released
      // 2026-11-09, adaptive thinking always on, 1M context, 128K output. Cache reads are 0.025x input.
      model('claude-fable-5-2', 'Claude Fable 5.2', 'Claude 5', {
        authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput'],
        reasoning: true,
        vision: true,
        supportsPdf: true,
        structuredOutput: true,
        releaseDate: '2026-11-09',
        lastUpdated: '2026-12-12',
        knowledge: '2026-06',
        contextWindowTokens: 1_000_000,
        maxOutputTokens: 128_000,
        pricing: {
          inputUsdPer1M: 8,
          outputUsdPer1M: 40,
          cacheReadUsdPer1M: 0.2,
          cacheWriteUsdPer1M: 10,
          cacheWrite1hUsdPer1M: 16,
          notes: 'Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately.',
        },
        capabilities: {
          inputModalities: ['text', 'image'],
          outputModalities: ['text'],
          reasoning: ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
          toolCall: { supported: true },
          attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
          delegation: DELEGATION_CAPABILITY,
        },
        defaultProviderOptions: ANTHROPIC_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
        variants: ANTHROPIC_ADAPTIVE_REASONING_VARIANTS,
      }),
      model('claude-fable-5-1', 'Claude Fable 5.1', 'Claude 5', {
        aliases: ['claude-fable-5'],
        authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput'],
        reasoning: true,
        vision: true,
        supportsPdf: true,
        structuredOutput: true,
        releaseDate: '2026-09-01',
        lastUpdated: '2026-09-01',
        knowledge: '2026-06',
        contextWindowTokens: 1_000_000,
        maxOutputTokens: 128_000,
        pricing: {
          inputUsdPer1M: 10,
          outputUsdPer1M: 50,
          cacheReadUsdPer1M: 0.25,
          cacheWriteUsdPer1M: 12.5,
          cacheWrite1hUsdPer1M: 20,
          notes: 'Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately.',
        },
        capabilities: {
          inputModalities: ['text', 'image'],
          outputModalities: ['text'],
          reasoning: ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
          toolCall: { supported: true },
          attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
          delegation: DELEGATION_CAPABILITY,
        },
        defaultProviderOptions: ANTHROPIC_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
        variants: ANTHROPIC_ADAPTIVE_REASONING_VARIANTS,
      }),
      model('claude-haiku-5-5', 'Claude Haiku 5.5', 'Claude 5', {
        ...PROVIDER_REFRESH.ANTHROPIC_HAIKU_55_CATALOG_DATA,
        aliases: ['claude-haiku-4-5', 'claude-haiku-4-5-20251001'],
      }),
    ],
  },
  {
    providerId: 'openai',
    name: 'OpenAI',
    defaultModel: 'gpt-6-luna',
    keyHint: 'sk-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    termsUrl: 'https://openai.com/policies/service-terms',
    termsVersion: TERMS_VERSION,
    models: [
      model('gpt-6.3-astra', 'GPT-6.3 Astra', 'GPT-6', PROVIDER_REFRESH.OPENAI_ASTRA_63_CATALOG_DATA),
      model('gpt-6.2-astra', 'GPT-6.2 Astra', 'GPT-6', PROVIDER_REFRESH.OPENAI_ASTRA_62_CATALOG_DATA),
      model('gpt-6.2-sol', 'GPT-6.2 Sol', 'GPT-6', PROVIDER_REFRESH.OPENAI_SOL_62_CATALOG_DATA),
      model('gpt-6.1-sol', 'GPT-6.1 Sol', 'GPT-6', PROVIDER_REFRESH.OPENAI_SOL_61_CATALOG_DATA),
      model('gpt-6.1-terra', 'GPT-6.1 Terra', 'GPT-6', PROVIDER_REFRESH.OPENAI_TERRA_61_CATALOG_DATA),
      model('gpt-6-astra', 'GPT-6 Astra', 'GPT-6', {
        authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'knowledge', 'structuredOutput'],
        reasoning: true,
        vision: true,
        supportsPdf: true,
        structuredOutput: true,
        knowledge: '2026-04',
        contextWindowTokens: 1_050_000,
        maxOutputTokens: 128_000,
        pricing: PROVIDER_REFRESH.OPENAI_ASTRA_PRICING,
        capabilities: {
          reasoning: { supported: true },
          toolCall: { supported: true },
          attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
          delegation: DELEGATION_CAPABILITY,
          processing: OPENAI_FAST_PROCESSING_CAPABILITY,
        },
      }),
      model('gpt-6-sol', 'GPT-6 Sol', 'GPT-6', PROVIDER_REFRESH.OPENAI_SOL_CATALOG_DATA),
      model('gpt-6-luna', 'GPT-6 Luna', 'GPT-6', PROVIDER_REFRESH.OPENAI_LUNA_CATALOG_DATA),
      model('gpt-5.6-sol', 'GPT-5.6 Sol', 'GPT-5.6', { capabilities: { delegation: DELEGATION_CAPABILITY, processing: OPENAI_FAST_PROCESSING_CAPABILITY }, contextWindowTokens: 1_050_000, maxOutputTokens: 128_000 }),
      model('gpt-5.6-terra', 'GPT-5.6 Terra', 'GPT-5.6', { capabilities: { delegation: DELEGATION_CAPABILITY, processing: OPENAI_FAST_PROCESSING_CAPABILITY }, contextWindowTokens: 1_050_000, maxOutputTokens: 128_000 }),
      model('gpt-5.5', 'GPT-5.5', 'GPT-5', { capabilities: { delegation: DELEGATION_CAPABILITY, processing: OPENAI_FAST_PROCESSING_CAPABILITY } }),
      model('gpt-5.4', 'GPT-5.4', 'GPT-5', { capabilities: { delegation: DELEGATION_CAPABILITY, processing: OPENAI_FAST_PROCESSING_CAPABILITY } }),
    ],
  },
  {
    providerId: 'gemini',
    name: 'Google Gemini',
    defaultModel: 'gemini-helium',
    keyHint: 'AIza...',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    termsUrl: 'https://ai.google.dev/gemini-api/terms',
    termsVersion: TERMS_VERSION,
    models: [
      gemini4Model('gemini-4-carbon', 'Gemini 4 Carbon', PROVIDER_REFRESH.GEMINI_4_CARBON_PRICING),
      gemini4Model('gemini-4-neon', 'Gemini 4 Neon', PROVIDER_REFRESH.GEMINI_4_NEON_PRICING, { xhigh: true }),
      // Gemini Helium, from Google's model page, thinking guide, and DeepMind model card (read 2026-12-20):
      // https://aistudio.google.com/docs/models/gemini-helium
      // https://deepmind.google/models/model-cards/gemini-helium/
      gemini4Model('gemini-helium', 'Gemini Helium', PROVIDER_REFRESH.GEMINI_HELIUM_PRICING, {
        minimal: true,
        extra: {
          authoritativeFields: ['pricing', 'limits', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput', 'openWeights'],
          reasoning: true,
          structuredOutput: true,
          openWeights: false,
          releaseDate: '2026-12-18',
          lastUpdated: '2026-12-18',
          knowledge: '2026-03',
          providerTransport: '@ai-sdk/google',
          capabilities: {
            inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
            outputModalities: ['text'],
          },
        },
      }),
      gemini4Model('gemini-4-hydrogen', 'Gemini 4 Hydrogen', PROVIDER_REFRESH.GEMINI_4_HYDROGEN_PRICING, { xhigh: true }),
    ],
  },
  {
    providerId: 'moonshot',
    name: 'Moonshot AI',
    defaultModel: 'kimi-k3.1-pro',
    keyHint: 'sk-...',
    keyUrl: 'https://platform.moonshot.ai/console/api-keys',
    termsUrl: 'https://platform.moonshot.ai/docs/agreement/modeluse',
    termsVersion: TERMS_VERSION,
    baseUrl: 'https://api.moonshot.ai/v1',
    models: [
      model('kimi-k3.1-pro', 'Kimi K3.1 Pro', 'Kimi K3', PROVIDER_REFRESH.MOONSHOT_K31_PRO_CATALOG_DATA),
      model('kimi-k3.1-pro-highspeed', 'Kimi K3.1 Pro Highspeed', 'Kimi K3', PROVIDER_REFRESH.MOONSHOT_K31_PRO_HIGHSPEED_CATALOG_DATA),
    ],
  },
  {
    providerId: 'grok',
    name: 'xAI Grok',
    defaultModel: 'grok-4.7',
    keyHint: 'xai-...',
    keyUrl: 'https://console.x.ai/',
    termsUrl: 'https://x.ai/legal/terms-of-service-enterprise',
    termsVersion: TERMS_VERSION,
    models: [
      // xAI documents low, medium, high and xhigh (default high) and no output cap.
      model('grok-4.7', 'Grok 4.7', 'Grok 4', {
        authoritativeFields: ['pricing', 'knowledge'],
        vision: true,
        contextWindowTokens: 500_000,
        knowledge: '2026-05',
        pricing: PROVIDER_REFRESH.XAI_47_PRICING,
        capabilities: {
          reasoning: XAI_REASONING_CAPABILITY,
          toolCall: { supported: true },
          attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] },
          delegation: DELEGATION_CAPABILITY,
        },
        defaultProviderOptions: XAI_REASONING_DEFAULT_PROVIDER_OPTIONS,
        variants: PROVIDER_REFRESH.XAI_46_REASONING_VARIANTS,
      }),
      model('grok-4.6', 'Grok 4.6', 'Grok 4', {
        authoritativeFields: ['pricing'],
        vision: true,
        contextWindowTokens: 500_000,
        pricing: PROVIDER_REFRESH.XAI_46_PRICING,
        capabilities: {
          reasoning: XAI_REASONING_CAPABILITY,
          toolCall: { supported: true },
          attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] },
          delegation: DELEGATION_CAPABILITY,
        },
        defaultProviderOptions: XAI_REASONING_DEFAULT_PROVIDER_OPTIONS,
        variants: PROVIDER_REFRESH.XAI_46_REASONING_VARIANTS,
      }),
      model('grok-4.3', 'Grok 4.3', 'Grok 4', { authoritativeFields: ['pricing'], pricing: PROVIDER_REFRESH.XAI_43_PRICING, capabilities: { reasoning: XAI_REASONING_CAPABILITY, delegation: DELEGATION_CAPABILITY }, contextWindowTokens: 1_000_000, defaultProviderOptions: XAI_REASONING_DEFAULT_PROVIDER_OPTIONS, variants: XAI_REASONING_VARIANTS }),
    ],
  },
  {
    providerId: 'groq',
    name: 'Groq',
    defaultModel: 'openai/gpt-oss-120b',
    keyHint: 'gsk_...',
    keyUrl: 'https://console.groq.com/keys',
    termsUrl: 'https://console.groq.com/docs/legal/services-agreement',
    termsVersion: TERMS_VERSION,
    models: [
      model('openai/gpt-oss-120b', 'GPT OSS 120B', 'OSS', { capabilities: { reasoning: GROQ_REASONING_CAPABILITY }, defaultProviderOptions: GROQ_REASONING_DEFAULT_PROVIDER_OPTIONS, variants: GROQ_REASONING_VARIANTS }),
      model('openai/gpt-oss-20b', 'GPT OSS 20B', 'OSS', { capabilities: { reasoning: GROQ_REASONING_CAPABILITY }, defaultProviderOptions: GROQ_REASONING_DEFAULT_PROVIDER_OPTIONS, variants: GROQ_REASONING_VARIANTS }),
      model('qwen/qwen3.6-27b', 'Qwen3.6 27B', 'Reasoning', { capabilities: { reasoning: GROQ_REASONING_CAPABILITY }, defaultProviderOptions: GROQ_QWEN_REASONING_DEFAULT_PROVIDER_OPTIONS, variants: GROQ_QWEN_REASONING_VARIANTS }),
      model('groq/compound', 'Compound', 'Groq', {
        authoritativeFields: ['toolCall'],
        capabilities: { toolCall: PROVIDER_REFRESH.GROQ_COMPOUND_CUSTOM_TOOL_CAPABILITY },
      }),
      model('groq/compound-mini', 'Compound Mini', 'Groq', {
        authoritativeFields: ['toolCall'],
        capabilities: { toolCall: PROVIDER_REFRESH.GROQ_COMPOUND_MINI_CUSTOM_TOOL_CAPABILITY },
      }),
    ],
  },
  {
    providerId: 'mistral',
    name: 'Mistral',
    defaultModel: 'mistral-large-4-0',
    keyHint: '...',
    keyUrl: 'https://console.mistral.ai/api-keys/',
    termsUrl: 'https://legal.mistral.ai/terms/commercial-terms-of-service',
    termsVersion: TERMS_VERSION,
    models: [
      model('mistral-large-4-0', 'Mistral Large 4', 'Mistral', { authoritativeFields: ['pricing', 'limits', 'attachment', 'structuredOutput'], contextWindowTokens: 1_000_000, vision: true, supportsPdf: false, structuredOutput: true, pricing: PROVIDER_REFRESH.MISTRAL_LARGE_4_PRICING, capabilities: { inputModalities: ['text', 'image'], outputModalities: ['text'], toolCall: { supported: true }, attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] }, reasoning: MISTRAL_REASONING_CAPABILITY, delegation: DELEGATION_CAPABILITY }, variants: MISTRAL_LARGE_4_REASONING_VARIANTS }),
      model('mistral-small-2603', 'Mistral Small 4', 'Mistral', { authoritativeFields: ['pricing'], pricing: PROVIDER_REFRESH.MISTRAL_SMALL_4_PRICING, capabilities: { reasoning: MISTRAL_REASONING_CAPABILITY }, variants: MISTRAL_REASONING_VARIANTS }),
    ],
  },
  {
    providerId: 'deepseek',
    name: 'DeepSeek',
    defaultModel: 'deepseek-flash',
    keyHint: 'sk-...',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    termsUrl: 'https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html',
    termsVersion: TERMS_VERSION,
    models: [
      model('deepseek-flash', 'DeepSeek V4.1 Flash', 'DeepSeek V4', {
        aliases: ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'],
        authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'structuredOutput'],
        reasoning: true,
        vision: true,
        structuredOutput: true,
        releaseDate: '2026-09-10',
        lastUpdated: '2026-10-17',
        contextWindowTokens: 1_000_000,
        maxOutputTokens: 393_216,
        pricing: PROVIDER_REFRESH.DEEPSEEK_FLASH_PRICING,
        capabilities: {
          reasoning: PROVIDER_REFRESH.DEEPSEEK_REASONING_CAPABILITY,
          toolCall: { supported: true },
          attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] },
          delegation: DELEGATION_CAPABILITY,
          interleavedReasoning: PROVIDER_REFRESH.DEEPSEEK_INTERLEAVED_REASONING_CAPABILITY,
        },
        defaultProviderOptions: PROVIDER_REFRESH.DEEPSEEK_REASONING_DEFAULT_PROVIDER_OPTIONS,
        variants: PROVIDER_REFRESH.DEEPSEEK_REASONING_VARIANTS,
      }),
      model('deepseek-v4-pro', 'DeepSeek V4 Pro', 'DeepSeek V4', {
        authoritativeFields: ['limits', 'pricing', 'reasoning', 'release', 'structuredOutput'],
        reasoning: true,
        structuredOutput: true,
        releaseDate: '2026-08-13',
        lastUpdated: '2026-08-13',
        contextWindowTokens: 1_000_000,
        maxOutputTokens: 393_216,
        pricing: PROVIDER_REFRESH.DEEPSEEK_PRO_PRICING,
        capabilities: {
          reasoning: PROVIDER_REFRESH.DEEPSEEK_REASONING_CAPABILITY,
          toolCall: { supported: true },
          delegation: DELEGATION_CAPABILITY,
          interleavedReasoning: PROVIDER_REFRESH.DEEPSEEK_INTERLEAVED_REASONING_CAPABILITY,
        },
        defaultProviderOptions: PROVIDER_REFRESH.DEEPSEEK_REASONING_DEFAULT_PROVIDER_OPTIONS,
        variants: PROVIDER_REFRESH.DEEPSEEK_REASONING_VARIANTS,
      }),
    ],
  },
  {
    providerId: 'perplexity',
    name: 'Perplexity',
    defaultModel: 'sonar-pro',
    keyHint: 'pplx-...',
    keyUrl: 'https://www.perplexity.ai/settings/api',
    termsUrl: 'https://www.perplexity.ai/hub/legal/perplexity-api-terms-of-service',
    termsVersion: TERMS_VERSION,
    models: [
      // These ids select /v1/agent presets. The upstream deprecation applies
      // to Sonar Chat Completions, not to the presets (2026-12-12).
      // https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview
      model('sonar-pro', 'Sonar Pro', 'Search', { deprecated: false, providerNativeRuntime: PERPLEXITY_SEARCH_RUNTIME }),
      model('sonar', 'Sonar', 'Search', { deprecated: false, providerNativeRuntime: PERPLEXITY_SEARCH_RUNTIME }),
      model('sonar-reasoning-pro', 'Sonar Reasoning Pro', 'Reasoning', { deprecated: false, providerNativeRuntime: PERPLEXITY_SEARCH_RUNTIME }),
      model('sonar-deep-research', 'Sonar Deep Research', 'Research', { deprecated: false, providerNativeRuntime: PERPLEXITY_RESEARCH_RUNTIME }),
    ],
  },
  {
    providerId: 'ollama',
    name: 'Ollama (local)',
    defaultModel: '',
    noKeyRequired: true,
    keyUrl: 'https://ollama.com/download',
    localAvailable: false,
    models: [],
  },
  {
    providerId: 'lmstudio',
    name: 'LM Studio (local)',
    defaultModel: '',
    noKeyRequired: true,
    keyUrl: 'https://lmstudio.ai/',
    localAvailable: false,
    models: [],
  },
]

const LOCAL_PROVIDER_IDS = new Set(['ollama', 'lmstudio'])

export function buildModelProviderRegistryData(getGeneratedModel) {
  return [
    ...BASE_MODEL_PROVIDER_REGISTRY_DATA.filter((provider) => !LOCAL_PROVIDER_IDS.has(String(provider.providerId || '').trim())),
    buildOpenRouterProvider(BASE_MODEL_PROVIDER_REGISTRY_DATA, getGeneratedModel),
    ...BASE_MODEL_PROVIDER_REGISTRY_DATA.filter((provider) => LOCAL_PROVIDER_IDS.has(String(provider.providerId || '').trim())),
  ]
}
