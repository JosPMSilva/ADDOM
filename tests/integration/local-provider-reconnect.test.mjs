import test from 'node:test'
import assert from 'node:assert/strict'
import useVaultStore from '../../src/renderer/store/useVaultStore.js'
import { startLocalProviderRefresh } from '../../src/renderer/components/chat/use-local-provider-refresh.mjs'
import {
  resolveProviderCapabilities,
  __resetDynamicModelCache,
} from '../../src/main/api-clients/ai-provider-capability-probes.mjs'

test('a stopped local provider becomes usable and refreshes its models without reloading remote providers', async () => {
  const originalWindow = globalThis.window
  let running = false
  let modelReads = 0
  globalThis.window = {
    addom: {
      vault: {
        getModelCapabilities: async () => ({ probeFailed: !running, source: running ? 'provider_default' : 'unknown' }),
        getProviderModels: async () => {
          modelReads += 1
          return [{ id: 'fixture/local', contextWindow: 8192 }]
        },
      },
    },
  }
  useVaultStore.setState({
    providers: [
      { id: 'lmstudio', noKeyRequired: true, localAvailable: false, models: [] },
      { id: 'openai', models: [] },
    ],
  })
  try {
    await useVaultStore.getState().refreshLocalProvider('lmstudio', 'fixture/local')
    assert.equal(useVaultStore.getState().providers[0].localAvailable, false)
    running = true
    await useVaultStore.getState().refreshLocalProvider('lmstudio', 'fixture/local')
    assert.equal(useVaultStore.getState().providers[0].localAvailable, true)
    assert.equal(useVaultStore.getState().providers[0].models[0].contextWindow, 8192)
    assert.equal(modelReads, 1)
    assert.equal(useVaultStore.getState().providers[1].id, 'openai')
    running = false
    await useVaultStore.getState().refreshLocalProvider('lmstudio', 'fixture/local')
    assert.equal(useVaultStore.getState().providers[0].localAvailable, false)
  } finally {
    globalThis.window = originalWindow
    useVaultStore.setState({ providers: [] })
  }
})

test('unchanged local discovery preserves provider references and does not notify subscribers', async () => {
  const originalWindow = globalThis.window
  const models = [{ id: 'fixture/local', contextWindow: 8192 }]
  globalThis.window = { addom: { vault: {
    getModelCapabilities: async () => ({ supportsTools: true }),
    getProviderModels: async () => models.map((model) => ({ ...model })),
  } } }
  useVaultStore.setState({ providers: [{ id: 'ollama', localAvailable: true, models }] })
  const before = useVaultStore.getState().providers
  let notifications = 0
  const unsubscribe = useVaultStore.subscribe(() => { notifications += 1 })
  try {
    await useVaultStore.getState().refreshLocalProvider('ollama', 'fixture/local')
    assert.equal(useVaultStore.getState().providers, before)
    assert.equal(notifications, 0)
  } finally {
    unsubscribe()
    globalThis.window = originalWindow
    useVaultStore.setState({ providers: [] })
  }
})

test('local refresh polls only a disconnected provider with backoff, and refreshes connected providers on focus', async (t) => {
  let available = true
  let calls = 0
  let focus = null
  let scheduled = null
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalRefresh = useVaultStore.getState().refreshLocalProvider
  globalThis.window = { addEventListener: (_name, handler) => { focus = handler }, removeEventListener: () => { focus = null } }
  globalThis.document = { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} }
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => { scheduled = { callback, delay }; return 1 })
  t.mock.method(globalThis, 'clearTimeout', () => { scheduled = null })
  useVaultStore.setState({ providers: [{ id: 'ollama', localAvailable: true }],
    refreshLocalProvider: async () => { calls += 1; useVaultStore.setState({ providers: [{ id: 'ollama', localAvailable: available }] }) } })
  let cleanup
  try {
    cleanup = startLocalProviderRefresh('ollama', 'fixture/local')
    assert.equal(calls, 0)
    await focus()
    assert.equal(calls, 1)
    assert.equal(scheduled, null)
    available = false
    await focus()
    assert.equal(scheduled.delay, 5000)
    await scheduled.callback()
    assert.equal(scheduled.delay, 10000)
    available = true
    await scheduled.callback()
    assert.equal(scheduled, null)
    assert.equal(calls, 4)
    cleanup()
    assert.equal(focus, null)
  } finally {
    cleanup?.()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    useVaultStore.setState({ refreshLocalProvider: originalRefresh, providers: [] })
  }
})

test('a failed local capability cache is re-probed on the next send', async () => {
  __resetDynamicModelCache()
  let running = false
  let probes = 0
  const probeCapabilities = async () => {
    probes += 1
    if (!running) throw new Error('Local server stopped')
    return { providerId: 'lmstudio', modelId: 'fixture/local', supportsTools: true, source: 'provider_default' }
  }
  const options = { providerId: 'lmstudio', modelId: 'fixture/local', probeCapabilities }
  try {
    assert.equal((await resolveProviderCapabilities(options)).probeFailed, true)
    running = true
    assert.equal((await resolveProviderCapabilities({ ...options, failOnProbeError: true })).supportsTools, true)
    assert.equal(probes, 2)
  } finally {
    __resetDynamicModelCache()
  }
})

test('successful local capabilities reuse a short cache, then refresh on expiry or explicit discovery', async (t) => {
  __resetDynamicModelCache()
  let now = 100000
  let probes = 0
  t.mock.method(Date, 'now', () => now)
  const options = { providerId: 'lmstudio', modelId: 'fixture/cache', probeCapabilities: async () => {
    probes += 1
    return { supportsTools: true, source: 'provider_probe', checkedAt: now }
  } }
  try {
    await resolveProviderCapabilities(options)
    now += 10000
    await resolveProviderCapabilities(options)
    assert.equal(probes, 1)
    now += 21000
    await resolveProviderCapabilities(options)
    assert.equal(probes, 2)
    await resolveProviderCapabilities({ ...options, forceRefresh: true })
    assert.equal(probes, 3)
  } finally { __resetDynamicModelCache() }
})
