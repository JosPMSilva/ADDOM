import assert from 'node:assert/strict'
import test from 'node:test'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { buildContextMeterUsage } from '../../src/renderer/components/chat/chat-context-meter-usage.mjs'
import { buildContextMeterViewModel } from '../../src/renderer/components/chat/context-meter-view-model.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { runProviderModelRound } from '../../src/main/chat/chat-stream-model-round.mjs'
import { resolveModelContextLimit } from '../../src/common/api-clients/model-context-limits.mjs'
import { compactHistoryForContextWindow } from '../../src/main/chat/context-compaction.mjs'
import { createContinuityRuntime } from '../../src/main/chat/continuity/continuity-runtime.mjs'

test('a successful local response contradicts an estimated window, never an exact window', () => {
  for (const providerId of ['ollama', 'lmstudio', 'openai']) {
    const meta = buildChatUsagePayload({ providerId, model: 'fixture',
      usage: { inputTokens: 42141, outputTokens: 363 },
      modelContext: { limitTokens: 32000, source: 'estimated', precision: 'estimated' } })
    assert.equal(meta.modelLimit, providerId === 'openai' ? 32000 : 0)
    if (providerId === 'openai') continue
    const { contextUsage } = mapTimelineFromPersistedEvents([{ eventId: 1, kind: 'chat_usage', meta }])
    const meter = buildContextMeterUsage(contextUsage, { id: 'fixture', contextWindowTokens: 32000 },
      { selectedProviderId: providerId, selectedModelId: 'fixture' })
    assert.equal(meter.modelLimit, 0, 'a stale manifest must not restore a disproven estimate')
    assert.doesNotMatch(buildContextMeterViewModel({ usage: meter }).tooltipCompactionLabel, /exceeds.*window/i)
    const legacy = buildContextMeterUsage({ ...contextUsage, modelLimit: 32000, source: 'estimated', limitPrecision: 'estimated' },
      { id: 'fixture', contextWindowTokens: 32000 }, { selectedProviderId: providerId, selectedModelId: 'fixture' })
    assert.equal(legacy.modelLimit, 0, 'old saved estimates contradicted by the input are handled structurally too')
  }
  const exact = buildChatUsagePayload({ providerId: 'ollama', usage: { inputTokens: 42141 },
    modelContext: { limitTokens: 32000, source: 'ollama_live', precision: 'exact' } })
  assert.equal(exact.modelLimit, 32000, 'real over-window evidence remains visible')
})

test('a cold local response refreshes shared planning, live usage and saved usage before the next round', async () => {
  const { prepareLocalModelContext, refreshLocalModelContext } = await import('../../src/main/chat/local-model-context-refresh.mjs')
  let loaded = false, probes = 0
  const modelContext = prepareLocalModelContext('ollama', resolveModelContextLimit('ollama', 'fixture-cold'))
  assert.equal(modelContext.limitTokens, 0, 'an unverified fallback cannot compact the first prompt')
  const history = [{ role: 'user', content: 'x'.repeat(170_000) }, { role: 'assistant', content: 'Earlier text.' }]
  const compacted = await compactHistoryForContextWindow(history, { modelLimit: modelContext.limitTokens })
  assert.equal(compacted.compacted, false)
  let updatedContext
  const emitted = [], persisted = []
  const fetchJson = async url => {
    probes++
    assert.equal(loaded, true, 'query the loaded model after the response')
    assert.match(url, /\/api\/ps$/)
    return { models: [{ name: 'fixture-cold', context_length: 131072 }] }
  }
  for (const round of [1, 2]) {
    await runProviderModelRound({ providerId: 'ollama', model: 'fixture-cold', modelContext, round,
      history, loop: {}, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 },
      refreshModelContext: options => refreshLocalModelContext({ ...options, fetchJson }),
      continuityRuntime: { updateModelContext: context => { updatedContext = { ...context } } },
      buildChatUsagePayload, emitUsageEvent: ({ usagePayload }) => { emitted.push(usagePayload); persisted.push({ eventId: round, kind: 'chat_usage', meta: usagePayload }) },
      createStreamWithTools: async () => {
        if (round === 2) assert.equal(modelContext.limitTokens, 131072)
        loaded = true
        return { text: 'Checked.', toolCalls: [], usage: { inputTokens: 42141, outputTokens: 363 } }
      },
    })
  }
  assert.equal(probes, 2)
  assert.equal(updatedContext.limitTokens, 131072)
  assert.equal(emitted[0].modelLimit, 131072)
  assert.equal(emitted[0].limitPrecision, 'exact')
  assert.equal(emitted[0].source, 'ollama_live')
  const { contextUsage } = mapTimelineFromPersistedEvents(persisted)
  assert.equal(contextUsage.modelLimit, 131072)
})

test('LM Studio refresh uses a loaded instance; probe failure stays non-fatal and cancellation is honoured', async () => {
  const { prepareLocalModelContext, refreshLocalModelContext } = await import('../../src/main/chat/local-model-context-refresh.mjs')
  const modelContext = prepareLocalModelContext('lmstudio', { limitTokens: 32000, precision: 'estimated' })
  await refreshLocalModelContext({ providerId: 'lmstudio', model: 'fixture', modelContext,
    fetchJson: async url => url.includes('/v0/') ? { data: [] } : { models: [{ key: 'fixture',
      loaded_instances: [{ id: 'i1', config: { context_length: 65536 } }, { id: 'i2', config: { context_length: 32768 } }] }] } })
  assert.equal(modelContext.limitTokens, 32768)
  assert.equal(modelContext.source, 'lmstudio_live')
  await refreshLocalModelContext({ providerId: 'lmstudio', model: 'fixture', modelContext,
    fetchJson: async () => { throw new Error('Endpoint unavailable') } })
  assert.equal(modelContext.limitTokens, 32768, 'failure must not replace an exact observation with an estimate')
  const controller = new AbortController(); controller.abort(new Error('Stopped by user'))
  await assert.rejects(refreshLocalModelContext({ providerId: 'lmstudio', model: 'fixture', modelContext,
    abortSignal: controller.signal, fetchJson: () => assert.fail('No probe after stop') }), /Stopped by user/)
  const cloud = { limitTokens: 32000, precision: 'estimated' }
  assert.equal(prepareLocalModelContext('openai', cloud), cloud)
  await refreshLocalModelContext({ providerId: 'openai', modelContext: cloud,
    fetchJson: () => assert.fail('No local probe for cloud') })
})

test('continuity uses the refreshed window for its later planning, not a captured startup estimate', async () => {
  const runtime = createContinuityRuntime({ providerId: 'ollama', modelLimit: 0 })
  runtime.updateModelContext({ limitTokens: 131072, maxOutputTokens: 32768, source: 'ollama_live' })
  const after = await runtime.applyBeforeModelCall({ history: [{ role: 'user', content: 'Read one file.' }] })
  assert.equal(after.compacted, false)
})
