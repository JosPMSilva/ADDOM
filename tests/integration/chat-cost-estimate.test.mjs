import test from 'node:test'
import assert from 'node:assert/strict'
import {
  estimateSingleTurnCost,
  resolveEffectiveTokenPricing,
} from '../../src/main/chat/chat-cost-estimator.mjs'
import { estimateDispatchedPromptOccupancy } from '../../src/main/chat/context-occupancy-estimator.mjs'
import { measureDispatchEnvelope } from '../../src/main/chat/dispatch-envelope-snapshot.mjs'

test('pre-turn cost counts dispatched system text and tool schemas and the measured input of the same request', () => {
  const request = { providerId: 'deepseek', model: 'deepseek-chat', authMethod: 'api_key',
    history: [{ role: 'system', content: 'Follow the project instructions. '.repeat(200) }, { role: 'user', content: 'Read the file' }],
    activeToolDefinitions: { read_file: { description: 'Read a file. '.repeat(500), inputSchema: { type: 'object', properties: { path: { type: 'string' } } } } } }
  const raw = estimateDispatchedPromptOccupancy(request).diagnostics.rawTokenEstimate
  const dispatchEnvelope = measureDispatchEnvelope({ messages: request.history, tools: request.activeToolDefinitions,
    providerId: request.providerId, model: request.model, threadId: 'cost-thread', turnId: 'measured' })
  const providerTokens = Math.ceil(dispatchEnvelope.inputTokens * 0.85)
  // The same request again: the measured input, no reply and no change.
  const countAnchor = { providerId: request.providerId, model: request.model, authMethod: request.authMethod, providerTokens,
    estimateTokens: dispatchEnvelope.inputTokens, outputTokens: 0, reasoningTokens: 0, checkpointId: '', replyEventIds: null }
  const prompt = estimateDispatchedPromptOccupancy({ ...request, countAnchor, threadId: 'cost-thread' })
  const cost = estimateSingleTurnCost({ ...request, countAnchor, threadId: 'cost-thread' })
  assert.equal(prompt.countSource, 'anchored')
  assert.equal(prompt.occupancyConfidence, 'calibrated_estimate')
  assert.equal(cost.estimatedInputTokens, prompt.tokenEstimate)
  assert.equal(cost.estimatedInputTokens, providerTokens)
  assert.equal(estimateSingleTurnCost({ ...request, authMethod: 'account', countAnchor }).estimatedInputTokens,
    estimateDispatchedPromptOccupancy({ ...request, authMethod: 'account' }).tokenEstimate, 'another route is not anchored')
  assert.equal(cost.promptRawInputEstimateTokens, raw)
  assert.ok(cost.estimatedInputTokens > estimateSingleTurnCost({ ...request, activeToolDefinitions: {} }).estimatedInputTokens)
})

test('estimateSingleTurnCost returns pricing-backed USD estimate for curated models', () => {
  const estimate = estimateSingleTurnCost({
    providerId: 'openai',
    model: 'gpt-5.4',
    mode: 'execute',
    history: [
      { role: 'system', content: 'You are ADDOM.' },
      { role: 'user', content: 'Refactor src/main/ipc-handlers/chat.mjs into modules.' },
    ],
    modelContext: {
      limitTokens: 400000,
      maxOutputTokens: 128000,
    },
  })

  assert.equal(estimate.providerId, 'openai')
  assert.equal(estimate.model, 'gpt-5.4')
  assert.ok(estimate.estimatedInputTokens > 0)
  assert.ok(estimate.estimatedOutputTokens > 0)
  assert.ok(estimate.estimatedTotalTokens >= estimate.estimatedInputTokens)
  assert.equal(estimate.usdAvailable, true)
  assert.ok(Number(estimate.estimatedUsd) > 0)
  assert.equal(estimate.estimateConfidence, 'token_plus_pricing')
  assert.equal(estimate.pricingWarning, '')
})

test('estimateSingleTurnCost falls back to token-only estimate for unknown model pricing', () => {
  const estimate = estimateSingleTurnCost({
    providerId: 'openai',
    model: 'custom-dev-model',
    mode: 'plan',
    history: [{ role: 'user', content: 'Generate a plan only.' }],
    modelContext: {
      limitTokens: 64000,
      maxOutputTokens: null,
    },
  })

  assert.ok(estimate.estimatedTotalTokens > 0)
  assert.equal(estimate.usdAvailable, false)
  assert.equal(estimate.estimatedUsd, null)
  assert.equal(estimate.estimateConfidence, 'token_only')
})

test('estimateSingleTurnCost leaves a Perplexity turn unpriced: the Agent API bills the whole run', () => {
  const estimate = estimateSingleTurnCost({
    providerId: 'perplexity',
    model: 'sonar-pro',
    mode: 'execute',
    history: [{ role: 'user', content: 'Summarize latest AI policy changes.' }],
    modelContext: {
      limitTokens: 200000,
      maxOutputTokens: 8000,
    },
  })

  assert.equal(estimate.usdAvailable, false)
  assert.equal(estimate.estimatedUsd, null)
  assert.ok(estimate.estimatedInputTokens > 0)
  assert.equal(estimate.estimateConfidence, 'token_only')
  assert.match(String(estimate.pricingWarning), /request-fee/i)
})

test('resolveEffectiveTokenPricing picks the matching prompt-size pricing tier', () => {
  const pricing = resolveEffectiveTokenPricing({
    inputUsdPer1M: 2,
    outputUsdPer1M: 12,
    cacheReadUsdPer1M: 0.2,
    tiers: [
      {
        id: 'context_over_200k',
        minPromptTokens: 200001,
        inputUsdPer1M: 4,
        outputUsdPer1M: 18,
        cacheReadUsdPer1M: 0.4,
      },
    ],
  }, 250000)

  assert.equal(pricing.appliedTierId, 'context_over_200k')
  assert.equal(pricing.inputUsdPer1M, 4)
  assert.equal(pricing.outputUsdPer1M, 18)
  assert.equal(pricing.cacheReadUsdPer1M, 0.4)
})
