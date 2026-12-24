import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeProviderRuntimeSettings } from '../../src/common/api-clients/openai-runtime-types.mjs'
import { listCatalogEffortValues, normalizeCatalogReasoningEffort } from '../../src/common/api-clients/catalog-reasoning-effort.mjs'
import { resolveRegistryModel } from '../../src/common/api-clients/model-registry.mjs'

const values = (providerId, modelId) => listCatalogEffortValues(providerId, resolveRegistryModel(providerId, modelId)?.model)

test('each catalog route lists the effort values its model offers', () => {
  assert.deepEqual(values('deepseek', 'deepseek-flash'), ['none', 'low', 'high', 'max'])
  assert.deepEqual(values('groq', 'qwen/qwen3.6-27b'), ['none', 'default'])
  assert.deepEqual(values('gemini', 'gemini-helium'), ['minimal', 'low', 'medium', 'high', 'xhigh'])
  assert.deepEqual(values('gemini', 'gemini-4-hydrogen'), ['low', 'medium', 'high', 'xhigh'])
  assert.deepEqual(values('gemini', 'gemini-4-carbon'), ['low', 'medium', 'high'])
  assert.deepEqual(values('mistral', 'mistral-large-latest'), [])
  assert.deepEqual(values('deepseek', 'not-a-model'), [])
})

test('settings keep a chosen catalog effort next to the compact-at value', () => {
  const settings = normalizeProviderRuntimeSettings({
    deepseek: { reasoningEffort: 'none', autoCompactTokenLimit: 300_000 },
    gemini: { reasoningEffort: 'HIGH' },
    moonshot: { reasoningEffort: 'max' },
    ollama: { reasoningEffort: 'high' },
    lmstudio: { reasoningEffort: 'custom-effort' },
    groq: { reasoningEffort: 'bogus' },
  })
  assert.deepEqual(settings.deepseek, { autoCompactTokenLimit: 300_000, reasoningEffort: 'none' })
  assert.deepEqual(settings.gemini, { reasoningEffort: 'high' })
  assert.equal(settings.moonshot.reasoningEffort, 'max')
  assert.equal(settings.ollama.reasoningEffort, 'high')
  assert.equal(settings.lmstudio.reasoningEffort, 'custom-effort')
  assert.equal(settings.groq, undefined, 'an unknown value is dropped')
  assert.equal(normalizeCatalogReasoningEffort('provider_default'), 'provider_default')
})
