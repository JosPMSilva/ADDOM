import test from 'node:test'
import assert from 'node:assert/strict'

import { getModelCatalogProvider } from '../../src/common/api-clients/model-catalog.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { anthropicCountRequest } from '../../src/main/api-clients/provider-token-count.mjs'

const blockBinding = { prefixMismatchBehavior: 'drop_block' }

function getCatalogModel(provider, modelId) {
  return (provider?.models || []).find((model) => model.id === modelId) || null
}

test('anthropic family catalog resolution keeps the curated default and curated field provenance', () => {
  const provider = getModelCatalogProvider('anthropic')
  const model = getCatalogModel(provider, 'claude-sonnet-5-5')

  assert.ok(provider)
  assert.equal(provider.defaultModel, 'claude-sonnet-5-6')
  assert.deepEqual(provider.models.map((row) => row.id), [
    'claude-opus-5-6',
    'claude-sonnet-5-6',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-fable-5-2',
    'claude-fable-5-1',
    'claude-haiku-5-5',
  ])
  assert.ok(model)
  assert.equal(model.capabilities.reasoning.supported, true)
  assert.equal(model.provenance.fields.limits.trustLevel, 'override')
  assert.equal(model.provenance.fields.pricing.trustLevel, 'override')
})

test('anthropic adaptive-thinking models never emit legacy budget tokens', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5-5',
  })
  const deepConfig = transform.resolveInvocationConfig({
    requestContext: {
      variantId: 'deep',
    },
  })

  assert.deepEqual(transform.buildProviderOptions(), {
    anthropic: { thinking: { type: 'adaptive', display: 'summarized', blockBinding }, effort: 'high' },
  })
  assert.equal(transform.registryModel?.capabilities?.reasoning?.providerControls?.includes('anthropic:thinking.budgetTokens'), false)
  assert.equal(transform.registryModel?.variants?.some((variant) => variant.id === 'deep'), true)
  assert.deepEqual(deepConfig.providerOptions, {
    anthropic: { thinking: { type: 'adaptive', display: 'summarized', blockBinding }, effort: 'max' },
  })
  assert.equal(transform.attachment.supportsVision, true)
  assert.equal(transform.attachment.inputModalities.includes('image'), true)
})

test('Claude Opus 5.5 keeps always-on adaptive thinking, update display, and a medium default', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-opus-5-5',
  })

  assert.deepEqual(transform.buildProviderOptions(), {
    anthropic: {
      thinking: { type: 'adaptive', display: 'updates', blockBinding },
      effort: 'medium',
    },
  })
  assert.deepEqual(transform.resolveInvocationConfig({
    runtimeSettings: { reasoningEffort: 'xhigh', thinkingType: 'disabled' },
  }).providerOptions, {
    anthropic: {
      thinking: { type: 'adaptive', display: 'updates', blockBinding },
      effort: 'xhigh',
    },
  })
})

test('Claude Opus 5.6 and Sonnet 5.6 default to medium effort, with no fast mode and thinking always on', () => {
  for (const [modelId, display] of [['claude-opus-5-6', 'updates'], ['claude-sonnet-5-6', 'summarized']]) {
    const transform = resolveProviderModelTransform({ providerId: 'anthropic', modelId })
    const thinking = { type: 'adaptive', display, blockBinding }
    assert.deepEqual(transform.buildProviderOptions(), { anthropic: { thinking, effort: 'medium' } }, modelId)
    // No fast mode on the Claude API, and thinking cannot be turned off.
    assert.deepEqual(transform.resolveInvocationConfig({
      runtimeSettings: { reasoningEffort: 'max', thinkingType: 'disabled' },
      requestContext: { processingMode: 'fast' },
    }).providerOptions, { anthropic: { thinking, effort: 'max' } }, modelId)
  }
})

// After a compaction summary the kept turns' thinking no longer matches what preceded it. Without
// this setting the API answers 400 to every later request of the thread, token counts included.
test('every Claude model asks the API to drop thinking an edited history invalidates, whatever the variant or effort', async () => {
  const models = getModelCatalogProvider('anthropic').models
  assert.ok(models.length > 0)
  for (const { id: model } of models) {
    for (const requestContext of [{}, { variantId: 'deep' }, { anthropic: { reasoningEffort: 'low' } }]) {
      const request = await captureProviderRequest({ providerId: 'anthropic', apiKey: 'synthetic', model, requestContext,
        messages: [{ role: 'user', content: 'Hi.' }] })
      const label = `${model} ${JSON.stringify(requestContext)}`
      for (const sent of [request, anthropicCountRequest(request)]) {
        assert.equal(sent.body.thinking.type, 'adaptive', label)
        assert.deepEqual(sent.body.thinking.block_binding, { prefix_mismatch_behavior: 'drop_block' }, label)
        assert.match(sent.headers['anthropic-beta'], /thinking-binding-controls-2026-08-01/, label)
      }
    }
  }
})

test('anthropic family transform merges runtime reasoning effort into Anthropic provider options', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5-5',
  })

  const config = transform.resolveInvocationConfig({
    runtimeSettings: {
      reasoningEffort: 'max',
    },
  })

  assert.deepEqual(config.providerOptions, {
    anthropic: {
      thinking: { type: 'adaptive', display: 'summarized', blockBinding },
      effort: 'max',
    },
  })
})

test('anthropic family transform sends Fast only for eligible Opus models', () => {
  for (const modelId of ['claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8']) {
    const transform = resolveProviderModelTransform({ providerId: 'anthropic', modelId })
    const config = transform.resolveInvocationConfig({
      requestContext: { processingMode: 'fast' },
    })
    assert.equal(config.providerOptions?.anthropic?.speed, 'fast')
  }

  const fable = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-fable-5-1',
  }).resolveInvocationConfig({ requestContext: { processingMode: 'fast' } })
  assert.equal(fable.providerOptions?.anthropic?.speed, undefined)
})

test('current Anthropic models keep adaptive thinking when a stale thinking setting asks to disable it', () => {
  for (const modelId of ['claude-fable-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']) {
    const transform = resolveProviderModelTransform({ providerId: 'anthropic', modelId })
    const disabledConfig = transform.resolveInvocationConfig({
      runtimeSettings: { thinkingType: 'disabled', reasoningEffort: 'high' },
    })
    assert.deepEqual(disabledConfig.providerOptions, {
      anthropic: { thinking: { type: 'adaptive', display: 'summarized', blockBinding }, effort: 'high' },
    }, modelId)
  }
})

test('anthropic family transform sends adaptive thinking and effort for Claude Haiku 5.5', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-haiku-5-5',
  })

  const config = transform.resolveInvocationConfig({
    runtimeSettings: {
      reasoningEffort: 'high',
    },
  })

  assert.deepEqual(config.providerOptions, {
    anthropic: {
      thinking: { type: 'adaptive', display: 'summarized', blockBinding },
      effort: 'high',
    },
  })
  const controls = transform.registryModel?.capabilities?.reasoning?.providerControls || []
  assert.equal(controls.includes('anthropic:effort'), true)
  assert.equal(controls.includes('anthropic:thinking.budgetTokens'), false)
})

test('Claude Haiku 5.5 defaults to medium effort with summarized thinking, not progress display', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-haiku-5-5',
  })
  const deepConfig = transform.resolveInvocationConfig({
    requestContext: { variantId: 'deep' },
  })

  assert.deepEqual(transform.buildProviderOptions(), {
    anthropic: { thinking: { type: 'adaptive', display: 'summarized', blockBinding }, effort: 'medium' },
  })
  assert.deepEqual(deepConfig.providerOptions, {
    anthropic: { thinking: { type: 'adaptive', display: 'summarized', blockBinding }, effort: 'max' },
  })
  for (const variant of transform.registryModel?.variants || []) {
    assert.equal(variant.providerOptions.anthropic.thinking.display, undefined, variant.id)
    assert.equal(variant.providerOptions.anthropic.thinking.budgetTokens, undefined, variant.id)
  }
})

test('saved Claude Haiku 4.5 selections move to Claude Haiku 5.5', () => {
  for (const modelId of ['claude-haiku-4-5', 'claude-haiku-4-5-20251001']) {
    const transform = resolveProviderModelTransform({ providerId: 'anthropic', modelId })
    assert.equal(transform.registryModel?.id, 'claude-haiku-5-5', modelId)
  }
  const provider = getModelCatalogProvider('anthropic')
  assert.equal(provider.models.some((model) => model.id.startsWith('claude-haiku-4')), false)
})

test('anthropic family transform keeps assistant phase out of normalized messages', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5',
  })
  const normalized = transform.normalizeMessages({
    messages: [
      { role: 'assistant', content: 'Working...', phase: 'commentary' },
    ],
  })

  assert.equal(Object.prototype.hasOwnProperty.call(normalized[0], 'phase'), false)
})

test('anthropic family transform filters empty content, preserves supported file input, and sanitizes tool call ids', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5',
  })
  const normalized = transform.normalizeMessages({
    messages: [
      { role: 'user', content: '' },
      {
        role: 'user',
        content: [
          { type: 'text', text: '' },
          { type: 'reasoning', text: '  ' },
          { type: 'file', fileName: 'spec.pdf', mimeType: 'application/pdf' },
          { type: 'image', fileName: 'diagram.png', mimeType: 'image/png' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'tool_call', call_id: 'call:1/with spaces', name: 'search', args: { q: 'docs' } },
        ],
      },
      {
        role: 'tool',
        content: [
          { type: 'tool_result', call_id: 'call:1/with spaces', name: 'search', result: { ok: true } },
        ],
      },
    ],
  })

  assert.equal(normalized.length, 3)
  assert.deepEqual(normalized[0].content, [
    { type: 'file', fileName: 'spec.pdf', mimeType: 'application/pdf', filename: 'spec.pdf', mediaType: 'application/pdf' },
    { type: 'image', fileName: 'diagram.png', mimeType: 'image/png', filename: 'diagram.png', mediaType: 'image/png' },
  ])
  assert.deepEqual(normalized[1].content, [
    { type: 'tool-call', call_id: 'call:1/with spaces', name: 'search', args: { q: 'docs' }, toolCallId: 'call_1_with_spaces', toolName: 'search', input: { q: 'docs' } },
  ])
  assert.deepEqual(normalized[2].content, [
    {
      type: 'tool-result',
      call_id: 'call:1/with spaces',
      name: 'search',
      result: { ok: true },
      toolCallId: 'call_1_with_spaces',
      toolName: 'search',
      output: { type: 'json', value: { ok: true } },
    },
  ])
  // Cache breakpoints come from the adapter, after the compaction replay.
  assert.equal(normalized[0].providerOptions, undefined)
})

test('anthropic family transform replays persisted providerHistoryParts and keeps redacted reasoning blocks', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5',
  })

  const normalized = transform.normalizeMessages({
    messages: [
      {
        role: 'assistant',
        content: 'Visible assistant text for UI only.',
        providerHistoryParts: [
          {
            type: 'reasoning',
            text: 'Anthropic thinking block.',
            providerOptions: {
              anthropic: {
                signature: 'sig_123',
              },
            },
          },
          {
            type: 'reasoning',
            text: '',
            providerOptions: {
              anthropic: {
                redactedData: 'redacted_blob',
              },
            },
          },
          {
            type: 'text',
            text: 'Visible assistant text for replay.',
          },
        ],
      },
    ],
  })

  assert.deepEqual(normalized, [
    {
      role: 'assistant',
      providerHistoryParts: [
        {
          type: 'reasoning',
          text: 'Anthropic thinking block.',
          providerOptions: {
            anthropic: {
              signature: 'sig_123',
            },
          },
        },
        {
          type: 'reasoning',
          text: '',
          providerOptions: {
            anthropic: {
              redactedData: 'redacted_blob',
            },
          },
        },
        {
          type: 'text',
          text: 'Visible assistant text for replay.',
        },
      ],
      content: [
        {
          type: 'reasoning',
          text: 'Anthropic thinking block.',
          providerOptions: {
            anthropic: {
              signature: 'sig_123',
            },
          },
        },
        {
          type: 'reasoning',
          text: '',
          providerOptions: {
            anthropic: {
              redactedData: 'redacted_blob',
            },
          },
        },
        {
          type: 'text',
          text: 'Visible assistant text for replay.',
        },
      ],
    },
  ])
})
