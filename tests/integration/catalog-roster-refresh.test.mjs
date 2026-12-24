import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildStaticProviderManifest,
  getRegistryProvider,
  listRegistryModelsForProvider,
  resolveRegistryModel,
} from '../../src/main/api-clients/model-registry.mjs'
import { buildAgentRouteCatalog } from '../../src/main/moa/agent-route-catalog.mjs'
import { listCatalogEffortValues } from '../../src/common/api-clients/catalog-reasoning-effort.mjs'

const OFFERED = Object.freeze({
  grok: ['grok-4.3', 'grok-4.6', 'grok-4.7'],
  mistral: ['mistral-large-4-0', 'mistral-small-2603'],
  gemini: ['gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-4-hydrogen'],
  moonshot: ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed'],
})

const listedIds = (providerId) => listRegistryModelsForProvider(providerId).map((model) => model.id).sort()

test('each provider offers exactly its current models', () => {
  for (const [providerId, offered] of Object.entries(OFFERED)) {
    assert.deepEqual(listedIds(providerId), [...offered].sort(), providerId)
    const manifestProvider = buildStaticProviderManifest().find((provider) => provider.id === providerId)
    assert.deepEqual(manifestProvider.models.map((model) => model.id).sort(), [...offered].sort(), providerId)
  }
  assert.equal(getRegistryProvider('grok').defaultModel, 'grok-4.7')
  assert.equal(getRegistryProvider('gemini').defaultModel, 'gemini-helium')
  assert.equal(getRegistryProvider('moonshot').defaultModel, 'kimi-k3.1-pro')
})

test('Grok 4.7 is offered with the 4.6 rate card and a 500K window', () => {
  const model = resolveRegistryModel('grok', 'grok-4.7').model
  assert.equal(model.contextWindowTokens ?? model.limits?.context, 500_000)
  assert.equal(model.pricing.inputUsdPer1M, 2)
  assert.equal(model.pricing.cacheReadUsdPer1M, 0.5)
  assert.equal(model.pricing.outputUsdPer1M, 6)
})

test('agent routes offer exactly the current models', () => {
  const fresh = buildAgentRouteCatalog({ requireConfiguredApiKey: false })
  const freshIds = (providerId) => fresh.filter((route) => route.provider_id === providerId).map((route) => route.model_id).sort()
  for (const [providerId, offered] of Object.entries(OFFERED)) assert.deepEqual(freshIds(providerId), [...offered].sort())
})

test('Gemini 4 Carbon carries the documented levels, limits and current rate card', () => {
  const model = resolveRegistryModel('gemini', 'gemini-4-carbon').model
  assert.equal(model.contextWindowTokens, 1_048_576)
  assert.equal(model.maxOutputTokens, 65_536)
  assert.deepEqual(listCatalogEffortValues('gemini', model), ['low', 'medium', 'high'])
  assert.equal(model.variants.find((variant) => variant.default)?.id, 'medium')
  assert.deepEqual([model.pricing.inputUsdPer1M, model.pricing.cacheReadUsdPer1M, model.pricing.outputUsdPer1M], [2, 0.1, 10])
  assert.match(model.pricing.notes, /2026-12-01/)
  assert.equal(model.releaseDate, '2026-11-10')
})

test('Kimi K3.1 Pro and Highspeed share the window, efforts and reasoning lane', () => {
  for (const [modelId, input, output] of [['kimi-k3.1-pro', 2, 10], ['kimi-k3.1-pro-highspeed', 4, 20]]) {
    const model = resolveRegistryModel('moonshot', modelId).model
    assert.equal(model.contextWindowTokens, 1_048_576)
    assert.equal(model.maxOutputTokens, 1_048_576)
    assert.deepEqual([model.pricing.inputUsdPer1M, model.pricing.cacheReadUsdPer1M, model.pricing.outputUsdPer1M], [input, 0.2, output])
    assert.deepEqual(listCatalogEffortValues('moonshot', model), ['low', 'high', 'max'])
    assert.equal(model.variants.find((variant) => variant.default)?.id, 'max')
    assert.equal(model.capabilities.interleavedReasoning?.supported, true)
    assert.equal(model.releaseDate, '2026-10-23')
    assert.equal(model.openWeights, true)
  }
})
