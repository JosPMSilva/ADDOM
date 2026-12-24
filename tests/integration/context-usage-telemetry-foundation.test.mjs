import test from 'node:test'
import assert from 'node:assert/strict'
import { generateText } from 'ai'
import { createXai } from '@ai-sdk/xai'

import { __testAiProviderInternals } from '../../src/main/api-clients/ai-provider.mjs'
import { buildOpenAIBackgroundResponsePayload } from '../../src/main/api-clients/openai-background-runtime.mjs'
import { createOpenAIResponsesWebSocketResponseState } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-response-state.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import {
  buildOpenAIUsageResponseFixture,
  PROVIDER_USAGE_FIXTURES,
  getProviderUsageFixture,
} from '../fixtures/provider-usage-fixtures.mjs'

function assertUsageContains(actual, expected) {
  assert.ok(actual)
  assert.equal(actual.inputTokens, expected.inputTokens)
  assert.equal(actual.outputTokens, expected.outputTokens)
  assert.equal(actual.reasoningTokens, expected.reasoningTokens)
  assert.equal(actual.totalTokens, expected.totalTokens)

  if (Object.prototype.hasOwnProperty.call(expected, 'cachedInputTokens')) {
    assert.equal(actual.cachedInputTokens, expected.cachedInputTokens)
  }
  if (expected.inputTokenDetails) {
    assert.deepEqual(actual.inputTokenDetails, expected.inputTokenDetails)
  }
  if (expected.outputTokenDetails) {
    assert.deepEqual(actual.outputTokenDetails, expected.outputTokenDetails)
  }
  if (expected.raw) {
    assert.deepEqual(actual.raw, expected.raw)
  }
}

test('provider usage fixtures preserve rich telemetry across normalized provider shapes', () => {
  for (const [providerId, fixture] of Object.entries(PROVIDER_USAGE_FIXTURES)) {
    const normalized = __testAiProviderInternals.normalizeUsage(fixture.usage)
    assertUsageContains(normalized, fixture.expected)
    assert.equal(
      normalized.inputTokenDetails?.cacheReadTokens ?? normalized.cachedInputTokens ?? 0,
      fixture.expected.inputTokenDetails?.cacheReadTokens ?? fixture.expected.cachedInputTokens ?? 0,
      providerId,
    )
  }
})

test('xAI Responses fixture matches SDK accounting and counts reasoning once without a reported total', async () => {
  const fixture = getProviderUsageFixture('xai')
  const provider = createXai({
    apiKey: 'fixture-key',
    fetch: async () => new Response(JSON.stringify({
      id: 'fixture-response', object: 'response', model: 'grok-4.3', created_at: 1, status: 'completed',
      output: [{ type: 'message', id: 'msg_fixture', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: 'Done.', annotations: [] }] }],
      usage: fixture.usage.raw,
    }), { headers: { 'content-type': 'application/json' } }),
  })
  const result = await generateText({ model: provider('grok-4.3'), prompt: 'Reply briefly.' })
  const normalized = __testAiProviderInternals.normalizeUsage(result.usage)
  // Responses has no chat-style cached_tokens alias; cache reads arrive as cacheReadTokens.
  assertUsageContains(normalized, { ...fixture.expected, inputTokenDetails: { noCacheTokens: 60, cacheReadTokens: 40 } })
  assert.equal(normalized.outputTokens, 75, 'output_tokens already holds the 15 reasoning tokens')
  assert.equal(normalized.outputTokenDetails.textTokens, 60)
  const usageWithoutTotal = { ...normalized }
  delete usageWithoutTotal.totalTokens
  const payload = buildChatUsagePayload({ providerId: 'grok', usage: usageWithoutTotal })
  assert.equal(payload.usage.totalTokens, 175)
})

test('openai runtime metadata preserves usage telemetry consistently across stream, background, and websocket paths', () => {
  const response = buildOpenAIUsageResponseFixture()
  const expectedUsage = getProviderUsageFixture('openai').expected

  const streamMeta = __testAiProviderInternals.extractOpenAIResponseMeta(null, response, 'gpt-5.2')
  const backgroundPayload = buildOpenAIBackgroundResponsePayload(response)

  const websocketState = createOpenAIResponsesWebSocketResponseState({
    modelId: 'gpt-5.2',
  })
  websocketState.handleEvent({
    type: 'response.completed',
    response,
  })
  const websocketPayload = websocketState.buildResult()

  assertUsageContains(streamMeta.usageTelemetry, expectedUsage)
  assertUsageContains(backgroundPayload.providerResponseMeta.usageTelemetry, expectedUsage)
  assertUsageContains(websocketPayload.providerResponseMeta.usageTelemetry, expectedUsage)

  assert.deepEqual(
    backgroundPayload.providerResponseMeta.usageTelemetry,
    streamMeta.usageTelemetry,
  )
  assert.deepEqual(
    websocketPayload.providerResponseMeta.usageTelemetry,
    streamMeta.usageTelemetry,
  )
})
