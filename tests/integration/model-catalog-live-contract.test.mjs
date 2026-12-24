import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getGeneratedModelCatalogModelLookup,
  getGeneratedModelCatalogProviderLookup,
  getMergedModelCatalogSnapshot,
  getModelCatalogProvider,
  getModelCatalogProviderLogo,
  listModelCatalogProviders,
} from '../../src/common/api-clients/model-catalog.mjs'

test('real merged model catalog keeps curated defaults for remote providers', () => {
  const openai = getModelCatalogProvider('openai')
  const anthropic = getModelCatalogProvider('anthropic')
  const gemini = getModelCatalogProvider('google')
  const moonshot = getModelCatalogProvider('moonshot')
  const grok = getModelCatalogProvider('grok')
  const deepseek = getModelCatalogProvider('deepseek')
  const openrouter = getModelCatalogProvider('openrouter')

  assert.ok(openai)
  assert.equal(openai.defaultModel, 'gpt-6-luna')
  assert.ok(anthropic)
  assert.equal(anthropic.defaultModel, 'claude-sonnet-5-6')
  assert.ok(gemini)
  assert.equal(gemini.defaultModel, 'gemini-helium')
  assert.equal(moonshot.defaultModel, 'kimi-k3.1-pro')
  assert.equal(grok.defaultModel, 'grok-4.7')
  assert.equal(deepseek.defaultModel, 'deepseek-flash')
  assert.ok(openrouter)
  assert.equal(openrouter.defaultModel, 'openai/gpt-5.6-sol')
})

test('real merged model catalog keeps local providers in the provider list', () => {
  const providers = listModelCatalogProviders()
  const providerIds = providers.map((provider) => provider.providerId)
  const ollama = getModelCatalogProvider('ollama')
  const lmstudio = getModelCatalogProvider('lmstudio')

  assert.equal(providerIds.includes('ollama'), true)
  assert.equal(providerIds.includes('lmstudio'), true)
  assert.ok(ollama)
  assert.equal(ollama.noKeyRequired, true)
  assert.equal(ollama.availability.requiresKey, false)
  assert.ok(lmstudio)
  assert.equal(lmstudio.noKeyRequired, true)
  assert.equal(lmstudio.availability.requiresKey, false)
  assert.ok(getMergedModelCatalogSnapshot().length >= 10)
})

test('real generated catalog artifacts resolve provider/model lookup and logo entries', () => {
  const openaiLookup = getGeneratedModelCatalogProviderLookup('openai')
  const geminiAliasLookup = getGeneratedModelCatalogProviderLookup('google')
  const openaiLogo = getModelCatalogProviderLogo('openai')
  const geminiLogo = getModelCatalogProviderLogo('google')
  const gpt54Lookup = getGeneratedModelCatalogModelLookup('openai', 'gpt-5.4')

  assert.equal(openaiLookup?.sourceFile, 'providers/openai/provider.toml')
  assert.equal(geminiAliasLookup?.sourceFile, 'providers/google/provider.toml')
  assert.equal(openaiLogo?.path, 'provider-logos/openai.svg')
  assert.equal(geminiLogo?.path, 'provider-logos/gemini.svg')
  assert.equal(gpt54Lookup?.sourceFile, 'providers/openai/models/gpt-5.4.toml')
})
