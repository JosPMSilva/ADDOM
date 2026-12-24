import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools, __setSharedStreamTextForTests, __resetSharedStreamTextForTests } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import openaiAdapter from '../../src/main/api-clients/ai-provider-openai.mjs'
import { priceReportedTokenUsage } from '../../src/main/chat/chat-cost-estimator.mjs'

test.afterEach(__resetSharedStreamTextForTests)

async function streamWithUsage(rawUsage) {
  const sdkUsage = { inputTokens: 1000, outputTokens: 200, totalTokens: 1200,
    inputTokenDetails: { cachedTokens: 400 }, outputTokenDetails: { reasoningTokens: 100 } }
  __setSharedStreamTextForTests(({ onChunk }) => {
    onChunk({ chunk: { type: 'raw', rawValue: { type: 'response.completed',
      response: { id: 'fixture-response', output: [], ...(rawUsage ? { usage: rawUsage } : {}) } } } })
    return { text: Promise.resolve('Done.'), reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]),
      toolCalls: Promise.resolve([]), finishReason: Promise.resolve('stop'), usage: Promise.resolve(sdkUsage),
      providerMetadata: Promise.resolve({}), response: Promise.resolve(null), warnings: Promise.resolve([]) }
  })
  return createSharedStreamWithTools({ adapter: { ...openaiAdapter, buildModel: () => ({ id: 'fake-model' }) },
    providerId: 'openai', apiKey: 'synthetic-test-key', messages: [{ role: 'user', content: 'Read.' }],
    options: { model: 'gpt-6-luna' }, onChunk: () => {} })
}

test('raw OpenAI completion restores cache writes lost by the stream SDK and prices the measured partitions', async () => {
  const rawUsage = { input_tokens: 1000, output_tokens: 200, total_tokens: 1200,
    input_tokens_details: { cached_tokens: 400, cache_write_tokens: 100 },
    output_tokens_details: { reasoning_tokens: 100 } }
  const result = await streamWithUsage(rawUsage)
  assert.equal(result.usage.inputTokenDetails.cacheWriteTokens, 100)
  assert.equal(result.usage.inputTokenDetails.cacheReadTokens, 400)
  assert.equal(result.usage.totalTokens, 1200)
  assert.deepEqual(result.usage.raw, rawUsage)
  const cost = priceReportedTokenUsage({ providerId: 'openai', model: 'gpt-6-luna', usage: result.usage })
  assert.ok(Math.abs(cost.costUsd - (500 * .1 + 400 * .01 + 100 * .125 + 200 * .5) / 1e6) < 1e-12)
})

test('OpenAI streams without raw completion usage preserve the SDK usage fallback', async () => {
  const result = await streamWithUsage(null)
  assert.equal(result.usage.inputTokens, 1000)
  assert.equal(result.usage.outputTokens, 200)
  assert.equal(result.usage.inputTokenDetails.cacheReadTokens, 400)
})
