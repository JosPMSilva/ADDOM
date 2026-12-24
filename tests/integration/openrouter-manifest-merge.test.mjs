import test from 'node:test'
import assert from 'node:assert/strict'

import {
  __resetDynamicModelCache,
  __testApplyDynamicRemoteModels,
} from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import { normalizeOpenRouterLiveModelRow } from '../../src/common/api-clients/openrouter-live-models.mjs'
import { priceReportedTokenUsage, estimateSingleTurnCost } from '../../src/main/chat/chat-cost-estimator.mjs'
import { resolveModelContextLimit } from '../../src/common/api-clients/model-context-limits.mjs'

test.beforeEach(() => {
  __resetDynamicModelCache()
})

test('applyDynamicRemoteModels deep-merges openrouter live rows instead of letting degraded rows win', async () => {
  const entry = {
    id: 'openrouter',
    models: [
      {
        id: 'openai/gpt-5.4',
        label: 'openai/gpt-5.4',
        group: 'OpenAI',
        supportsTools: false,
        reasoning: true,
        contextWindowTokens: 922000,
      },
    ],
  }

  await __testApplyDynamicRemoteModels(entry, {
    fetcher: async () => [
      normalizeOpenRouterLiveModelRow({
        id: 'openai/gpt-5.4',
        context_length: 200000,
        supported_parameters: ['tools', 'tool_choice', 'reasoning'],
        architecture: {
          input_modalities: ['text', 'image'],
        },
      }),
      normalizeOpenRouterLiveModelRow({
        id: 'vendor/new-dynamic-route',
        supported_parameters: ['tools', 'tool_choice'],
      }),
    ],
  })

  const reviewed = entry.models.find((model) => model.id === 'openai/gpt-5.4')
  const dynamicOnly = entry.models.find((model) => model.id === 'vendor/new-dynamic-route')

  assert.ok(reviewed)
  assert.equal(reviewed.supportsTools, false)
  assert.equal(reviewed.reasoning, true)
  assert.equal(reviewed.contextWindowTokens, 200000)
  assert.equal(reviewed.openrouterInferredCapabilities?.supportsTools, true)
  assert.equal(reviewed.openrouterInferredCapabilities?.supportsReasoning, true)
  assert.equal(reviewed.openrouterInferredCapabilities?.supportsVision, true)

  assert.ok(dynamicOnly)
  assert.equal(dynamicOnly.label, 'vendor/new-dynamic-route')
  assert.equal(dynamicOnly.openrouterInferredCapabilities?.supportsTools, true)
  assert.equal(dynamicOnly.openrouterInferredCapabilities?.supportsReasoning, null)
  assert.equal(entry.modelSource, 'dynamic')
})

test('successful live discovery feeds current gateway prices and limits to synchronous consumers', async () => {
  const entry = { id: 'openrouter', models: [{ id: 'openai/gpt-5.4', contextWindowTokens: 922000 }] }
  await __testApplyDynamicRemoteModels(entry, { fetcher: async () => [normalizeOpenRouterLiveModelRow({
    id: 'openai/gpt-5.4', context_length: 123456, top_provider: { max_completion_tokens: 32768 },
    pricing: { prompt: '0.000001', completion: '0.000002', input_cache_read: '0.0000001', input_cache_write: '0.0000003' },
  })] })
  const args = { providerId: 'openrouter', model: 'openai/gpt-5.4' }
  // Stay within the discovered window and below the route's long-context tier.
  const cost = priceReportedTokenUsage({ ...args, usage: { inputTokens: 100000, outputTokens: 20000,
    inputTokenDetails: { cacheReadTokens: 20000, cacheWriteTokens: 10000 } } })
  assert.ok(Math.abs(cost.costUsd - 0.115) < 1e-12)
  const estimate = estimateSingleTurnCost({ ...args, history: [{ role: 'user', content: 'Hello' }] })
  assert.ok(Math.abs(estimate.estimatedUsd - (estimate.estimatedInputTokens + estimate.estimatedOutputTokens * 2) / 1000000) < 1e-12)
  const limits = resolveModelContextLimit(args.providerId, args.model)
  assert.equal(limits.limitTokens, 123456)
  assert.equal(limits.maxOutputTokens, 32768)
  assert.equal(limits.source, 'openrouter_live')
  const compactionLimits = resolveModelContextLimit(args.providerId, args.model, {
    liveModel: { providerId: args.providerId, modelId: args.model, source: 'merged_catalog' },
  })
  assert.equal(compactionLimits.limitTokens, 123456)
  assert.equal(compactionLimits.maxOutputTokens, 32768)
  const native = resolveModelContextLimit('openai', 'gpt-5.4')
  assert.notEqual(native.limitTokens, 123456)
  assert.notEqual(priceReportedTokenUsage({ ...args, providerId: 'openai', usage: { inputTokens: 1000000, outputTokens: 1000000 } }).costUsd, 3)
})

test('a live list without a route marks it unverified; empty lists and fetch failures keep known routes', async () => {
  const row = { id: 'vendor/missing', availability: { status: 'verified' } }
  const other = normalizeOpenRouterLiveModelRow({ id: 'vendor/listed' })
  __resetDynamicModelCache()
  const empty = { id: 'openrouter', models: [row] }
  await __testApplyDynamicRemoteModels(empty, { fetcher: async () => [] })
  assert.equal(empty.modelSource, 'static')
  assert.equal(empty.models[0].availability.status, 'verified')

  const entry = { id: 'openrouter', models: [row] }
  await __testApplyDynamicRemoteModels(entry, { forceRefresh: true, fetcher: async () => [other] })
  assert.equal(entry.modelSource, 'dynamic')
  const missing = entry.models.find(model => model.id === row.id)
  assert.equal(missing.selectable, false)
  assert.equal(missing.availability.status, 'unverified')
  await __testApplyDynamicRemoteModels(entry, { forceRefresh: true, fetcher: async () => { throw new Error('offline') } })
  assert.equal(entry.modelSource, 'dynamic')
  assert.ok(entry.models.some(model => model.id === other.id))
  await __testApplyDynamicRemoteModels(entry, { fetcher: async () => { assert.fail('the last good list should be cached') } })
  await __testApplyDynamicRemoteModels(entry, { forceRefresh: true, fetcher: async () => [normalizeOpenRouterLiveModelRow({ id: row.id,
    architecture: { output_modalities: ['text'] } })] })
  assert.equal(entry.models.find(model => model.id === row.id).selectable, true)
  assert.equal(entry.models.find(model => model.id === row.id).availability.status, 'verified')
  const failed = { id: 'openrouter', models: [row] }
  __resetDynamicModelCache()
  await __testApplyDynamicRemoteModels(failed, { fetcher: async () => { throw new Error('offline') } })
  assert.equal(failed.modelSource, 'static')
  assert.equal(failed.models[0].availability.status, 'verified')
})
