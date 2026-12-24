import test from 'node:test'
import assert from 'node:assert/strict'
import { getAgentProviderManifest } from '../../src/main/moa/agent-provider-manifest.mjs'
import { __resetDynamicModelCache } from '../../src/main/api-clients/ai-provider-capability-probes.mjs'

test('agent discovery includes API-key models and preserves other discovered providers', async () => {
  const original = [{ id: 'openai', models: [{ id: 'curated' }] }, { id: 'ollama', models: [{ id: 'installed' }] }]
  const result = await getAgentProviderManifest({ getApiKey: () => 'configured-key',
    readManifest: async () => original,
    readModels: async options => { assert.equal(options.providerId, 'openai'); return [{ id: 'dynamic' }] },
  })
  assert.deepEqual(result[0].models, [{ id: 'dynamic' }])
  assert.equal(result[1], original[1])
  assert.equal(original[0].models[0].id, 'curated')
})

test('account mode makes no API-key discovery request; failed discovery retains the known catalog', async () => {
  const manifest = [{ id: 'openai', models: [{ id: 'curated' }] }]
  const account = await getAgentProviderManifest({ getApiKey: () => '', readManifest: async () => manifest,
    readModels: async () => { assert.fail('Account route must not call the API-key models endpoint') },
  })
  assert.deepEqual(account, manifest)
  const fallback = await getAgentProviderManifest({ getApiKey: () => 'key', readManifest: async () => manifest,
    readModels: async () => { throw new Error('Discovery unavailable') },
  })
  assert.deepEqual(fallback, manifest)
})

test('local-only agent discovery does not contact unconfigured remote providers', async (t) => {
  const urls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input)
    urls.push(url)
    const payload = url.pathname === '/api/tags' ? { models: [{ name: 'fixture/ollama' }] }
      : { data: [{ id: 'fixture/lm' }] }
    return new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } })
  })
  __resetDynamicModelCache()
  try {
    const manifest = await getAgentProviderManifest({ getApiKey: () => '' })
    assert.ok(manifest.some(provider => provider.id === 'ollama' && provider.localAvailable))
    assert.ok(urls.length > 0)
    assert.ok(urls.every(url => url.hostname === 'localhost'), 'only local model servers should be queried')
  } finally { __resetDynamicModelCache() }
})

test('OpenRouter discovery follows its selected credential readiness', async () => {
  for (const configured of [false, true]) {
    await getAgentProviderManifest({
      getApiKey: provider => provider === 'openrouter' && configured ? 'configured-key' : '',
      readManifest: async options => { assert.equal(options.discoverOpenRouter, configured); return [] },
    })
  }
  await getAgentProviderManifest({ getApiKey: () => { throw new Error('Vault locked') },
    readManifest: async options => { assert.equal(options.discoverOpenRouter, false); return [] },
  })
})
