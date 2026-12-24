import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeCatalogModelEntry } from '../../src/common/api-clients/model-catalog-schema.mjs'
import { resolveRegistryModel } from '../../src/main/api-clients/model-registry.mjs'
import {
  priceReportedTokenUsage,
  resolveEffectiveTokenPricing,
} from '../../src/main/chat/chat-cost-estimator.mjs'

test('Gemini Carbon price rise takes effect at midnight UTC on December 1', () => {
  const model = 'gemini-4-carbon'
  const date = '2026-12-01'
  const before = [2, 10, 0.1]
  const after = [4, 20, 0.2]
  const pricing = resolveRegistryModel('gemini', model).model.pricing
  for (const [at, expected] of [[Date.parse(date) - 1, before], [Date.parse(date), after], [Date.parse(date) + 86_400_000, after]]) {
    const effective = resolveEffectiveTokenPricing(pricing, 1000, { at })
    assert.deepEqual([effective.inputUsdPer1M, effective.outputUsdPer1M, effective.cacheReadUsdPer1M], expected)
    const cost = priceReportedTokenUsage({ providerId: 'gemini', model, at, usage: { inputTokens: 1_000_000,
      outputTokens: 1_000_000, inputTokenDetails: { cacheReadTokens: 500_000 } } })
    assert.equal(cost.costUsd, expected[0] * 0.5 + expected[2] * 0.5 + expected[1])
  }
  assert.equal(resolveEffectiveTokenPricing(pricing, 1000, { at: null }).inputUsdPer1M, before[0])
  assert.equal(resolveEffectiveTokenPricing(pricing, 1000, { at: 'invalid' }).inputUsdPer1M, before[0])
  assert.equal(normalizeCatalogModelEntry({ id: model, pricing }).pricing.tiers[0].effectiveFrom, `${date}T00:00:00Z`)
})

function rates(providerId, modelId) {
  const pricing = resolveRegistryModel(providerId, modelId)?.model?.pricing
  return [pricing?.inputUsdPer1M, pricing?.cacheReadUsdPer1M, pricing?.outputUsdPer1M]
}

function longRates(providerId, modelId) {
  const tier = resolveRegistryModel(providerId, modelId)?.model?.pricing?.tiers?.[0]
  return [tier?.minPromptTokens, tier?.inputUsdPer1M, tier?.cacheReadUsdPer1M, tier?.outputUsdPer1M]
}

test('Grok rate cards match the xAI pricing page, long tier from 200K prompt tokens', () => {
  assert.deepEqual(rates('grok', 'grok-4.6'), [2, 0.5, 6])
  assert.deepEqual(longRates('grok', 'grok-4.6'), [200_000, 4, 1, 12])
  assert.deepEqual(rates('grok', 'grok-4.3'), [1.25, 0.2, 2.5])
  assert.deepEqual(longRates('grok', 'grok-4.3'), [200_000, 2.5, 0.4, 5])
})

test('xAI long-context rates start at exactly 200,000 prompt tokens', () => {
  const pricing = resolveRegistryModel('grok', 'grok-4.6').model.pricing
  assert.equal(resolveEffectiveTokenPricing(pricing, 199_999).inputUsdPer1M, 2)
  assert.equal(resolveEffectiveTokenPricing(pricing, 200_000).inputUsdPer1M, 4)
  assert.equal(resolveEffectiveTokenPricing(pricing, 200_000).appliedTierId, 'long-context')
})

test('Grok 4.6 cached input is priced at the published cache rate', () => {
  const priced = priceReportedTokenUsage({
    providerId: 'grok',
    model: 'grok-4.6',
    usage: { inputTokens: 1000, outputTokens: 0, inputTokenDetails: { cacheReadTokens: 800 } },
  })
  // 200 uncached at $2 plus 800 cached at $0.50, per 1M tokens.
  assert.ok(Math.abs(priced.costUsd - (200 * 2 + 800 * 0.5) / 1_000_000) < 1e-12)
})

test('Mistral rate cards carry the cache-read rates', () => {
  assert.deepEqual(rates('mistral', 'mistral-large-4-0'), [0.7, 0.07, 2.1])
  assert.deepEqual(rates('mistral', 'mistral-small-2603'), [0.15, 0.015, 0.6])
})

test('Gemini 4 Neon, Helium and Hydrogen have flat rate cards', () => {
  assert.deepEqual(rates('gemini', 'gemini-4-neon'), [3, 0.15, 15])
  assert.deepEqual(rates('gemini', 'gemini-helium'), [1.5, 0.075, 7.5])
  assert.deepEqual(rates('gemini', 'gemini-4-hydrogen'), [1.5, 0.075, 7.5])
  for (const model of ['gemini-4-neon', 'gemini-helium', 'gemini-4-hydrogen']) {
    assert.equal(resolveRegistryModel('gemini', model).model.pricing.tiers, undefined, model)
  }
  const priced = priceReportedTokenUsage({
    providerId: 'gemini',
    model: 'gemini-4-hydrogen',
    usage: { inputTokens: 1_000_000, outputTokens: 0 },
  })
  assert.equal(priced.costAvailable, true)
  assert.ok(Math.abs(priced.costUsd - 1.5) < 1e-12)
})
