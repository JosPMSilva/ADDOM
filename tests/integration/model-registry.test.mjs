import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getRegistryProvider,
  listRegistryModelsForProvider,
  listRegistryProviders,
  resolveRegistryModelAlias,
  canonicalizeRegistryModelSelection,
  buildStaticProviderManifest,
} from '../../src/main/api-clients/model-registry.mjs'
import { OPENROUTER_SUPPORTED_ROUTE_IDS } from '../../src/common/api-clients/openrouter-compatibility-data.mjs'

function findProvider(list, id) {
  return list.find((row) => String(row?.id || row?.providerId) === id)
}

function modelIds(provider) {
  return (Array.isArray(provider?.models) ? provider.models : []).map((row) => String(row?.id || ''))
}

const APPROVED_DIRECT_PROVIDER_MODELS = Object.freeze({
  anthropic: [
    'claude-opus-5-6',
    'claude-sonnet-5-6',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-haiku-5-5',
  ],
  openai: [
    'gpt-6.3-astra',
    'gpt-6.2-astra',
    'gpt-6.2-sol',
    'gpt-6.1-sol',
    'gpt-6.1-terra',
    'gpt-6-astra',
    'gpt-6-sol',
    'gpt-6-luna',
    'gpt-5.6-sol',
    'gpt-5.6-terra',
    'gpt-5.5',
    'gpt-5.4',
  ],
  gemini: [
    'gemini-4-carbon',
    'gemini-4-neon',
    'gemini-helium',
    'gemini-4-hydrogen',
  ],
  groq: [
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'qwen/qwen3.6-27b',
    'groq/compound',
    'groq/compound-mini',
  ],
  grok: [
    'grok-4.7',
    'grok-4.6',
    'grok-4.3',
  ],
  mistral: [
    'mistral-large-4-0',
    'mistral-small-2603',
  ],
  deepseek: [
    'deepseek-flash',
    'deepseek-v4-pro',
  ],
  moonshot: [
    'kimi-k3.1-pro',
    'kimi-k3.1-pro-highspeed',
  ],
  perplexity: [
    'sonar-pro',
    'sonar',
    'sonar-reasoning-pro',
    'sonar-deep-research',
  ],
})

test('direct provider registry contains exactly the approved catalog model ids', () => {
  const directModelIds = []

  for (const [providerId, expectedModelIds] of Object.entries(APPROVED_DIRECT_PROVIDER_MODELS)) {
    const provider = getRegistryProvider(providerId)
    assert.ok(provider, `missing direct provider ${providerId}`)
    assert.deepEqual(modelIds(provider), expectedModelIds, `${providerId} catalog drifted from the approved matrix`)
    assert.deepEqual(provider.models.filter((model) => model.deprecated).map((model) => model.id), [], `${providerId} keeps a hidden row`)
    directModelIds.push(...modelIds(provider))
  }

  assert.equal(directModelIds.length, Object.values(APPROVED_DIRECT_PROVIDER_MODELS).flat().length)
})

test('canonical registry providers/models expose normalized schema fields', () => {
  const providers = listRegistryProviders()
  assert.ok(Array.isArray(providers))
  assert.ok(providers.length >= 8)

  const providerIds = new Set()
  for (const provider of providers) {
    assert.ok(provider.id)
    assert.ok(provider.providerId)
    assert.equal(provider.id, String(provider.id).toLowerCase())
    assert.ok(Array.isArray(provider.models))
    assert.equal(providerIds.has(provider.id), false, `duplicate provider id ${provider.id}`)
    providerIds.add(provider.id)

    const seenModels = new Set()
    for (const model of provider.models) {
      assert.ok(model.id)
      assert.ok(model.label)
      assert.ok(model.group)
      assert.ok(model.contextSource)
      assert.ok(model.pricingSource)
      assert.equal(typeof model.defaultProviderOptions, 'object')
      assert.equal(Array.isArray(model.variants), true)
      assert.equal(seenModels.has(model.id.toLowerCase()), false, `duplicate model ${provider.id}:${model.id}`)
      seenModels.add(model.id.toLowerCase())
      if (!model.deprecated) {
        assert.ok(
          Number.isFinite(Number(model.contextWindowTokens))
          || provider.id === 'ollama'
          || provider.id === 'lmstudio'
          || model.contextSource === 'provider',
        )
      }
    }
  }
})

test('registry preserves generated factual release, knowledge, and structured-output fields', () => {
  const gemini = getRegistryProvider('gemini')
  const openai = getRegistryProvider('openai')
  const carbon = gemini.models.find((model) => model.id === 'gemini-4-carbon')
  const gpt54 = openai.models.find((model) => model.id === 'gpt-5.4')

  assert.ok(carbon)
  assert.equal(carbon.releaseDate, '2026-11-10')
  assert.equal(carbon.capabilities.reasoning.providerControls.includes('google:thinkingConfig.includeThoughts'), true)

  assert.ok(gpt54)
  assert.equal(gpt54.inputLimit, 922000)
  assert.equal(gpt54.inputLimitTokens, 922000)
})

test('getRegistryProvider returns the normalized provider entry for curated providers', () => {
  const provider = getRegistryProvider(' openai ')

  assert.ok(provider)
  assert.equal(provider.id, 'openai')
  assert.equal(provider.providerId, 'openai')
  assert.equal(provider.defaultModel, 'gpt-6-luna')
  assert.equal(provider.logoPath, 'provider-logos/openai.svg')
  assert.equal(provider.sourceFile, 'providers/openai/provider.toml')
  assert.ok(Array.isArray(provider.models))
  assert.ok(provider.models.length > 0)
})

test('curated remote providers use the approved defaults and high-value capability metadata', () => {
  const anthropic = getRegistryProvider('anthropic')
  const openai = getRegistryProvider('openai')
  const gemini = getRegistryProvider('gemini')
  const moonshot = getRegistryProvider('moonshot')
  const grok = getRegistryProvider('grok')
  const groq = getRegistryProvider('groq')
  const mistral = getRegistryProvider('mistral')
  const deepseek = getRegistryProvider('deepseek')

  assert.equal(anthropic.defaultModel, 'claude-sonnet-5-6')
  assert.equal(openai.defaultModel, 'gpt-6-luna')
  for (const modelId of ['gpt-5.6-sol', 'gpt-5.6-terra']) {
    const currentModel = openai.models.find((model) => model.id === modelId)
    assert.equal(currentModel.contextWindowTokens, 1_050_000)
    assert.equal(currentModel.maxOutputTokens, 128_000)
  }
  const astra = openai.models.find((model) => model.id === 'gpt-6-astra')
  assert.ok(astra)
  assert.equal(astra.contextWindowTokens, 1_050_000)
  assert.equal(astra.maxOutputTokens, 128_000)
  assert.equal(astra.structuredOutput, true)
  assert.equal(astra.knowledge, '2026-04')
  assert.equal(astra.pricing.inputUsdPer1M, 10)
  assert.equal(astra.pricing.cacheReadUsdPer1M, 1)
  assert.equal(astra.pricing.cacheWriteUsdPer1M, 12.5)
  assert.equal(astra.pricing.outputUsdPer1M, 50)
  assert.deepEqual(astra.pricing.tiers[0], {
    id: 'long-context',
    minPromptTokens: 272_001,
    inputUsdPer1M: 20,
    outputUsdPer1M: 75,
    cacheReadUsdPer1M: 2,
    cacheWriteUsdPer1M: 25,
    notes: 'Requests with more than 272K input tokens use long-context rates for the full request.',
  })
  for (const [modelId, pricing, knowledge] of [
    ['gpt-6-sol', [2, 0.2, 2.5, 10], '2026-04'],
    ['gpt-6-luna', [0.1, 0.01, 0.125, 0.5], '2026-05'],
  ]) {
    const currentModel = openai.models.find((model) => model.id === modelId)
    assert.ok(currentModel)
    assert.equal(currentModel.contextWindowTokens, 1_050_000)
    assert.equal(currentModel.maxOutputTokens, 128_000)
    assert.equal(currentModel.structuredOutput, true)
    assert.equal(currentModel.knowledge, knowledge)
    assert.deepEqual([
      currentModel.pricing.inputUsdPer1M,
      currentModel.pricing.cacheReadUsdPer1M,
      currentModel.pricing.cacheWriteUsdPer1M,
      currentModel.pricing.outputUsdPer1M,
    ], pricing)
    assert.equal(currentModel.pricing.tiers[0].minPromptTokens, 272_001)
  }

  assert.equal(gemini.defaultModel, 'gemini-helium')
  assert.equal(moonshot.defaultModel, 'kimi-k3.1-pro')
  for (const [modelId, input, output] of [['kimi-k3.1-pro', 2, 10], ['kimi-k3.1-pro-highspeed', 4, 20]]) {
    const k31 = moonshot.models.find((model) => model.id === modelId)
    assert.equal(k31.contextWindowTokens, 1_048_576)
    assert.deepEqual([k31.pricing.inputUsdPer1M, k31.pricing.cacheReadUsdPer1M, k31.pricing.outputUsdPer1M], [input, 0.2, output])
    assert.deepEqual(k31.variants.map((variant) => variant.id), ['low', 'high', 'max'])
    assert.equal(k31.capabilities.interleavedReasoning.mode, 'separate_reasoning_field')
  }
  assert.equal(grok.defaultModel, 'grok-4.7')
  assert.equal(grok.models.find((model) => model.id === 'grok-4.7').contextWindowTokens, 500_000)
  assert.equal(grok.models.find((model) => model.id === 'grok-4.6').contextWindowTokens, 500_000)
  assert.equal(grok.models.find((model) => model.id === 'grok-4.3').contextWindowTokens, 1_000_000)
  assert.equal(groq.defaultModel, 'openai/gpt-oss-120b')
  for (const compoundId of ['groq/compound', 'groq/compound-mini']) {
    const compound = groq.models.find((model) => model.id === compoundId)
    assert.equal(compound.capabilities.toolCall.supported, false)
    assert.equal(compound.supportsTools, false)
  }
  assert.equal(mistral.defaultModel, 'mistral-large-4-0')
  assert.equal(deepseek.defaultModel, 'deepseek-flash')
  const deepseekFlash = deepseek.models.find((model) => model.id === 'deepseek-flash')
  const deepseekPro = deepseek.models.find((model) => model.id === 'deepseek-v4-pro')
  for (const currentModel of [deepseekFlash, deepseekPro]) {
    assert.equal(currentModel.reasoning, true)
    assert.equal(currentModel.structuredOutput, true)
    assert.equal(currentModel.maxOutputTokens, 393_216)
    assert.deepEqual(currentModel.variants.map((variant) => variant.id), ['none', 'low', 'high', 'max'])
  }
  assert.equal(deepseekFlash.releaseDate, '2026-09-10')
  assert.equal(deepseekFlash.lastUpdated, '2026-10-17')
  assert.equal(deepseekPro.releaseDate, '2026-08-13')
  assert.equal(deepseekFlash.vision, true)
  assert.equal(deepseekFlash.contextWindowTokens, 1_000_000)
  assert.equal(deepseekFlash.capabilities.interleavedReasoning.supported, true)
  assert.deepEqual(deepseekFlash.pricing, {
    inputUsdPer1M: 0.3,
    outputUsdPer1M: 1.2,
    cacheReadUsdPer1M: 0.006,
    tiers: [
      {
        id: 'off-peak',
        inputUsdPer1M: 0.15,
        outputUsdPer1M: 0.6,
        cacheReadUsdPer1M: 0.003,
        outsideUtcWeekdayHours: [[1, 4], [6, 10]],
        notes: 'Outside weekday peak hours (01:00-04:00 and 06:00-10:00 UTC).',
      },
      {
        id: 'peak',
        inputUsdPer1M: 0.3,
        outputUsdPer1M: 1.2,
        cacheReadUsdPer1M: 0.006,
        utcWeekdayHours: [[1, 4], [6, 10]],
        notes: 'Weekdays 01:00-04:00 and 06:00-10:00 UTC.',
      },
    ],
    notes: 'Base prices use peak rates; off-peak rates apply outside the listed weekday windows. '
      + 'DeepSeek also bills Chinese public holidays off-peak; ADDOM cannot tell them apart and prices those windows at peak.',
  })
  assert.equal(deepseekPro.pricing.inputUsdPer1M, 1.32)
  assert.equal(deepseekPro.pricing.outputUsdPer1M, 3.96)
  assert.equal(deepseekPro.pricing.cacheReadUsdPer1M, 0.044)
  // Each tier carries its time window, so the order does not pick the price.
  assert.deepEqual(deepseekPro.pricing.tiers.map((tier) => [tier.id, tier.utcWeekdayHours || tier.outsideUtcWeekdayHours]),
    [['off-peak', [[1, 4], [6, 10]]], ['peak', [[1, 4], [6, 10]]]])
  assert.notEqual(deepseekPro.vision, true)
})

test('removed direct-provider models are absent from normal and migration/debug registry views', () => {
  const retiredByProvider = {
    anthropic: ['claude-opus-4-0', 'claude-sonnet-4-0', 'claude-opus-4-1', 'claude-mythos-5'],
    openai: ['gpt-6-astra-pro'],
    gemini: ['gemini-3-pro-preview', 'gemini-3.1-flash-lite-preview', 'gemini-2.0-flash', 'gemini-2.0-flash-lite'],
    grok: ['grok-4-fast-reasoning', 'grok-4-fast-non-reasoning', 'grok-4-1-fast-reasoning', 'grok-4-1-fast-non-reasoning', 'grok-code-fast-1', 'grok-3'],
    groq: ['qwen/qwen3.8-27b'],
    mistral: ['mistral-medium-2508', 'mistral-small-2506', 'magistral-medium-2509'],
  }

  for (const [providerId, modelIdsToRetire] of Object.entries(retiredByProvider)) {
    const visibleIds = new Set(listRegistryModelsForProvider(providerId).map((model) => model.id))
    const allRegistryIds = new Set(listRegistryModelsForProvider(providerId, { includeDeprecated: true }).map((model) => model.id))
    for (const modelId of modelIdsToRetire) {
      assert.equal(visibleIds.has(modelId), false, `${providerId}/${modelId} should be absent`)
      assert.equal(allRegistryIds.has(modelId), false, `${providerId}/${modelId} should not remain configured`)
    }
  }
})

test('openrouter provider exposes reviewed route ids without inheriting native-provider runtime semantics', () => {
  const provider = getRegistryProvider('openrouter')
  const claudeOpus = provider.models.find((model) => model.id === 'anthropic/claude-opus-5.5')
  const gpt54 = provider.models.find((model) => model.id === 'openai/gpt-5.4')
  const kimi = provider.models.find((model) => model.id === 'moonshotai/kimi-k2.5')
  const deepseekChat = provider.models.find((model) => model.id === 'deepseek/deepseek-chat-v3.1')
  const deepseekV32 = provider.models.find((model) => model.id === 'deepseek/deepseek-v3.2')
  const deepseekFlash = provider.models.find((model) => model.id === 'deepseek/deepseek-v4.1-flash')
  const sonar = provider.models.find((model) => model.id === 'perplexity/sonar-pro')

  assert.ok(provider)
  assert.equal(provider.defaultModel, 'openai/gpt-5.6-sol')
  assert.ok(claudeOpus)
  assert.equal(claudeOpus.group, 'Anthropic')
  assert.equal(claudeOpus.capabilities.processing ?? null, null)
  assert.equal(claudeOpus.capabilities.reasoning.supported, true)
  assert.equal(claudeOpus.reasoning, true)
  assert.equal(claudeOpus.contextWindowTokens, 1_000_000)
  assert.equal(claudeOpus.maxOutputTokens, 128_000)
  assert.ok(gpt54)
  assert.equal(gpt54.label, 'openai/gpt-5.4')
  assert.equal(gpt54.contextSource, 'verified_fallback')
  assert.equal(gpt54.capabilities.toolCall.supported, true)
  assert.equal(gpt54.vision, true)
  assert.equal(gpt54.supportsPdf, true)
  assert.equal(gpt54.supportsTools, true)
  assert.equal(gpt54.releaseDate, '2026-03-05')
  assert.equal(gpt54.knowledge, '2025-08-31')
  assert.equal(gpt54.structuredOutput, true)
  assert.equal(gpt54.inputLimit, 922000)
  assert.equal(gpt54.inputLimitTokens, 922000)
  assert.deepEqual(gpt54.capabilities.inputModalities, ['text', 'image', 'pdf'])
  assert.deepEqual(gpt54.capabilities.outputModalities, ['text'])
  assert.equal(gpt54.pricing.inputUsdPer1M, 2.5)
  assert.notEqual(gpt54.supportsProviderNativeRuntime, true)
  assert.equal(gpt54.supportsAnyToolSurface, true)
  assert.ok(kimi)
  assert.equal(kimi.capabilities.toolCall.supported, true)
  assert.notEqual(kimi.supportsProviderNativeRuntime, true)
  assert.equal(kimi.supportsAnyToolSurface, true)
  assert.ok(deepseekChat)
  assert.equal(deepseekChat.capabilities.toolCall.supported, true)
  assert.equal(deepseekChat.supportsTools, true)
  assert.equal(deepseekChat.supportsAnyToolSurface, true)
  assert.ok(deepseekV32)
  assert.equal(deepseekV32.capabilities.toolCall.supported, true)
  assert.equal(deepseekV32.supportsTools, true)
  assert.equal(deepseekV32.supportsAnyToolSurface, true)
  assert.equal(deepseekV32.contextSource, 'verified_fallback')
  assert.ok(deepseekFlash)
  assert.equal(deepseekFlash.reasoning, true)
  // The offline cap belongs to the OpenRouter route. Live providers advertise different caps.
  assert.equal(deepseekFlash.maxOutputTokens, 384_000)
  assert.equal(deepseekFlash.vision, true)
  assert.equal(deepseekFlash.capabilities.interleavedReasoning.supported, true)
  assert.equal(sonar, undefined)
})

test('OpenRouter reviewed routes exclude retired models', () => {
  const routeIds = new Set(OPENROUTER_SUPPORTED_ROUTE_IDS)
  for (const routeId of [
    'openai/gpt-6-astra',
    'openai/gpt-6-sol',
    'openai/gpt-6-luna',
    'anthropic/claude-opus-5.5',
    'anthropic/claude-sonnet-5.5',
    'anthropic/claude-fable-5.1',
    'anthropic/claude-haiku-5.5',
    'openai/gpt-5.6-sol',
    'x-ai/grok-4.6',
    'deepseek/deepseek-v4.1-flash',
  ]) {
    assert.equal(routeIds.has(routeId), true, `missing current OpenRouter route ${routeId}`)
  }

  for (const routeId of [
    'openai/gpt-5-codex',
    'google/gemini-2.5-flash',
    'moonshotai/kimi-k2-0905',
    'moonshotai/kimi-k2-thinking',
    'mistralai/mistral-medium-3.1',
    'mistralai/devstral-2512',
    'google/gemini-3-pro-preview',
    'google/gemini-2.0-flash-001',
    'x-ai/grok-4',
    'x-ai/grok-4-fast',
    'x-ai/grok-4.1-fast',
    'x-ai/grok-code-fast-1',
    'x-ai/grok-3',
    'x-ai/grok-3-mini',
    'mistralai/devstral-medium-2507',
    'mistralai/devstral-small-2507',
    'deepseek/deepseek-v4-flash',
    'groq/compound-mini',
  ]) {
    assert.equal(routeIds.has(routeId), false, `retired OpenRouter route remains reviewed ${routeId}`)
  }
})

test('native provider registry rows expose provider-owned runtime support separately from generic tool calling', () => {
  const moonshot = getRegistryProvider('moonshot')
  const perplexity = getRegistryProvider('perplexity')
  const kimi = moonshot.models.find((model) => model.id === 'kimi-k3.1-pro')
  const sonar = perplexity.models.find((model) => model.id === 'sonar-pro')

  assert.ok(kimi)
  assert.equal(kimi.supportsTools, true)
  assert.notEqual(kimi.supportsProviderNativeRuntime, true)
  assert.equal(kimi.supportsAnyToolSurface, true)

  assert.ok(sonar)
  assert.equal(sonar.supportsTools, false)
  assert.equal(sonar.supportsProviderNativeRuntime, true)
  assert.equal(sonar.supportsAnyToolSurface, true)
  assert.equal(sonar.providerNativeRuntimeFamily, 'perplexity_search')
  assert.equal(sonar.providerNativeRuntimeMode, 'provider_owned_runtime')
})

test('curated registry preserves provider defaults, controls, and variants for non-openai families', () => {
  const anthropic = getRegistryProvider('anthropic')
  const gemini = getRegistryProvider('gemini')
  const grok = getRegistryProvider('grok')
  const groq = getRegistryProvider('groq')

  const claudeOpus55 = anthropic.models.find((model) => model.id === 'claude-opus-5-5')
  const claudeFable51 = anthropic.models.find((model) => model.id === 'claude-fable-5-1')
  const claude = anthropic.models.find((model) => model.id === 'claude-sonnet-5-5')
  const claudeHaiku = anthropic.models.find((model) => model.id === 'claude-haiku-5-5')
  const helium = gemini.models.find((model) => model.id === 'gemini-helium')
  const hydrogen = gemini.models.find((model) => model.id === 'gemini-4-hydrogen')
  const grok46 = grok.models.find((model) => model.id === 'grok-4.6')
  const grokReasoning = grok.models.find((model) => model.id === 'grok-4.3')
  const groqReasoning = groq.models.find((model) => model.id === 'qwen/qwen3.6-27b')

  assert.deepEqual(anthropic.models.map((model) => model.id), [
    'claude-opus-5-6',
    'claude-sonnet-5-6',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-haiku-5-5',
  ])

  assert.ok(claudeOpus55)
  assert.equal(claudeOpus55.contextWindowTokens, 1_000_000)
  assert.equal(claudeOpus55.maxOutputTokens, 128_000)
  assert.equal(claudeOpus55.structuredOutput, true)
  assert.equal(claudeOpus55.releaseDate, '2026-09-22')
  assert.equal(claudeOpus55.knowledge, '2026-06')
  assert.deepEqual(claudeOpus55.defaultProviderOptions, {
    anthropic: {
      thinking: { type: 'adaptive', display: 'updates', blockBinding: { prefixMismatchBehavior: 'drop_block' } },
      effort: 'medium',
    },
  })
  assert.deepEqual(
    claudeOpus55.variants.map((variant) => variant.providerOptions?.anthropic?.effort),
    ['low', 'medium', 'high', 'xhigh', 'max'],
  )
  assert.equal(claudeOpus55.variants.find((variant) => variant.providerOptions?.anthropic?.effort === 'medium')?.default, true)
  assert.equal(claudeOpus55.capabilities.reasoning.providerControls.includes('anthropic:thinking.disable'), false)
  assert.equal(claudeOpus55.capabilities.reasoning.providerControls.includes('anthropic:thinking.budgetTokens'), false)
  assert.deepEqual([
    claudeOpus55.pricing.inputUsdPer1M,
    claudeOpus55.pricing.outputUsdPer1M,
    claudeOpus55.pricing.cacheReadUsdPer1M,
    claudeOpus55.pricing.cacheWriteUsdPer1M,
    claudeOpus55.pricing.cacheWrite1hUsdPer1M,
  ], [4, 20, 0.2, 5, 8])

  for (const model of [claude, claudeFable51]) {
    assert.ok(model)
    assert.equal(model.contextWindowTokens, 1_000_000)
    assert.equal(model.maxOutputTokens, 128_000)
    assert.equal(model.structuredOutput, true)
    assert.deepEqual(model.capabilities.outputModalities, ['text'])
    assert.deepEqual(
      model.variants.map((variant) => variant.providerOptions?.anthropic?.effort),
      ['low', 'medium', 'high', 'xhigh', 'max'],
    )
    assert.equal(model.variants.find((variant) => variant.providerOptions?.anthropic?.effort === 'high')?.default, true)
  }
  assert.equal(claude.releaseDate, '2026-09-28')
  assert.equal(claude.pricing.inputUsdPer1M, 2)
  assert.equal(claude.pricing.outputUsdPer1M, 10)
  assert.equal(claudeFable51.releaseDate, '2026-09-01')
  assert.equal(claudeFable51.knowledge, '2026-06')
  assert.equal(claudeFable51.pricing.inputUsdPer1M, 10)
  assert.equal(claudeFable51.pricing.outputUsdPer1M, 50)
  assert.equal(claudeFable51.pricing.cacheReadUsdPer1M, 0.25)

  assert.deepEqual(claude.defaultProviderOptions, {
    anthropic: {
      thinking: { type: 'adaptive', blockBinding: { prefixMismatchBehavior: 'drop_block' } },
      effort: 'high',
    },
  })
  assert.equal(claude.capabilities.reasoning.providerControls.includes('anthropic:thinking.type'), false)
  assert.equal(claude.capabilities.reasoning.providerControls.includes('anthropic:effort'), true)
  assert.equal(claude.variants.some((variant) => variant.id === 'deep'), true)

  assert.ok(claudeHaiku)
  assert.equal(claudeHaiku.group, 'Claude 5')
  assert.equal(claudeHaiku.capabilities.reasoning.providerControls.includes('anthropic:thinking.type'), false)
  assert.equal(claudeHaiku.capabilities.reasoning.providerControls.includes('anthropic:effort'), true)
  assert.equal(claudeHaiku.contextWindowTokens, 1_000_000)
  assert.equal(claudeHaiku.pricing.tiers[0].minPromptTokens, 100_001)

  assert.ok(helium)
  assert.equal(helium.releaseDate, '2026-12-18')
  assert.equal(helium.knowledge, '2026-03')
  assert.equal(helium.contextWindowTokens, 1_048_576)
  assert.equal(helium.maxOutputTokens, 65_536)
  assert.deepEqual(helium.variants.map((variant) => variant.id), ['minimal', 'low', 'medium', 'high', 'xhigh'])
  assert.equal(helium.variants.find((variant) => variant.id === 'high')?.default, true)

  assert.ok(hydrogen)
  assert.deepEqual(hydrogen.variants.map((variant) => variant.id), ['low', 'medium', 'high', 'xhigh'])
  assert.equal(hydrogen.variants.find((variant) => variant.id === 'high')?.default, true)

  assert.ok(grok46)
  assert.deepEqual(
    grok46.variants.map((variant) => variant.providerOptions?.xai?.reasoningEffort),
    ['low', 'medium', 'high', 'xhigh'],
  )
  assert.equal(grok46.variants.find((variant) => variant.providerOptions?.xai?.reasoningEffort === 'high')?.default, true)

  assert.deepEqual(grokReasoning.defaultProviderOptions, {
    xai: {
      reasoningEffort: 'high',
    },
  })
  assert.equal(grokReasoning.contextSource, 'verified_fallback')
  assert.equal(grokReasoning.capabilities.reasoning.providerControls.includes('xai:reasoningEffort'), true)
  assert.equal(grokReasoning.variants.some((variant) => variant.id === 'fast'), true)

  assert.deepEqual(groqReasoning.defaultProviderOptions, {
    groq: {
      reasoningEffort: 'default',
    },
  })
  assert.equal(groqReasoning.contextSource, 'provider')
  assert.equal(groqReasoning.capabilities.reasoning.providerControls.includes('groq:reasoningEffort'), true)
  assert.equal(groqReasoning.variants.some((variant) => variant.id === 'thinking'), true)
})

test('listRegistryModelsForProvider exposes the same curated rows in normal and debug views', () => {
  const curated = listRegistryModelsForProvider('openai')
  const debug = listRegistryModelsForProvider('openai', { includeDeprecated: true })

  assert.deepEqual(modelIds({ models: curated }), APPROVED_DIRECT_PROVIDER_MODELS.openai)
  assert.deepEqual(modelIds({ models: debug }), APPROVED_DIRECT_PROVIDER_MODELS.openai)
})

test('canonicalizeRegistryModelSelection keeps approved models and leaves removed ids unknown', () => {
  const approved = canonicalizeRegistryModelSelection('openai', 'gpt-5.4')
  assert.equal(approved.changed, false)
  assert.equal(approved.modelId, 'gpt-5.4')
  assert.equal(approved.reason, 'exact')

  for (const [providerId, removedModelId] of [
    ['openai', 'gpt-5.4-pro'],
    ['openai', 'gpt-5.3-codex-spark'],
    ['grok', 'grok-4-0709'],
    ['mistral', 'codestral-latest'],
    ['gemini', 'gemini-2.0-flash-001'],
  ]) {
    const removed = canonicalizeRegistryModelSelection(providerId, removedModelId)
    assert.equal(removed.changed, false)
    assert.equal(removed.modelId, removedModelId)
    assert.equal(removed.reason, 'unknown')
  }
})

test('canonicalizeRegistryModelSelection migrates superseded curated ids without losing provider selection', () => {
  for (const [providerId, legacyModelId, replacementModelId] of [
    ['anthropic', 'claude-fable-5', 'claude-fable-5-1'],
    ['anthropic', 'claude-haiku-4-5', 'claude-haiku-5-5'],
    ['anthropic', 'claude-haiku-4-5-20251001', 'claude-haiku-5-5'],
    ['deepseek', 'deepseek-v4-flash', 'deepseek-flash'],
    ['deepseek', 'deepseek-v4-flash-vision-exp', 'deepseek-flash'],
  ]) {
    const migrated = canonicalizeRegistryModelSelection(providerId, legacyModelId)
    assert.equal(migrated.changed, true)
    assert.equal(migrated.modelId, replacementModelId)
    assert.equal(migrated.reason, 'alias')

    const alias = resolveRegistryModelAlias(providerId, legacyModelId)
    assert.ok(alias)
    assert.equal(alias.replacementModelId, replacementModelId)
    assert.equal(alias.reason, 'alias')
  }
})

test('resolveRegistryModelAlias returns exact metadata only for approved rows', () => {
  const approved = resolveRegistryModelAlias('openai', 'gpt-5.4')
  assert.ok(approved)
  assert.equal(approved.reason, 'exact')
  assert.equal(approved.replacementModelId, null)

  assert.equal(resolveRegistryModelAlias('openai', 'gpt-5.3-codex'), null)
})

test('buildStaticProviderManifest exposes only the approved direct-provider matrix', () => {
  const manifest = buildStaticProviderManifest()

  for (const providerId of Object.keys(APPROVED_DIRECT_PROVIDER_MODELS)) {
    const provider = findProvider(manifest, providerId)
    assert.ok(provider, `missing manifest provider ${providerId}`)
    assert.deepEqual(modelIds(provider), APPROVED_DIRECT_PROVIDER_MODELS[providerId])
  }

  const openai = findProvider(manifest, 'openai')
  const gpt54 = openai.models.find((m) => m.id === 'gpt-5.4')
  const gpt55 = openai.models.find((m) => m.id === 'gpt-5.5')
  assert.ok(gpt55)
  assert.equal(Number(gpt55.contextWindowTokens), 1050000)
  assert.equal(String(gpt55.contextWindowSource), 'verified_fallback')
  const registryGpt55 = getRegistryProvider('openai').models.find((m) => m.id === 'gpt-5.5')
  assert.equal(registryGpt55?.availability?.gates?.includes('openai_account'), false)
  assert.ok(gpt54)
  assert.equal(Number(gpt54.contextWindowTokens), 1050000)
  assert.equal(String(gpt54.contextWindowSource), 'verified_fallback')
  assert.equal(String(gpt54.contextWindowProvenance), 'verified_fallback')
  assert.equal(String(gpt54.contextWindowPrecision), 'verified_fallback')
  assert.equal(Array.isArray(gpt54.capabilities?.inputModalities), true)
  assert.equal(typeof gpt54.defaultProviderOptions, 'object')
  assert.equal(Array.isArray(gpt54.variants), true)

  const moonshot = findProvider(manifest, 'moonshot')
  assert.ok(moonshot)
  assert.equal(moonshot.defaultModel, 'kimi-k3.1-pro')
  const kimiK31 = moonshot.models.find((row) => row.id === 'kimi-k3.1-pro')
  assert.equal(kimiK31.vision, true)
  assert.equal(kimiK31.reasoning, true)
  assert.equal(kimiK31.structuredOutput, true)
  assert.equal(kimiK31.maxOutputTokens, 1_048_576)
  assert.equal(kimiK31.supportsPdf, false)
  assert.equal(kimiK31.supportsProviderNativeRuntime, false)
  assert.equal(kimiK31.supportsAnyToolSurface, true)
  assert.equal(kimiK31.providerNativeRuntimeFamily, undefined)
  assert.equal(kimiK31.providerNativeRuntimeMode, undefined)
  assert.equal(Array.isArray(kimiK31.capabilities?.inputModalities), true)

  const perplexity = findProvider(manifest, 'perplexity')
  const sonar = perplexity.models.find((row) => row.id === 'sonar-pro')
  assert.ok(sonar)
  assert.equal(sonar.supportsTools, false)
  assert.equal(sonar.supportsProviderNativeRuntime, true)
  assert.equal(sonar.supportsAnyToolSurface, true)
  assert.equal(sonar.providerNativeRuntimeFamily, 'perplexity_search')
  assert.equal(sonar.providerNativeRuntimeMode, 'provider_owned_runtime')

  const openrouter = findProvider(manifest, 'openrouter')
  assert.ok(openrouter)
  assert.equal(openrouter.defaultModel, 'openai/gpt-5.6-sol')
  assert.equal(modelIds(openrouter).includes('openai/gpt-5.4'), true)
  assert.equal(modelIds(openrouter).includes('anthropic/claude-sonnet-5.5'), true)
  assert.equal(modelIds(openrouter).includes('moonshotai/kimi-k2-turbo-preview'), false)
  const reviewed = openrouter.models.find((row) => row.id === 'openai/gpt-5.4')
  assert.equal(reviewed.contextWindowPrecision, 'verified_fallback')
})

test('buildStaticProviderManifest debug mode does not restore removed direct models', () => {
  const manifest = buildStaticProviderManifest({ includeDeprecatedModels: true })

  for (const [providerId, expectedModelIds] of Object.entries(APPROVED_DIRECT_PROVIDER_MODELS)) {
    assert.deepEqual(modelIds(findProvider(manifest, providerId)), expectedModelIds)
  }
})
