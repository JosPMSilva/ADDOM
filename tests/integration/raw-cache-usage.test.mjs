import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { createRawUsageStreamCollector, normalizeUsage } from '../../src/main/api-clients/ai-provider-stream-utils.mjs'
import { priceReportedTokenUsage } from '../../src/main/chat/chat-cost-estimator.mjs'
import groq from '../../src/main/api-clients/ai-provider-groq.mjs'
import mistral from '../../src/main/api-clients/ai-provider-mistral.mjs'

const PROMPT_USAGE = Object.freeze({ prompt_tokens: 1000, completion_tokens: 50, total_tokens: 1050,
  prompt_tokens_details: { cached_tokens: 800 } })

const chunk = (model, delta, finish_reason = null, extra = {}) => ({ id: 'synthetic', object: 'chat.completion.chunk',
  created: 1, model, choices: [{ index: 0, delta, finish_reason }], ...extra })

async function streamWith({ adapter, providerId, model, chunks }) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(
    chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } })
  try {
    return await createSharedStreamWithTools({ adapter, providerId, apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'Hi' }], options: { model }, onChunk: () => {} })
  } finally {
    globalThis.fetch = originalFetch
  }
}

function assertCacheSplit(usage) {
  assert.equal(usage.inputTokens, 1000)
  assert.equal(usage.cachedInputTokens, 800)
  assert.equal(usage.inputTokenDetails.cacheReadTokens, 800)
  assert.equal(usage.inputTokenDetails.noCacheTokens, 200)
}

test('Groq stream: cache hits kept in raw usage are read back', async () => {
  const model = 'openai/gpt-oss-120b'
  const result = await streamWith({ adapter: groq, providerId: 'groq', model, chunks: [
    chunk(model, { content: 'Done.' }),
    chunk(model, {}, 'stop', { x_groq: { usage: PROMPT_USAGE } }),
  ] })
  assertCacheSplit(result.usage)
})

test('Mistral stream: cache hits dropped by the SDK schema are read from raw chunks', async () => {
  const model = 'mistral-large-4-0'
  const result = await streamWith({ adapter: mistral, providerId: 'mistral', model, chunks: [
    chunk(model, { role: 'assistant', content: 'Done.' }),
    chunk(model, { content: '' }, 'stop', { usage: PROMPT_USAGE }),
  ] })
  assertCacheSplit(result.usage)
  const priced = priceReportedTokenUsage({ providerId: 'mistral', model, usage: result.usage, at: null })
  // 200 uncached at $0.70, 800 cached at $0.07 and 50 output at $2.10, per 1M tokens.
  assert.ok(Math.abs(priced.costUsd - (200 * 0.7 + 800 * 0.07 + 50 * 2.1) / 1_000_000) < 1e-12)
})

test('Mistral stream without cache details keeps all input uncached', async () => {
  const model = 'mistral-small-2603'
  const plainUsage = { prompt_tokens: 1000, completion_tokens: 50, total_tokens: 1050 }
  const result = await streamWith({ adapter: mistral, providerId: 'mistral', model, chunks: [
    chunk(model, { role: 'assistant', content: 'Done.' }),
    chunk(model, { content: '' }, 'stop', { usage: plainUsage }),
  ] })
  assert.equal(result.usage.inputTokens, 1000)
  assert.equal(result.usage.cachedInputTokens, undefined)
  assert.equal(result.usage.inputTokenDetails.noCacheTokens, 1000)
})

test('a cache count the SDK already reports is not counted twice', () => {
  const sdkUsage = { inputTokens: 1000, outputTokens: 50, totalTokens: 1050, cachedInputTokens: 800,
    inputTokenDetails: { noCacheTokens: 200, cacheReadTokens: 800 }, raw: PROMPT_USAGE }
  const usage = normalizeUsage(sdkUsage)
  assertCacheSplit(usage)
  const collector = createRawUsageStreamCollector()
  collector.handleRawChunk({ choices: [], usage: PROMPT_USAGE })
  assertCacheSplit(collector.extractFinalUsage({ ...usage, usageSource: 'usage' }))
  assert.equal(collector.extractFinalUsage({ ...usage, usageSource: 'usage' }).usageSource, 'usage')
  // Raw usage straight from the API, as some callers pass it.
  const direct = normalizeUsage(PROMPT_USAGE)
  assert.equal(direct.cachedInputTokens, 800)
  assert.equal(direct.inputTokenDetails.cacheReadTokens, 800)
})

test('a raw hit count replaces an SDK cache read of 0, never a real SDK count', () => {
  const zero = normalizeUsage({ inputTokens: 1000, outputTokens: 0, inputTokenDetails: { noCacheTokens: 1000, cacheReadTokens: 0 },
    raw: PROMPT_USAGE })
  assertCacheSplit(zero)
  const sdkCount = normalizeUsage({ inputTokens: 1000, outputTokens: 0, cachedInputTokens: 300,
    inputTokenDetails: { noCacheTokens: 700, cacheReadTokens: 300 }, raw: PROMPT_USAGE })
  assert.equal(sdkCount.cachedInputTokens, 300)
  assert.equal(sdkCount.inputTokenDetails.noCacheTokens, 700)
})

test('the collector leaves usage alone when no raw usage arrived', () => {
  const collector = createRawUsageStreamCollector()
  collector.handleRawChunk({ choices: [{ index: 0, delta: { content: 'x' } }] })
  const sdkUsage = { inputTokens: 10, outputTokens: 1 }
  assert.equal(collector.extractFinalUsage(sdkUsage), sdkUsage)
  assert.equal(collector.extractFinalUsage(null), null)
})
