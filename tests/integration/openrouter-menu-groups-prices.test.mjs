import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeOpenRouterLiveModelRow } from '../../src/common/api-clients/openrouter-live-models.mjs'
import { formatOpenRouterNamespaceLabel, getOpenRouterNamespace } from '../../src/common/api-clients/model-catalog-visibility.mjs'
import { modelSelectorDetails } from '../../src/renderer/components/chat/model-selector-details.mjs'

test('OpenRouter "~vendor" alias routes join the vendor group with its proper name', () => {
  assert.equal(getOpenRouterNamespace('~anthropic/claude-sonnet-latest'), 'anthropic')
  assert.equal(formatOpenRouterNamespaceLabel(getOpenRouterNamespace('~openai/gpt-latest')), 'OpenAI')
  assert.equal(formatOpenRouterNamespaceLabel(getOpenRouterNamespace('~deepseek/deepseek-latest')), 'DeepSeek')
  assert.equal(formatOpenRouterNamespaceLabel(getOpenRouterNamespace('~x-ai/grok-latest')), 'xAI')
  assert.equal(formatOpenRouterNamespaceLabel('z-ai'), 'Z.ai')
})

test('OpenRouter per-token prices reach the model menu as USD per 1M tokens', () => {
  const row = normalizeOpenRouterLiveModelRow({
    id: 'openai/gpt-5.4-mini', context_length: 400000,
    pricing: { prompt: '0.00000075', completion: '0.0000045', request: '0' },
  })
  assert.equal(row.pricing.inputUsdPer1M, 0.75)
  assert.equal(row.pricing.outputUsdPer1M, 4.5)
  const t = (key, values = {}) => key.endsWith('catalogRates') ? `rates ${values.input}/${values.output}` : key.endsWith('contextTokens') ? `ctx ${values.count}` : key
  assert.equal(modelSelectorDetails(row, { id: 'openrouter' }, t), 'ctx 400000 · rates 0.75/4.5')
  // Variable pricing (-1) stays unknown.
  assert.equal(normalizeOpenRouterLiveModelRow({ id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } }).pricing, undefined)
})
