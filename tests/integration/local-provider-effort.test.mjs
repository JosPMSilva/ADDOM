import test from 'node:test'
import assert from 'node:assert/strict'
import { __resetDynamicModelCache, probeLMStudioModelCapabilities, probeOllamaModelCapabilities,
  resolveProviderCapabilities } from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import { createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { listCatalogEffortValues } from '../../src/common/api-clients/catalog-reasoning-effort.mjs'

test('LM Studio reads only the selected model or loaded instance native reasoning options', async () => {
  const previousFetch = globalThis.fetch
  let options = ['low', 'medium', 'high']
  globalThis.fetch = async (url) => Response.json(String(url).includes('/api/v1/')
    ? { models: [{ key: 'fixture/model', loaded_instances: [{ id: 'fixture/instance', config: { context_length: 4096 } }],
      capabilities: { trained_for_tool_use: true, reasoning: { allowed_options: options } } }] }
    : { data: [{ id: 'fixture/model' }, { id: 'fixture/instance' }, { id: 'fixture/unknown' }] })
  try {
    for (const id of ['fixture/model', 'fixture/instance']) {
      const caps = await probeLMStudioModelCapabilities(id)
      assert.deepEqual(caps.reasoningEffortLevels, ['low', 'medium', 'high'])
      assert.deepEqual(listCatalogEffortValues('lmstudio', caps), ['low', 'medium', 'high'])
    }
    options = []
    assert.deepEqual((await probeLMStudioModelCapabilities('fixture/model')).reasoningEffortLevels, [])
    assert.deepEqual((await probeLMStudioModelCapabilities('fixture/unknown')).reasoningEffortLevels, [])
    options = ['off', 'on']
    const toggle = await probeLMStudioModelCapabilities('fixture/model')
    assert.deepEqual(listCatalogEffortValues('lmstudio', toggle), ['off', 'on'])
  } finally { globalThis.fetch = previousFetch; __resetDynamicModelCache() }
})

test('local chat serializes only the selected model discovered levels, including after a model switch', async () => {
  const previousFetch = globalThis.fetch
  const bodies = []
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/chat/completions')) {
      bodies.push(JSON.parse(init.body))
      return Response.json({ error: { message: 'synthetic stop' } }, { status: 400 })
    }
    if (String(url).endsWith('/api/show')) return Response.json({ thinking: { values: ['low', 'high', 'custom-effort', false] } })
    if (String(url).includes('/api/v1/')) return Response.json({ models: [{ key: 'fixture/model',
      capabilities: { reasoning: { allowed_options: ['low', 'high'] } } }] })
    return Response.json({ data: [{ id: 'fixture/model' }], models: [] })
  }
  try {
    for (const providerId of ['ollama', 'lmstudio']) {
      __resetDynamicModelCache()
      const warnings = []
      const send = async (model, effort) => {
        await createSharedStreamWithTools({ adapter: resolveProviderAdapter(providerId), providerId, apiKey: '',
          messages: [{ role: 'user', content: 'Hello' }], options: { model,
            providerRuntimeSettings: { reasoningEffort: effort }, onProviderWarning: (w) => warnings.push(w) } }).catch(() => {})
        return bodies.at(-1)
      }
      assert.equal((await send('fixture/model', 'high')).reasoning_effort, 'high')
      if (providerId === 'ollama') assert.equal((await send('fixture/model', 'custom-effort')).reasoning_effort, 'custom-effort')
      assert.equal('reasoning_effort' in await send('fixture/model', 'medium'), false)
      assert.equal(warnings.at(-1)?.meta.code, 'reasoning_effort_not_supported')
      assert.equal('reasoning_effort' in await send('fixture/unknown', 'high'), providerId === 'ollama')
      assert.equal('reasoning_effort' in await send('fixture/model', 'provider_default'), false)
    }
    __resetDynamicModelCache()
    const caps = await resolveProviderCapabilities({ providerId: 'ollama', modelId: 'fixture/model',
      probeCapabilities: probeOllamaModelCapabilities })
    assert.deepEqual(listCatalogEffortValues('ollama', caps), ['none', 'low', 'high', 'custom-effort'])
  } finally { globalThis.fetch = previousFetch; __resetDynamicModelCache() }
})
