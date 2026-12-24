import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveVaultGetLocalProvidersResponse } from '../../src/main/ipc-handlers/vault-handler-helpers.mjs'
import { __resetDynamicModelCache } from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import useVaultStore from '../../src/renderer/store/useVaultStore.js'
import { providerIsUsable } from '../../src/common/api-clients/provider-readiness.mjs'

test('local-only discovery reaches Ollama and leaves paused LM Studio alone, with no remote catalog or account requests', async (t) => {
  const urls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input)
    urls.push(url)
    assert.equal(url.hostname, 'localhost')
    const payload = url.pathname === '/v1/models' ? { data: [{ id: 'fixture/lm' }] }
      : url.pathname === '/api/tags' ? { models: [{ name: 'fixture/ollama' }] } : {}
    return new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } })
  })
  __resetDynamicModelCache()
  try {
    const locals = await resolveVaultGetLocalProvidersResponse()
    assert.deepEqual(locals.map((provider) => provider.id), ['ollama'])
    assert.ok(locals.every((provider) => provider.localAvailable && provider.models.length === 1))
    assert.equal(urls.some((url) => url.port === '1234'), false)
    assert.ok(urls.some((url) => url.pathname === '/api/tags'))
  } finally { __resetDynamicModelCache() }
})

test('simultaneous picker/settings discovery updates unselected providers and preserves remote state', async () => {
  const previousWindow = globalThis.window
  const previousState = useVaultStore.getState()
  const remote = { id: 'openai', hasKey: true, models: [{ id: 'remote' }] }
  let resolve, requests = 0
  globalThis.window = { addom: { vault: { getLocalProviders: () => {
    requests++
    return new Promise((done) => { resolve = done })
  } } } }
  useVaultStore.setState({ providers: [remote,
    { id: 'lmstudio', noKeyRequired: true, localAvailable: false, defaultModel: '', models: [] },
    { id: 'ollama', noKeyRequired: true, localAvailable: false, defaultModel: '', models: [] },
  ] })
  try {
    const first = useVaultStore.getState().refreshLocalProviders()
    const second = useVaultStore.getState().refreshLocalProviders()
    resolve([{ id: 'lmstudio', localAvailable: true, defaultModel: 'fixture/lm', models: [{ id: 'fixture/lm' }] },
      { id: 'ollama', localAvailable: false, defaultModel: '', models: [] }])
    await Promise.all([first, second])
    assert.equal(requests, 1)
    const providers = useVaultStore.getState().providers
    assert.equal(providers[0], remote)
    assert.equal(providers[1].localAvailable, true)
    assert.equal(providers[1].defaultModel, 'fixture/lm')
    assert.equal(providers[1].noKeyRequired, true)
    const third = useVaultStore.getState().refreshLocalProviders()
    resolve([{ id: 'lmstudio', localAvailable: true, defaultModel: 'fixture/lm', models: [{ id: 'fixture/lm' }] },
      { id: 'ollama', localAvailable: false, defaultModel: '', models: [] }])
    await third
    assert.equal(requests, 2, 'reopening discovers again')
    assert.equal(useVaultStore.getState().providers, providers, 'unchanged discovery does not notify')
    // A server that starts later with nothing pulled is running but has no model to use.
    const fourth = useVaultStore.getState().refreshLocalProviders()
    resolve([{ id: 'lmstudio', localAvailable: true, defaultModel: 'fixture/lm', models: [{ id: 'fixture/lm' }] },
      { id: 'ollama', localAvailable: true, defaultModel: '', models: [], modelSource: 'dynamic' }])
    await fourth
    const ollama = useVaultStore.getState().providers[2]
    assert.equal(ollama.localAvailable, true)
    assert.equal(providerIsUsable(ollama), false)
  } finally {
    useVaultStore.setState(previousState, true)
    globalThis.window = previousWindow
  }
})

test('a provider read that throws at once still clears its load, so the next load reads again', async () => {
  const previousWindow = globalThis.window
  const previousState = useVaultStore.getState()
  let reads = 0
  globalThis.window = { addom: { vault: { getProviders: () => { reads++; if (reads === 1) throw new Error('bridge not ready'); return Promise.resolve([{ id: 'openai' }]) } } } }
  useVaultStore.setState({ loadProvidersInFlight: null, providers: [], loaded: false })
  try {
    await useVaultStore.getState().loadProviders()
    assert.equal(useVaultStore.getState().loadProvidersInFlight, null)
    await useVaultStore.getState().loadProviders()
    assert.equal(reads, 2)
    assert.deepEqual(useVaultStore.getState().providers, [{ id: 'openai' }])
  } finally {
    globalThis.window = previousWindow
    useVaultStore.setState(previousState, true)
  }
})
