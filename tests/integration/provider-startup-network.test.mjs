import test from 'node:test'
import assert from 'node:assert/strict'
import { getProviderManifest, getProviderModels, __resetDynamicModelCache } from '../../src/main/api-clients/ai-provider.mjs'
import { resolveVaultGetProvidersResponse } from '../../src/main/ipc-handlers/vault-handler-helpers.mjs'

test('a keyless provider manifest uses the bundled remote catalog and contacts only local servers', async () => {
  const originalFetch = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return new Response(JSON.stringify({ data: [], models: [] }), { status: 200 })
  }
  __resetDynamicModelCache()
  try {
    const providers = await getProviderManifest({ forceRefresh: true })
    assert.ok(providers.find((provider) => provider.id === 'openrouter').models.length > 0)
    assert.ok(urls.length > 0)
    assert.ok(urls.every((url) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname)))
    await getProviderManifest({ discoverOpenRouter: true, forceRefresh: true })
    assert.equal(urls.filter((url) => new URL(url).hostname === 'openrouter.ai').length, 1)
    await getProviderModels({ providerId: 'openrouter', forceRefresh: true })
    assert.equal(urls.filter((url) => new URL(url).hostname === 'openrouter.ai').length, 2)
  } finally {
    globalThis.fetch = originalFetch
    __resetDynamicModelCache()
  }
})

test('startup enables OpenRouter discovery only for a configured OpenRouter credential', async () => {
  let configured = {}
  const calls = []
  const deps = {
    listConfiguredProviders: () => configured,
    getProviderManifest: async (options) => { calls.push(options); return [] },
    getSettings: () => ({}),
    getOpenAIAccountState: () => ({}),
    getCursorAgentState: () => ({}),
  }
  await resolveVaultGetProvidersResponse({}, deps)
  configured = { openai: true }
  await resolveVaultGetProvidersResponse({}, deps)
  configured = { openrouter: true }
  await resolveVaultGetProvidersResponse({}, deps)
  assert.deepEqual(calls.map((options) => options.discoverOpenRouter), [false, false, true])
})
