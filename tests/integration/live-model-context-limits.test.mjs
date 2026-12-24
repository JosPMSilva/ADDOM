import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveModelContextLimit,
  attachModelContextMetadata,
} from '../../src/common/api-clients/model-context-limits.mjs'
import {
  buildOpenRouterLiveCapabilities,
  normalizeCapabilities,
} from '../../src/main/api-clients/ai-provider-capability-probes-support.mjs'
import { normalizeOpenRouterLiveModelRow } from '../../src/common/api-clients/openrouter-live-models.mjs'

const modelId = 'fixture/small-context-model'
const row = normalizeOpenRouterLiveModelRow({
  id: modelId,
  context_length: 32768,
  supported_parameters: ['tools', 'tool_choice'],
})

test('a live-only route retains its context limit through capability normalization and dispatch', () => {
  const capabilities = normalizeCapabilities(buildOpenRouterLiveCapabilities(modelId, row))
  assert.equal(capabilities.supportsTools, true)
  assert.equal(capabilities.contextWindowTokens, 32768)
  const resolved = resolveModelContextLimit('openrouter', modelId, { liveModel: capabilities })
  assert.equal(resolved.limitTokens, 32768)
  assert.equal(resolved.precision, 'exact')
  assert.equal(attachModelContextMetadata('openrouter', row).contextWindow, 32768)
})

test('unknown routes use a conservative fallback and reject metadata for another route', () => {
  assert.equal(resolveModelContextLimit('openrouter', modelId).limitTokens, 32000)
  assert.equal(
    resolveModelContextLimit('openrouter', modelId, { liveModel: { ...row, id: 'fixture/other-model' } }).limitTokens,
    32000,
  )
})

test('a current live OpenRouter row overrides curated context and output limits', () => {
  const live = normalizeOpenRouterLiveModelRow({ id: 'openai/gpt-5.4', context_length: 123456, top_provider: { max_completion_tokens: 32768 } })
  const resolved = resolveModelContextLimit('openrouter', live.id, { liveModel: live })
  assert.equal(resolved.limitTokens, 123456)
  assert.equal(resolved.maxOutputTokens, 32768)
  assert.equal(resolved.source, 'openrouter_live')
  const capabilities = normalizeCapabilities(buildOpenRouterLiveCapabilities(live.id, live))
  assert.equal(resolveModelContextLimit('openrouter', live.id, { liveModel: capabilities }).maxOutputTokens, 32768)
  const outputOnly = normalizeOpenRouterLiveModelRow({ id: live.id, top_provider: { max_completion_tokens: 1234 } })
  assert.equal(resolveModelContextLimit('openrouter', live.id, { liveModel: outputOnly }).maxOutputTokens, 1234)
})
