import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

import { createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { estimateSingleTurnCost, priceReportedTokenUsage } from '../../src/main/chat/chat-cost-estimator.mjs'
import { delegationUnpricedRoutes } from '../../src/main/chat/delegation-approval.mjs'

// An Agent API run whose backend model differs from the saved Sonar ID and whose bill includes tool calls.
function completedRun(cost) {
  const events = [
    { type: 'response.created', response: { id: 'r_cost', object: 'response', created_at: 1790000000, model: 'different-backend-model',
      status: 'in_progress', output: [], usage: null }, sequence_number: 0 },
    { type: 'response.output_text.delta', sequence_number: 1, item_id: 'm_cost', output_index: 0, content_index: 0, delta: 'Answer.' },
    { type: 'response.completed', sequence_number: 2, response: { id: 'r_cost', object: 'response', created_at: 1790000000,
      model: 'different-backend-model', status: 'completed', output: [{ type: 'message', id: 'm_cost',
        content: [{ type: 'output_text', text: 'Answer.', annotations: [] }] }],
      usage: { input_tokens: 1000, output_tokens: 200, total_tokens: 1200, cost } } },
  ]
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

async function runUsage(cost) {
  const previousFetch = globalThis.fetch
  globalThis.fetch = async () => completedRun(cost)
  try {
    const result = await createSharedStreamWithTools({ adapter: resolveProviderAdapter('perplexity'), providerId: 'perplexity',
      apiKey: 'local-capture-only', messages: [{ role: 'user', content: 'Hello' }], options: { model: 'sonar-pro', streamTimeoutMs: 5000 } })
    return result.usage
  } finally { globalThis.fetch = previousFetch }
}

test('a Perplexity run is billed at the complete cost the Agent API reports', async () => {
  const usage = await runUsage({ input_cost: 0.02, output_cost: 0.005, tool_calls_cost: 0.1, total_cost: 0.125, currency: 'USD' })
  assert.deepEqual(priceReportedTokenUsage({ providerId: 'perplexity', model: 'sonar-pro', usage }),
    { costUsd: 0.125, costAvailable: true, costBasis: 'provider_reported' })
})

test('a Perplexity run without a usable USD total is not priced from the old Sonar rates', async () => {
  for (const cost of [undefined, { total_cost: 0.125, currency: 'EUR' }, { total_cost: -1, currency: 'USD' }]) {
    const usage = await runUsage(cost)
    const billed = priceReportedTokenUsage({ providerId: 'perplexity', model: 'sonar-pro', usage })
    assert.equal(billed.costAvailable, false, JSON.stringify(cost))
    assert.equal(billed.costUsd, null)
  }
})

test('a capped delegation to a Perplexity route asks before it runs', () => {
  assert.deepEqual(delegationUnpricedRoutes({ agentSettings: { limits: { maxCostUsd: 0.01 } },
    descriptors: [{ providerId: 'perplexity', model: 'sonar-pro' }] }), ['perplexity/sonar-pro'])
})

test('a turn estimate on a Perplexity route gives tokens without a price', () => {
  const estimate = estimateSingleTurnCost({ providerId: 'perplexity', model: 'sonar-pro', history: [{ role: 'user', content: 'Hello' }],
    modelContext: { limitTokens: 128_000, maxOutputTokens: 4_000 } })
  assert.equal(estimate.estimatedUsd, null)
  assert.ok(estimate.estimatedInputTokens > 0)
})
