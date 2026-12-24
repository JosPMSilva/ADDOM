import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeProviderProcessingMode,
  resolveProviderProcessingMode,
} from '../../src/common/api-clients/provider-processing-mode.mjs'

test('processing mode defaults to standard and rejects unknown values', () => {
  assert.equal(normalizeProviderProcessingMode(), 'standard')
  assert.equal(normalizeProviderProcessingMode('FAST'), 'fast')
  assert.equal(normalizeProviderProcessingMode('turbo'), 'standard')
})

test('GPT-6 Fast sends the priority service tier on the API key and the ChatGPT plan', () => {
  for (const modelId of ['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna']) {
    for (const [authMethod, serviceTier] of [['api_key', 'priority'], ['chatgpt_plan', 'priority']]) {
      const processing = resolveProviderProcessingMode({
        providerId: 'openai',
        modelId,
        authMethod,
        providerConfigured: true,
        requestedMode: 'fast',
      })

      assert.deepEqual(processing.availableModes, ['standard', 'fast'])
      assert.deepEqual(processing.request, { serviceTier })
      assert.equal(processing.premiumPricing, true)
    }
  }
})

test('Anthropic Fast is available only for qualified Opus API-key requests', () => {
  for (const modelId of ['claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8']) {
    const processing = resolveProviderProcessingMode({
      providerId: 'anthropic',
      modelId,
      authMethod: 'api_key',
      providerConfigured: true,
      requestedMode: 'fast',
      returnedProviderMode: 'fast',
    })

    assert.deepEqual(processing.availableModes, ['standard', 'fast'])
    assert.deepEqual(processing.request, { speed: 'fast' })
    assert.equal(processing.returnedMode, 'fast')
    assert.equal(processing.effectiveMode, 'fast')
  }

  const fable = resolveProviderProcessingMode({
    providerId: 'anthropic',
    modelId: 'claude-fable-5-1',
    authMethod: 'api_key',
    providerConfigured: true,
    requestedMode: 'fast',
  })
  assert.deepEqual(fable.availableModes, ['standard'])
})

test('returned provider state takes precedence over the requested processing mode', () => {
  const returnedDefault = resolveProviderProcessingMode({
    providerId: 'openai',
    modelId: 'gpt-5.4',
    authMethod: 'api_key',
    providerConfigured: true,
    requestedMode: 'fast',
    returnedProviderMode: 'default',
  })
  const returnedPriority = resolveProviderProcessingMode({
    providerId: 'openai',
    modelId: 'gpt-5.4',
    authMethod: 'api_key',
    providerConfigured: true,
    requestedMode: 'standard',
    returnedProviderMode: 'priority',
  })

  assert.equal(returnedDefault.returnedMode, 'standard')
  assert.equal(returnedDefault.effectiveMode, 'standard')
  assert.equal(returnedPriority.returnedMode, 'fast')
  assert.equal(returnedPriority.effectiveMode, 'fast')
})

