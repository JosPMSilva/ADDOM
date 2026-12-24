import test from 'node:test'
import assert from 'node:assert/strict'

import { getModelCatalogProvider } from '../../src/common/api-clients/model-catalog.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { listCatalogEffortValues } from '../../src/common/api-clients/catalog-reasoning-effort.mjs'

function getCatalogModel(provider, modelId) {
  return (provider?.models || []).find((model) => model.id === modelId) || null
}

test('gemini family catalog resolution keeps the curated default', () => {
  const provider = getModelCatalogProvider('gemini')
  const model = getCatalogModel(provider, 'gemini-4-carbon')

  assert.ok(provider)
  assert.equal(provider.defaultModel, 'gemini-helium')
  assert.ok(model)
  assert.equal(model.capabilities.reasoning.supported, true)
})

test('gemini family transform derives reasoning defaults and attachment truth from curated metadata', () => {
  const carbon = resolveProviderModelTransform({
    providerId: 'gemini',
    modelId: 'gemini-4-carbon',
  })

  assert.deepEqual(carbon.buildProviderOptions(), {
    google: { thinkingConfig: { includeThoughts: true, thinkingLevel: 'medium' } },
  })
  assert.equal(carbon.registryModel?.capabilities?.reasoning?.providerControls?.includes('google:thinkingConfig.thinkingLevel'), true)
  assert.deepEqual(listCatalogEffortValues('gemini', carbon.registryModel), ['low', 'medium', 'high'])
  assert.equal(carbon.attachment.supportsVision, true)
  assert.equal(carbon.attachment.supportsPdf, true)
  assert.equal(carbon.attachment.inputModalities.includes('image'), true)
})

test('gemini models send the thinking level of the chosen variant', () => {
  const hydrogen = resolveProviderModelTransform({
    providerId: 'gemini',
    modelId: 'gemini-4-hydrogen',
  })
  for (const level of ['low', 'xhigh']) {
    assert.deepEqual(hydrogen.resolveInvocationConfig({ requestContext: { variantId: level } }).providerOptions, {
      google: { thinkingConfig: { includeThoughts: true, thinkingLevel: level } },
    })
  }
})

// Google's thinking guide (2026-12-20): Carbon offers low to high (default medium);
// Neon and Hydrogen add xhigh (default high); Helium adds minimal through xhigh (default high).
test('Gemini 4 models list the thinking levels and defaults Google names', () => {
  for (const [modelId, levels, defaultLevel] of [
    ['gemini-4-carbon', ['low', 'medium', 'high'], 'medium'],
    ['gemini-4-neon', ['low', 'medium', 'high', 'xhigh'], 'high'],
    ['gemini-helium', ['minimal', 'low', 'medium', 'high', 'xhigh'], 'high'],
    ['gemini-4-hydrogen', ['low', 'medium', 'high', 'xhigh'], 'high'],
  ]) {
    const transform = resolveProviderModelTransform({ providerId: 'gemini', modelId })
    assert.deepEqual(transform.registryModel?.variants?.map((variant) => variant.id), levels, modelId)
    assert.deepEqual(transform.buildProviderOptions(), {
      google: { thinkingConfig: { includeThoughts: true, thinkingLevel: defaultLevel } },
    }, modelId)
  }
  const helium = resolveProviderModelTransform({ providerId: 'gemini', modelId: 'gemini-helium' })
  assert.deepEqual(helium.resolveInvocationConfig({ requestContext: { variantId: 'minimal' } }).providerOptions, {
    google: { thinkingConfig: { includeThoughts: true, thinkingLevel: 'minimal' } },
  })
})

test('gemini family transform keeps multimodal message shape unchanged', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'gemini',
    modelId: 'gemini-4-carbon',
  })
  const normalized = transform.normalizeMessages({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Summarize both attachments.' },
          { type: 'image', filename: 'diagram.png' },
          { type: 'file', filename: 'notes.pdf' },
        ],
      },
    ],
  })

  assert.ok(Array.isArray(normalized[0].content))
  assert.deepEqual(
    normalized[0].content.map((part) => part.type),
    ['text', 'image', 'file'],
  )
})
