import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getProviderModels,
  probeLMStudioModelCapabilities,
  probeOllamaModelCapabilities,
  resolveProviderCapabilities,
  __resetDynamicModelCache,
} from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import { resolveModelContextLimit } from '../../src/common/api-clients/model-context-limits.mjs'
import { resolveModelAttachmentSupport } from '../../src/common/attachments/attachment-support-policy.mjs'
import { buildContextMeterUsage } from '../../src/renderer/components/chat/chat-context-meter-usage.mjs'

test('a refreshed local manifest updates an existing estimated meter limit without losing occupancy', () => {
  const usage = buildContextMeterUsage(
    { providerId: 'lmstudio', modelId: 'fixture/local', modelLimit: 128000, contextOccupancyTokens: 12000 },
    {
      id: 'fixture/local',
      contextWindowTokens: 8192,
      contextWindowSource: 'lmstudio_live',
      contextWindowLastVerified: 2000,
    },
    { selectedProviderId: 'lmstudio', selectedModelId: 'fixture/local', selectedAuthMethod: 'api_key' },
  )
  assert.equal(usage.modelLimit, 8192)
  assert.equal(usage.contextOccupancyTokens, 12000)
  assert.equal(usage.remainingTokens, 0)
  assert.equal(usage.limitPrecision, 'exact')
})

test('LM Studio uses the loaded window instead of the catalog or model maximum and refreshes after reload', async () => {
  const originalFetch = globalThis.fetch
  let loaded = 8192
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () =>
      String(url).includes('/api/v0/')
        ? { data: [{ id: 'qwen2.5-7b-instruct', loaded_context_length: loaded, max_context_length: 131072 }] }
        : { data: [{ id: 'qwen2.5-7b-instruct' }] },
  })
  try {
    __resetDynamicModelCache()
    const resolve = () =>
      resolveProviderCapabilities({
        providerId: 'lmstudio',
        modelId: 'qwen2.5-7b-instruct',
        probeCapabilities: probeLMStudioModelCapabilities,
      })
    const first = resolveModelContextLimit('lmstudio', 'qwen2.5-7b-instruct', { liveModel: await resolve() })
    assert.equal(first.limitTokens, 8192)
    assert.equal(first.precision, 'exact')
    assert.ok(first.lastVerified > 0)
    loaded = 32768
    assert.equal((await getProviderModels({ providerId: 'lmstudio' }))[0].contextWindow, 32768)
    assert.equal(
      resolveModelContextLimit('lmstudio', 'qwen2.5-7b-instruct', { liveModel: await resolve() }).limitTokens,
      32768,
    )
  } finally {
    globalThis.fetch = originalFetch
    __resetDynamicModelCache()
  }
})

test('LM Studio native v1 loaded instances supply the active window without treating an unloaded maximum as active', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () =>
      String(url).includes('/api/v1/')
        ? {
            models: [
              {
                key: 'fixture/local',
                capabilities: { vision: true, trained_for_tool_use: true },
                max_context_length: 131072,
                loaded_instances: [{ id: 'fixture/local', config: { context_length: 4096 } }],
              },
              { key: 'fixture/unloaded', max_context_length: 131072, loaded_instances: [] },
            ],
          }
        : { data: [{ id: 'fixture/local' }, { id: 'fixture/unloaded' }] },
  })
  try {
    const rows = await getProviderModels({ providerId: 'lmstudio' })
    assert.equal(rows[0].contextWindow, 4096)
    assert.equal(rows[0].contextWindowPrecision, 'exact')
    assert.notEqual(rows[1].contextWindowPrecision, 'exact')
    const { resolveProviderAdapter, prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
    const caps = await resolveProviderAdapter('lmstudio').resolveCapabilities({ modelId: 'fixture/local', forceRefresh: true })
    assert.equal(caps.supportsVision, true)
    const { buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
    const message = buildToolResultMessage('page', 'read_source', 'PDF page 1', false,
      { toolResultMedia: { type: 'image', data: 'YWJj', mediaType: 'image/jpeg' } })
    const request = prepareDispatchRequest({ providerId: 'lmstudio', model: caps.modelId, messages: [message] })
    assert.equal(request.messages.at(-1).role, 'user')
    assert.equal(request.messages.at(-1).content.at(-1).data, 'YWJj')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Ollama prefers the running context over configured num_ctx and preserves it without a capabilities array', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () =>
      String(url).endsWith('/api/ps')
        ? { models: [{ name: 'qwen2.5:7b', context_length: 16384 }] }
        : String(url).endsWith('/api/tags')
          ? { models: [{ name: 'qwen2.5:7b' }] }
          : { parameters: 'num_ctx 8192', model_info: { 'qwen2.context_length': 131072 } },
  })
  try {
    const caps = await probeOllamaModelCapabilities('qwen2.5:7b')
    assert.equal(resolveModelContextLimit('ollama', 'qwen2.5:7b', { liveModel: caps }).limitTokens, 16384)
    assert.equal((await getProviderModels({ providerId: 'ollama' }))[0].contextWindow, 16384)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Ollama reads explicitly configured num_ctx when the model is not running', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () =>
      String(url).endsWith('/api/ps')
        ? { models: [] }
        : {
            capabilities: ['completion', 'tools'],
            parameters: 'temperature 0.8\nnum_ctx 4096',
            model_info: { 'qwen2.context_length': 131072 },
          },
  })
  try {
    const caps = await probeOllamaModelCapabilities('qwen2.5:7b')
    assert.equal(resolveModelContextLimit('ollama', 'qwen2.5:7b', { liveModel: caps }).limitTokens, 4096)
    assert.notEqual(resolveModelContextLimit('ollama', 'other', { liveModel: caps }).precision, 'exact')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Ollama retains the last loaded window and timestamp after unload, then refreshes on reload', async (t) => {
  const originalFetch = globalThis.fetch
  let loaded = 16384
  let now = 100000
  t.mock.method(Date, 'now', () => now)
  globalThis.fetch = async (url) => new Response(JSON.stringify(
    String(url).endsWith('/api/ps') ? { models: loaded ? [{ name: 'fixture/persisted', context_length: loaded }] : [] }
      : String(url).endsWith('/api/tags') ? { models: [{ name: 'fixture/persisted' }] } : { capabilities: ['completion', 'tools'] },
  ), { status: 200 })
  try {
    __resetDynamicModelCache()
    const first = await probeOllamaModelCapabilities('fixture/persisted')
    assert.equal(first.contextWindowTokens, 16384)
    loaded = 0
    now += 400000
    const unloaded = await probeOllamaModelCapabilities('fixture/persisted')
    assert.equal(unloaded.contextWindowTokens, 16384)
    assert.equal(unloaded.contextWindowLastVerified, first.contextWindowLastVerified)
    assert.equal((await getProviderModels({ providerId: 'ollama' }))[0].contextWindow, 16384)
    loaded = 32768
    now += 10000
    const reloaded = await probeOllamaModelCapabilities('fixture/persisted')
    assert.equal(reloaded.contextWindowTokens, 32768)
    assert.equal(reloaded.contextWindowLastVerified, now)
  } finally {
    globalThis.fetch = originalFetch
    __resetDynamicModelCache()
  }
})

test('Ollama lists an unloaded model with the window it would be served with and its tool support', async () => {
  const originalFetch = globalThis.fetch
  const shown = []
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(String(url)).pathname
    // The model-list read sends model; the per-model probe sends name. Ollama takes both.
    const asked = path === '/api/show' ? JSON.parse(init.body).model || JSON.parse(init.body).name : ''
    if (path === '/api/show' && JSON.parse(init.body).model) shown.push(asked)
    return new Response(JSON.stringify(
      path === '/api/ps' ? { models: [] }
        : path === '/api/tags' ? { models: [{ name: 'fixture/served' }, { name: 'fixture/plain' }, { name: 'fixture/embed' }] }
          : asked === 'fixture/embed' ? { capabilities: ['embedding'] }
          : asked === 'fixture/served'
            ? { capabilities: ['completion', 'vision', 'tools', 'thinking'], serving_context_length: 131072, model_info: { 'qwen.context_length': 1048576 } }
            : { capabilities: ['completion'], serving_context_length: 8192 },
    ), { status: 200 })
  }
  try {
    __resetDynamicModelCache()
    const models = await getProviderModels({ providerId: 'ollama' })
    const served = models.find(row => row.id === 'fixture/served')
    const plain = models.find(row => row.id === 'fixture/plain')
    assert.deepEqual(shown.sort(), ['fixture/embed', 'fixture/plain', 'fixture/served'])
    assert.equal(models.some(row => row.id === 'fixture/embed'), false, 'an embedding-only model is not a chat model')
    assert.equal(served.contextWindow, 131072)
    assert.equal(served.supportsTools, true)
    assert.equal(plain.contextWindow, 8192)
    assert.equal(plain.supportsTools, false)
    assert.equal(resolveModelAttachmentSupport(served).supportsVision, true, 'a model Ollama lists with vision takes images')
    assert.equal(resolveModelAttachmentSupport(plain).supportsVision, false)
    const caps = await probeOllamaModelCapabilities('fixture/served')
    assert.equal(caps.supportsVision, true)
    assert.equal((await probeOllamaModelCapabilities('fixture/plain')).supportsVision, false)
    assert.equal(resolveModelContextLimit('ollama', 'fixture/served', { liveModel: caps }).limitTokens, 131072)
  } finally {
    globalThis.fetch = originalFetch
    __resetDynamicModelCache()
  }
})

test('a running Ollama model keeps its loaded window over the served one', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const path = new URL(String(url)).pathname
    return new Response(JSON.stringify(
      path === '/api/ps' ? { models: [{ name: 'fixture/running', context_length: 16384 }] }
        : path === '/api/tags' ? { models: [{ name: 'fixture/running' }] }
          : { capabilities: ['completion', 'tools'], serving_context_length: 131072 },
    ), { status: 200 })
  }
  try {
    __resetDynamicModelCache()
    assert.equal((await getProviderModels({ providerId: 'ollama' }))[0].contextWindow, 16384)
  } finally {
    globalThis.fetch = originalFetch
    __resetDynamicModelCache()
  }
})
