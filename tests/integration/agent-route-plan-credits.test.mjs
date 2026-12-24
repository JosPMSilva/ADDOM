import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAgentRouteCatalog } from '../../src/main/moa/agent-route-catalog.mjs'

const planRoutes = (models) => buildAgentRouteCatalog({
  providerManifest: [{ id: 'openai', name: 'OpenAI', models }],
  resolveReadiness: () => ({ ready: true, authMethod: 'chatgpt_plan' }),
}).filter((route) => route.provider_id === 'openai')

test('plan routes stay included and show how fast each one uses the limit', () => {
  const routes = planRoutes([])
  const use = (id) => routes.find((route) => route.model_id === id).plan_limit_use
  assert.equal(routes.find((route) => route.model_id === 'gpt-6-luna').cost, 'included_in_plan')
  assert.equal(use('gpt-6-luna'), 'low')
  assert.equal(use('gpt-6.1-terra'), 'medium')
  assert.equal(use('gpt-6.2-sol'), 'medium')
  assert.equal(use('gpt-6.2-astra'), 'high')
  assert.equal(use('gpt-6-astra'), 'high')
})

test('a plan model with no known price reports unknown limit use', () => {
  const route = planRoutes([{ id: 'gpt-unlisted-test' }]).find((row) => row.model_id === 'gpt-unlisted-test')
  assert.equal(route.plan_limit_use, 'unknown')
})

test('routes carry a release date only when the registry has one', () => {
  const routes = planRoutes([{ id: 'dated-test', releaseDate: '2026-11-17' }, { id: 'undated-test' }])
  assert.equal(routes.find((route) => route.model_id === 'dated-test').release_date, '2026-11-17')
  assert.equal('release_date' in routes.find((route) => route.model_id === 'undated-test'), false)
})

test('API routes show cached rates and label the direct list price only when the gateway has no price', () => {
  const routes = buildAgentRouteCatalog({
    providerManifest: [
      { id: 'mistral', name: 'Mistral', models: [{ id: 'cost-test', pricing: { inputUsdPer1M: 2, cacheReadUsdPer1M: 0.5, outputUsdPer1M: 6 } }] },
      { id: 'openrouter', models: [
        { id: 'openai/gpt-6-astra', pricing: null },
        { id: 'openai/gpt-6-sol', pricing: { inputUsdPer1M: 3, outputUsdPer1M: 9 } },
      ] },
    ],
    resolveReadiness: () => ({ ready: true, authMethod: 'api_key' }),
  })
  assert.deepEqual(routes.find((route) => route.model_id === 'cost-test').pricing,
    { input_usd_per_million: 2, cached_input_usd_per_million: 0.5, output_usd_per_million: 6 })
  const relayed = routes.find((route) => route.provider_id === 'openrouter' && route.model_id === 'openai/gpt-6-astra')
  const direct = routes.find((route) => route.provider_id === 'openai' && route.model_id === 'gpt-6-astra')
  assert.equal(relayed.pricing.basis, 'direct_provider_list_price')
  assert.equal(relayed.pricing.input_usd_per_million, direct.pricing.input_usd_per_million)
  assert.equal(direct.pricing.basis, undefined)
  const priced = routes.find(route => route.provider_id === 'openrouter' && route.model_id === 'openai/gpt-6-sol')
  assert.deepEqual(priced.pricing, { input_usd_per_million: 3, output_usd_per_million: 9 })
})
