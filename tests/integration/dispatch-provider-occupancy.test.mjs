import test from 'node:test'
import assert from 'node:assert/strict'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { getProviderUsageFixture } from '../fixtures/provider-usage-fixtures.mjs'

const dispatch = (providerId, extra = {}) => ({ version: 1, scope: 'full_request', usagePlane: 'thread_context',
  ownerId: 'thread', turnId: 'turn', providerId, model: 'fixture', inputTokens: 30844,
  method: 'dispatch_envelope_v1', envelopeHash: 'estimate-hash', ...extra })
const payload = (providerId, usage, extra = {}) => buildChatUsagePayload({ providerId, model: 'fixture', threadId: 'thread', turnId: 'turn',
  usage, providerResponseMeta: { dispatchEnvelope: dispatch(providerId) }, ...extra })

for (const providerId of ['openai', 'gemini', 'groq', 'mistral', 'perplexity', 'grok', 'openrouter', 'moonshot', 'deepseek', 'lmstudio', 'ollama']) {
  test(`${providerId} full-request occupancy uses cache-inclusive prompt input while keeping its dispatch estimate`, () => {
    const result = payload(providerId, { inputTokens: 24444, outputTokens: 600, totalTokens: 25044,
      inputTokenDetails: { cacheReadTokens: 12000, noCacheTokens: 12444 } })
    assert.equal(result.effectiveOccupancyTokens, 24444)
    assert.equal(result.threadOccupancyTokens, 24444)
    assert.equal(result.providerOccupancyTokens, 24444)
    assert.equal(result.estimatedOccupancyTokens, 30844)
    assert.equal(result.estimatedThreadOccupancyTokens, 30844)
    assert.equal(result.occupancySource, 'provider_last_request')
    assert.notEqual(result.occupancyConfidence, 'rough_estimate')
    assert.equal(result.threadOccupancySource, result.occupancySource)
    assert.equal(result.threadOccupancyConfidence, result.occupancyConfidence)
    assert.equal(result.threadOccupancyMethod, result.occupancyMethod)
    assert.equal(result.dispatchEnvelope.envelopeHash, 'estimate-hash')
    assert.equal(result.dispatchEnvelope.method, 'dispatch_envelope_v1')
  })
}
test('Anthropic full-request input sums uncached/read/write raw fields instead of billed iterations or output', () => {
  const result = payload('anthropic', getProviderUsageFixture('anthropic').expected)
  assert.equal(result.effectiveOccupancyTokens, 1050)
  assert.equal(result.providerBilledInputTokens, 2050)
  assert.equal(result.estimatedThreadOccupancyTokens, 30844)
})
test('missing provider prompt input retains the dispatch fallback without promoting output-only usage', () => {
  for (const usage of [null, { outputTokens: 20, totalTokens: 20 }]) {
    const result = payload('deepseek', usage)
    assert.equal(result.effectiveOccupancyTokens, 30844)
    assert.equal(result.occupancySource, 'dispatch_envelope')
    assert.equal(result.providerOccupancyTokens, null)
  }
})
test('provider-owned occupancy keeps its existing semantics', () => {
  const result = payload('openai', { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
    { providerResponseMeta: { dispatchEnvelope: dispatch('openai', { scope: 'provider_owned', inputTokens: null }) } })
  assert.equal(result.effectiveOccupancyTokens, 110)
})
test('a different route, turn or plane cannot promote a dispatch estimate to current thread occupancy', () => {
  for (const mismatch of [{ providerId: 'other' }, { model: 'other' }, { turnId: 'other' }, { ownerId: 'other' }, { usagePlane: 'worker_context' }]) {
    const result = payload('deepseek', null, { promptOccupancyEstimateTokens: 123,
      providerResponseMeta: { dispatchEnvelope: dispatch('deepseek', mismatch) } })
    assert.equal(result.effectiveOccupancyTokens, 123)
  }
})

test('a saved model alias matches the canonical model its dispatch envelope records', () => {
  const result = buildChatUsagePayload({ providerId: 'anthropic', model: 'claude-opus-4-8', threadId: 'thread', turnId: 'turn',
    usage: getProviderUsageFixture('anthropic').expected,
    providerResponseMeta: { dispatchEnvelope: dispatch('anthropic', { model: 'claude-opus-5-5' }) } })
  assert.equal(result.effectiveOccupancyTokens, 1050)
  assert.equal(result.estimatedOccupancyTokens, 30844)
  assert.equal(result.occupancySource, 'provider_last_request')
})
