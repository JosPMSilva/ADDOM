import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-paused-providers-'))
process.env.NODE_ENV = 'test'
process.env.ADDOM_USER_DATA_PATH = userDataPath

const {
  PAUSED_PROVIDER_IDS,
  isProviderHidden,
  listHiddenProviderIds,
  normalizeModelCatalogVisibility,
} = await import('../../src/common/api-clients/model-catalog-visibility-settings.mjs')
const { validateAdvancedConfigTomlObject } = await import('../../src/main/advanced-config-schema.mjs')
const { __testVaultHandlerInternals, resolveVaultGetLocalProvidersResponse } = await import('../../src/main/ipc-handlers/vault-handler-helpers.mjs')
const { buildAgentRouteCatalog } = await import('../../src/main/moa/agent-route-catalog.mjs')
const { buildAgentCatalogSnapshot } = await import('../../src/main/moa/agent-catalog-service.mjs')
const { resolveProviderCredentialReadiness } = await import('../../src/main/moa/provider-credential-readiness.mjs')

test.after(() => fs.rmSync(userDataPath, { recursive: true, force: true }))

const showGroq = { pausedProviders: { groq: true } }

test('Groq, Perplexity and LM Studio are paused by default and each can be shown again', () => {
  assert.deepEqual(PAUSED_PROVIDER_IDS, ['groq', 'perplexity', 'lmstudio'])
  assert.deepEqual(normalizeModelCatalogVisibility({}).pausedProviders, { groq: false, perplexity: false, lmstudio: false })
  assert.deepEqual(listHiddenProviderIds(), ['groq', 'perplexity', 'lmstudio'])
  assert.deepEqual(listHiddenProviderIds(showGroq), ['perplexity', 'lmstudio'])
  assert.equal(isProviderHidden('lmstudio'), true)
  assert.equal(isProviderHidden('ollama'), false)
  assert.equal(isProviderHidden('Groq'), true)
  assert.equal(isProviderHidden('groq', showGroq), false)
  assert.equal(isProviderHidden('deepseek'), false)
  // Only the paused providers can be listed; other ids are dropped.
  assert.deepEqual(normalizeModelCatalogVisibility({ pausedProviders: { deepseek: true, groq: 'yes' } }).pausedProviders,
    { groq: false, perplexity: false, lmstudio: false })
})

test('advanced.toml shows a paused provider again', () => {
  const result = validateAdvancedConfigTomlObject({ model_catalog: { paused_providers: { groq: true, perplexity: false, lmstudio: true } } })
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.overlay.modelCatalogVisibility.pausedProviders, { groq: true, perplexity: false, lmstudio: true })
})

function vaultDeps(settings = {}) {
  return {
    listConfiguredProviders: () => ({ groq: true, perplexity: true, deepseek: true }),
    getProviderManifest: async () => [
      { id: 'openai', label: 'OpenAI', type: 'remote' },
      { id: 'deepseek', label: 'DeepSeek', type: 'remote' },
      { id: 'groq', label: 'Groq', type: 'remote' },
      { id: 'perplexity', label: 'Perplexity', type: 'remote' },
    ],
    getProviderModels: async ({ providerId }) => [{ id: `${providerId}-model` }],
    getKey: () => '',
    getSettings: () => settings,
    getOpenAIAccountState: () => ({ sessionSummary: { availability: { supported: false } } }),
    getCursorAgentState: () => ({ runtime: { status: 'runtime_missing' }, account: { status: 'unauthenticated' } }),
  }
}

test('the provider list leaves out paused providers but keeps their stored keys', async () => {
  const hidden = await __testVaultHandlerInternals.resolveVaultGetProvidersResponse({}, vaultDeps())
  assert.deepEqual(hidden.map(provider => provider.id).filter(id => id !== 'cursor'), ['openai', 'deepseek'])

  const shown = await __testVaultHandlerInternals.resolveVaultGetProvidersResponse({},
    vaultDeps({ modelCatalogVisibility: showGroq }))
  const groq = shown.find(provider => provider.id === 'groq')
  assert.equal(groq?.hasApiKey, true)
  assert.equal(shown.some(provider => provider.id === 'perplexity'), false)
})

test('model lists for a paused provider come back empty', async () => {
  const deps = vaultDeps()
  assert.deepEqual(await __testVaultHandlerInternals.resolveVaultGetProviderModelsResponse({ providerId: 'perplexity' }, deps), [])
  assert.deepEqual((await __testVaultHandlerInternals.resolveVaultGetProviderModelsResponse({ providerId: 'deepseek' }, deps))
    .map(model => model.id), ['deepseek-model'])
  const shown = vaultDeps({ modelCatalogVisibility: showGroq })
  assert.deepEqual((await __testVaultHandlerInternals.resolveVaultGetProviderModelsResponse({ providerId: 'groq' }, shown))
    .map(model => model.id), ['groq-model'])
})

test('agents never route to a paused provider, even one a preset names', () => {
  const ready = () => ({ ready: true })
  const routes = buildAgentRouteCatalog({ resolveReadiness: ready, hiddenProviderIds: ['groq', 'perplexity'],
    moaRoles: [{ providerId: 'perplexity', model: 'sonar-pro' }] })
  assert.equal(routes.some(route => ['groq', 'perplexity'].includes(route.provider_id)), false)
  assert.equal(buildAgentRouteCatalog({ resolveReadiness: ready, hiddenProviderIds: ['perplexity'] })
    .some(route => route.provider_id === 'groq'), true)

  const snapshot = buildAgentCatalogSnapshot({ resolveReadiness: ready, hiddenProviderIds: ['groq', 'perplexity'],
    moaRoles: [{ roleKey: 'search', name: 'Search', providerId: 'perplexity', model: 'sonar-pro' }] })
  assert.equal(snapshot.roles[0].status, 'unavailable')
  assert.equal(snapshot.roles[0].readiness_reason, 'provider_paused')
})

test('agent readiness refuses a paused provider before checking its key', () => {
  const paused = resolveProviderCredentialReadiness('groq', { getApiKey: () => 'stored-key', hiddenProviderIds: ['groq'] })
  assert.equal(paused.ready, false)
  assert.equal(paused.code, 'provider_paused')
  assert.equal(paused.apiKey, '')
  assert.equal(resolveProviderCredentialReadiness('groq', { getApiKey: () => 'stored-key', hiddenProviderIds: [] }).ready, true)
  // With no override, the default settings keep both providers paused.
  assert.equal(resolveProviderCredentialReadiness('perplexity', { getApiKey: () => 'stored-key' }).code, 'provider_paused')
})

test('the local provider list leaves out LM Studio while it is paused', async () => {
  const deps = (settings = {}) => ({
    getProviderManifest: async () => [
      { id: 'openai', type: 'remote' },
      { id: 'lmstudio', type: 'local' },
      { id: 'ollama', type: 'local' },
    ],
    getSettings: () => settings,
  })
  assert.deepEqual((await resolveVaultGetLocalProvidersResponse(deps()))
    .map(provider => provider.id), ['ollama'])
  const shown = await resolveVaultGetLocalProvidersResponse(
    deps({ modelCatalogVisibility: { pausedProviders: { lmstudio: true } } }))
  assert.deepEqual(shown.map(provider => provider.id), ['lmstudio', 'ollama'])
})
