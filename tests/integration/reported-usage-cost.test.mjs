import test from 'node:test'
import assert from 'node:assert/strict'
import {
  estimateSingleTurnCost,
  priceReportedTokenUsage,
  resolveEffectiveTokenPricing,
} from '../../src/main/chat/chat-cost-estimator.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { resolveRegistryModel } from '../../src/main/api-clients/model-registry.mjs'
import { buildPricingFromRawCost } from '../../scripts/lib/model-catalog-pricing.mjs'
import { normalizeUsage } from '../../src/main/api-clients/ai-provider-stream-utils.mjs'
import { buildOpenAIBackgroundResponsePayload } from '../../src/main/api-clients/openai-background-runtime.mjs'
import { buildStandaloneCompactionUsagePayload } from '../../src/main/chat/chat-usage-compaction.mjs'

test('OpenRouter provider cost overrides rate cards while retaining normalized context tokens', () => {
  for (const reported of [0, 0.012345]) {
    const usage = normalizeUsage({ prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200, cost: reported })
    const request = { providerId: 'openrouter', model: 'openai/gpt-5.4', usage }
    const priced = priceReportedTokenUsage(request)
    assert.deepEqual(priced, { costUsd: reported, costAvailable: true, costBasis: 'provider_reported' })
    const payload = buildChatUsagePayload(request)
    assert.equal(payload.costUsd, reported)
    assert.equal(payload.costBasis, 'provider_reported')
    assert.equal(payload.usage.inputTokens, 1000)
    assert.equal(payload.usage.outputTokens, 200)
    assert.equal(payload.usage.totalTokens, 1200)
    const compaction = buildStandaloneCompactionUsagePayload({ ...request, threadId: 'thread', turnId: 'turn', usageId: 'fixture' })
    assert.equal(compaction.costUsd, reported)
    assert.equal(compaction.costBasis, 'provider_reported')
    assert.equal(priceReportedTokenUsage({ ...request, model: 'vendor/unpriced' }).costUsd, reported)
  }
})

test('invalid OpenRouter costs fall back to route pricing and native providers ignore raw cost', () => {
  const usage = { inputTokens: 1000, outputTokens: 200 }
  const request = { providerId: 'openrouter', model: 'openai/gpt-5.4' }
  const estimate = priceReportedTokenUsage({ ...request, usage })
  for (const cost of [-1, NaN, Infinity, null, '', '0.1', false]) {
    assert.deepEqual(priceReportedTokenUsage({ ...request, usage: { ...usage, raw: { cost } } }), estimate)
  }
  const native = { providerId: 'openai', model: 'gpt-5.4' }
  assert.deepEqual(priceReportedTokenUsage({ ...native, usage: { ...usage, raw: { input_tokens: 1000, output_tokens: 200, cost: 99 } } }), priceReportedTokenUsage({ ...native, usage }))
})

test('an OpenAI reply is charged for each web search, not for the pages it opened', () => {
  const usage = { input_tokens: 1000, output_tokens: 200, total_tokens: 1200 }
  const reply = (output) => buildOpenAIBackgroundResponsePayload({ status: 'completed', output_text: 'Done', usage, output })
  const cost = (payload, authMethod = 'api_key') => buildChatUsagePayload({
    providerId: 'openai', model: 'gpt-5.4', authMethod, usage: payload.usage }).costUsd
  const search = { type: 'web_search_call', status: 'completed', action: { type: 'search', queries: ['m31', 'm33'] } }
  const plain = cost(reply([]))
  const searched = reply([search, search, { ...search, status: 'failed' }, { ...search, action: { type: 'open_page', url: 'https://a.example' } }])
  assert.equal(searched.usage.webSearchCalls, 2)
  assert.ok(Math.abs(cost(searched) - plain - 0.02) < 1e-9)
  assert.equal(cost(searched, 'chatgpt_plan'), null)
})

test('a streamed OpenAI reply counts its web searches', async () => {
  const { openai } = await import('@ai-sdk/openai')
  const { createStreamWithTools } = await import('../../src/main/api-clients/ai-provider.mjs')
  const item = { id: 'ws_1', type: 'web_search_call', status: 'completed', action: { type: 'search', queries: ['m31'] } }
  const events = [
    { type: 'response.created', response: { id: 'resp_1', created_at: 1, model: 'gpt-5.4' } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress' } },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { id: 'resp_1', model: 'gpt-5.4', status: 'completed', output: [item],
      usage: { input_tokens: 100, output_tokens: 2, total_tokens: 102 } } },
  ]
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } })
  try {
    const reply = await createStreamWithTools('openai', 'synthetic-only', [{ role: 'user', content: 'Find M31' }], {
      model: 'gpt-5.4', tools: { web_search: openai.tools.webSearch({}) }, providerRuntimeSettings: { transportMode: 'responses_stream' },
    }, () => {}, () => {})
    assert.equal(reply.usage.webSearchCalls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a large output ceiling does not inflate the expected answer size', () => {
  const args = { providerId: 'openai', model: 'gpt-5.4', history: [{ role: 'user', content: 'Hello' }] }
  assert.equal(
    estimateSingleTurnCost({ ...args, modelContext: { maxOutputTokens: 128000 } }).estimatedOutputTokens,
    1100,
  )
  assert.equal(estimateSingleTurnCost({ ...args, modelContext: { maxOutputTokens: 500 } }).estimatedOutputTokens, 500)
})

test('catalog size thresholds apply long-context pricing only above the threshold', () => {
  const pricing = buildPricingFromRawCost({ input: 2, tiers: [{ tier: { type: 'context', size: 272000 }, input: 4 }] })
  assert.equal(pricing.tiers[0].minPromptTokens, 272001)
  assert.equal('sizeUsdPer1M' in pricing.tiers[0], false)
  assert.equal(resolveEffectiveTokenPricing(pricing, 1000).inputUsdPer1M, 2)
  assert.equal(resolveEffectiveTokenPricing(pricing, 272000).inputUsdPer1M, 2)
  assert.equal(resolveEffectiveTokenPricing(pricing, 272001).inputUsdPer1M, 4)
})

test('reported usage prices cache separately and never bills reasoning twice', () => {
  const usage = {
    inputTokens: 1000,
    outputTokens: 200,
    reasoningTokens: 100,
    inputTokenDetails: { cacheReadTokens: 400 },
  }
  const pricing = resolveRegistryModel('openai', 'gpt-5.4').model.pricing
  const cost = priceReportedTokenUsage({ providerId: 'openai', model: 'gpt-5.4', usage })
  assert.equal(cost.costAvailable, true)
  const expected =
    (600 * pricing.inputUsdPer1M + 400 * pricing.cacheReadUsdPer1M + 200 * pricing.outputUsdPer1M) / 1000000
  assert.ok(Math.abs(cost.costUsd - expected) < 1e-12)
  assert.equal(cost.costBasis, 'reported_tokens')
  assert.equal(buildChatUsagePayload({ providerId: 'openai', model: 'gpt-5.4', usage }).costUsd, cost.costUsd)
})

test('OpenAI usage without an explicit total counts reasoning only within output', () => {
  const payload = buildChatUsagePayload({ providerId: 'openai', model: 'gpt-6-luna',
    usage: { inputTokens: 1000, outputTokens: 200, reasoningTokens: 100 } })
  assert.equal(payload.usage.totalTokens, 1200)
  assert.equal(payload.latestMeasuredTurnTokens, 1200)
  assert.equal(payload.providerTotalTokens, 1200)
})

test('cache detail aliases receive the same measured cache discount', () => {
  const request = { providerId: 'openai', model: 'gpt-6-luna' }
  const usage = { inputTokens: 1000, outputTokens: 200 }
  const canonical = priceReportedTokenUsage({ ...request, usage: { ...usage, inputTokenDetails: { cacheReadTokens: 400 } } })
  const alias = priceReportedTokenUsage({ ...request, usage: { ...usage, inputTokenDetails: { cachedTokens: 400 } } })
  assert.equal(alias.costUsd, canonical.costUsd)
})

test('OpenAI measured Fast charges use the reported tier across cache and long-context rates', () => {
  for (const inputTokens of [1000, 272001]) {
    const request = { providerId: 'openai', model: 'gpt-6-luna',
      usage: { inputTokens, outputTokens: 200, inputTokenDetails: { cacheReadTokens: 400, cacheWriteTokens: 100 } } }
    const standard = priceReportedTokenUsage({ ...request, serviceTier: 'default' })
    const fast = priceReportedTokenUsage({ ...request, serviceTier: 'priority' })
    assert.equal(fast.costUsd, standard.costUsd * 2)
    assert.equal(buildChatUsagePayload({ ...request, providerResponseMeta: { serviceTier: 'priority' } }).costUsd, fast.costUsd)
    assert.equal(priceReportedTokenUsage({ ...request, authMethod: 'chatgpt_plan', serviceTier: 'priority' }).costBasis, 'included_in_plan')
  }
})

test('Anthropic Opus 5.5 Fast uses its own fast-mode rates', () => {
  const request = { providerId: 'anthropic', model: 'claude-opus-5-5', history: [{ role: 'user', content: 'Hello' }] }
  const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000, inputTokenDetails: { cacheReadTokens: 500_000 } }
  const fast = priceReportedTokenUsage({ ...request, usage, serviceTier: 'fast' })
  assert.equal(fast.costAvailable, true)
  assert.equal(fast.costUsd, 0.5 * 8 + 0.5 * 0.4 + 40)
  const standard = priceReportedTokenUsage({ ...request, usage })
  assert.equal(standard.costUsd, 0.5 * 4 + 0.5 * 0.2 + 20)
  const estimate = estimateSingleTurnCost({ ...request, serviceTier: 'fast' })
  assert.equal(estimate.usdAvailable, true)
  const expected = (estimate.estimatedInputTokens * 8 + estimate.estimatedOutputTokens * 40) / 1_000_000
  assert.ok(Math.abs(estimate.estimatedUsd - expected) < 1e-12)
})

test('unpriced OpenAI tiers remain unavailable rather than becoming Standard charges', () => {
  const request = { providerId: 'openai', model: 'gpt-6-luna', usage: { inputTokens: 1000, outputTokens: 100 } }
  for (const serviceTier of ['flex', 'scale', 'future-tier']) {
    const cost = priceReportedTokenUsage({ ...request, serviceTier })
    assert.equal(cost.costAvailable, false)
    assert.equal(cost.costUsd, null)
  }
  assert.equal(priceReportedTokenUsage({ ...request, model: 'gpt-4o', serviceTier: 'priority' }).costAvailable, false)
  for (const model of ['gpt-5.4', 'gpt-5.5']) {
    assert.equal(priceReportedTokenUsage({ ...request, model, serviceTier: 'priority', usage: { inputTokens: 272001, outputTokens: 100 } }).costAvailable, false)
  }
  const standard = priceReportedTokenUsage({ ...request, model: 'gpt-5.5' })
  const fast = priceReportedTokenUsage({ ...request, model: 'gpt-5.5', serviceTier: 'priority' })
  assert.equal(fast.costUsd, standard.costUsd * 2.5)
})

test('OpenAI normalized usage cannot fabricate pricing when raw input or output counts are absent', () => {
  for (const raw of [{ total_tokens: 1200 }, { input_tokens: 1000 }, { output_tokens: 200 }]) {
    const usage = { inputTokens: raw.input_tokens ?? 0, outputTokens: raw.output_tokens ?? 0, raw }
    const cost = priceReportedTokenUsage({ providerId: 'openai', model: 'gpt-6-luna', usage })
    assert.equal(cost.costUsd, null)
    assert.equal(cost.costAvailable, false)
  }
  const explicitZero = priceReportedTokenUsage({ providerId: 'openai', model: 'gpt-6-luna',
    usage: { inputTokens: 0, outputTokens: 200, raw: { input_tokens: 0, output_tokens: 200 } } })
  assert.equal(explicitZero.costAvailable, true)
})

test('normalized incomplete token breakdown is not priced as a complete call', () => {
  for (const raw of [{ totalTokens: 1000 }, { inputTokens: 1000 }, { outputTokens: 200 }]) {
    const usage = normalizeUsage(raw)
    const cost = priceReportedTokenUsage({ providerId: 'deepseek', model: 'deepseek-flash', usage })
    assert.equal(cost.costUsd, null)
    assert.equal(cost.costAvailable, false)
  }
  const usage = normalizeUsage({ inputTokens: 0, outputTokens: 200 })
  assert.equal(priceReportedTokenUsage({ providerId: 'deepseek', model: 'deepseek-flash', usage }).costAvailable, true)
  const inconsistent = normalizeUsage({ inputTokens: 0, outputTokens: 0, totalTokens: 1000 })
  assert.equal(priceReportedTokenUsage({ providerId: 'deepseek', model: 'deepseek-flash', usage: inconsistent }).costAvailable, false)
})

test('local routes have no provider token charge while Ollama cloud aliases remain unknown', () => {
  for (const providerId of ['lmstudio', 'ollama']) {
    const result = priceReportedTokenUsage({ providerId, model: 'fixture/local', usage: { inputTokens: 100, outputTokens: 20 } })
    assert.equal(result.costBasis, 'local_no_charge')
    assert.equal(result.costUsd, 0)
    assert.equal(estimateSingleTurnCost({ providerId, model: 'fixture/local' }).costBasis, 'local_no_charge')
  }
  assert.equal(priceReportedTokenUsage({ providerId: 'ollama', model: 'fixture:cloud', usage: { inputTokens: 100, outputTokens: 20 } }).costBasis, 'unavailable')
})

test('DeepSeek prices by request time: peak in the weekday windows, off-peak outside them, peak when the time is unknown', () => {
  const pricing = resolveRegistryModel('deepseek', 'deepseek-flash').model.pricing
  const cases = [
    // 2026-10-21 is a Wednesday.
    ['2026-10-21T02:30:00Z', 'peak', 0.3],
    ['2026-10-21T08:00:00Z', 'peak', 0.3],
    ['2026-10-21T05:00:00Z', 'off-peak', 0.15],
    ['2026-10-21T04:00:00Z', 'off-peak', 0.15],
    ['2026-10-21T10:00:00Z', 'off-peak', 0.15],
    ['2026-10-21T00:59:00Z', 'off-peak', 0.15],
    // 2026-10-24 is a Saturday: no peak windows.
    ['2026-10-24T02:30:00Z', 'off-peak', 0.15],
  ]
  for (const [at, tier, input] of cases) {
    const effective = resolveEffectiveTokenPricing(pricing, 1000, { at: Date.parse(at) })
    assert.equal(effective.appliedTierId, tier, at)
    assert.equal(effective.inputUsdPer1M, input, at)
    const reported = priceReportedTokenUsage({ providerId: 'deepseek', model: 'deepseek-flash',
      usage: { inputTokens: 1_000_000, outputTokens: 0 }, at: Date.parse(at) })
    assert.equal(Number(reported.costUsd.toFixed(6)), input, at)
  }
  const unknown = resolveEffectiveTokenPricing(pricing, 1000, { at: null })
  assert.equal(unknown.appliedTierId, undefined)
  assert.equal(unknown.inputUsdPer1M, 0.3)
  const peakEstimate = estimateSingleTurnCost({ providerId: 'deepseek', model: 'deepseek-flash',
    history: [{ role: 'user', content: 'Hello' }], at: Date.parse('2026-10-21T02:30:00Z') })
  const offPeakEstimate = estimateSingleTurnCost({ providerId: 'deepseek', model: 'deepseek-flash',
    history: [{ role: 'user', content: 'Hello' }], at: Date.parse('2026-10-21T05:00:00Z') })
  assert.ok(Math.abs(peakEstimate.estimatedUsd - 2 * offPeakEstimate.estimatedUsd) < 1e-12)
})
