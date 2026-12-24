import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { normalizeUsage } from '../../src/main/api-clients/ai-provider-stream-utils.mjs'
import { priceReportedTokenUsage } from '../../src/main/chat/chat-cost-estimator.mjs'
import deepseek from '../../src/main/api-clients/ai-provider-deepseek.mjs'

const chunk = (delta, finish_reason = null) => ({ id: 'synthetic', object: 'chat.completion.chunk', created: 1,
  model: 'deepseek-flash', choices: [{ index: 0, delta, finish_reason }] })

async function streamWithUsage(usage) {
  const originalFetch = globalThis.fetch
  let request = null
  globalThis.fetch = async (_url, init) => {
    request = JSON.parse(String(init?.body || '{}'))
    const chunks = [chunk({ content: 'Done.' }), chunk({}, 'stop')]
    if (request.stream_options?.include_usage) chunks.push({ ...chunk({}), choices: [], usage })
    return new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } })
  }
  try {
    const result = await createSharedStreamWithTools({ adapter: deepseek, providerId: 'deepseek', apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'Hi' }], options: { model: 'deepseek-flash' }, onChunk: () => {} })
    return { request, result }
  } finally {
    globalThis.fetch = originalFetch
  }
}

test('DeepSeek streams request usage and read cache hits from prompt_cache_hit_tokens', async () => {
  const { request, result } = await streamWithUsage({ prompt_tokens: 1000, completion_tokens: 50, total_tokens: 1050,
    prompt_cache_hit_tokens: 800, prompt_cache_miss_tokens: 200 })
  assert.equal(request.stream_options?.include_usage, true)
  assert.equal(result.usage.inputTokens, 1000)
  assert.equal(result.usage.cachedInputTokens, 800)
  assert.equal(result.usage.inputTokenDetails.cacheReadTokens, 800)
  assert.equal(result.usage.inputTokenDetails.noCacheTokens, 200)
})

test('the standard cached_tokens field wins over prompt_cache_hit_tokens', () => {
  const usage = normalizeUsage({ inputTokens: 1000, outputTokens: 10, cachedInputTokens: 300,
    inputTokenDetails: { cacheReadTokens: 300, noCacheTokens: 700 },
    raw: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 300 }, prompt_cache_hit_tokens: 800 } })
  assert.equal(usage.cachedInputTokens, 300)
  assert.equal(usage.inputTokenDetails.cacheReadTokens, 300)
})

test('SDK usage with cacheRead 0 and a raw hit count prices the hits as cache reads', () => {
  // The SDK maps a missing cached_tokens to 0 and keeps the provider's usage in raw.
  const usage = normalizeUsage({ inputTokens: 1000, outputTokens: 0, totalTokens: 1000, cachedInputTokens: 0,
    inputTokenDetails: { noCacheTokens: 1000, cacheReadTokens: 0 },
    raw: { prompt_tokens: 1000, completion_tokens: 0, prompt_cache_hit_tokens: 600 } })
  assert.equal(usage.cachedInputTokens, 600)
  assert.equal(usage.inputTokenDetails.noCacheTokens, 400)
  const hit = priceReportedTokenUsage({ providerId: 'deepseek', model: 'deepseek-flash', usage, at: null }).costUsd
  const miss = priceReportedTokenUsage({ providerId: 'deepseek', model: 'deepseek-flash',
    usage: normalizeUsage({ inputTokens: 1000, outputTokens: 0, totalTokens: 1000 }), at: null }).costUsd
  assert.ok(hit < miss, 'cache hits are priced below uncached input')
})
