import test from 'node:test'
import assert from 'node:assert/strict'
import { generateText } from 'ai'
import { createMistral } from '@ai-sdk/mistral'

import { getModelCatalogProvider } from '../../src/common/api-clients/model-catalog.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'

function getCatalogModel(provider, modelId) {
  return (provider?.models || []).find((model) => model.id === modelId) || null
}

test('mistral family catalog resolution keeps the approved models and generated provenance', () => {
  const provider = getModelCatalogProvider('mistral')
  const small = getCatalogModel(provider, 'mistral-small-2603')

  assert.ok(provider)
  assert.equal(provider.defaultModel, 'mistral-large-4-0')
  assert.ok(getCatalogModel(provider, 'mistral-large-4-0'))
  assert.ok(small)
  assert.equal(small.provenance.source, 'models.dev')
  assert.equal(small.provenance.trustLevel, 'estimated')
  assert.ok(String(small.provenance.verifiedAt || '').trim())
  assert.equal(getCatalogModel(provider, 'codestral-2508'), null)
  assert.equal(getCatalogModel(provider, 'magistral-medium-2509'), null)
})

test('mistral family transform stays generic for provider options while preserving attachment truth', () => {
  const medium = resolveProviderModelTransform({
    providerId: 'mistral',
    modelId: 'mistral-large-4-0',
  })
  const small = resolveProviderModelTransform({
    providerId: 'mistral',
    modelId: 'mistral-small-2603',
  })

  assert.equal(medium.buildProviderOptions(), undefined)
  assert.equal(small.buildProviderOptions(), undefined)
  assert.equal(medium.adapterProfile.optionFamily, 'none')
  assert.equal(small.registryModel?.capabilities?.reasoning?.supported, true)
  assert.equal(medium.attachment.supportsVision, true)
  assert.equal(medium.attachment.supportsPdf, false)
  assert.deepEqual(medium.attachment.inputModalities, ['text', 'image'])
  assert.equal(small.attachment.supportsVision, true)
})

test('mistral family transform repairs tool-call ids, sequence ordering, and keeps assistant phase out', () => {
  const transform = resolveProviderModelTransform({
    providerId: 'mistral',
    modelId: 'mistral-large-4-0',
  })
  const normalized = transform.normalizeMessages({
    messages: [
      {
        role: 'assistant',
        content: [
          { type: 'tool_call', call_id: 'call:1/with spaces', name: 'search_code', args: { query: 'provider transform' } },
        ],
        phase: 'commentary',
      },
      {
        role: 'tool',
        content: [
          { type: 'tool_result', call_id: 'call:1/with spaces', name: 'search_code', result: { ok: true } },
        ],
      },
      { role: 'user', content: 'continue' },
    ],
  })

  assert.equal(Object.prototype.hasOwnProperty.call(normalized[0], 'phase'), false)
  assert.equal(normalized[0].content[0].toolCallId.length, 9)
  assert.match(normalized[0].content[0].toolCallId, /^[a-z0-9]+$/i)
  assert.equal(normalized[1].content[0].toolCallId, normalized[0].content[0].toolCallId)
  assert.deepEqual(normalized[1].content[0].output, {
    type: 'json',
    value: { ok: true },
  })
  assert.deepEqual(normalized[2], {
    role: 'assistant',
    content: [{ type: 'text', text: 'Done.' }],
  })
  assert.equal(normalized[3].role, 'user')
})

test('Mistral resolves shortening collisions across the outgoing transcript and keeps each result paired', async t => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('Unexpected network access') }
  t.after(() => { globalThis.fetch = originalFetch })
  const messages = ['call:abcdef-1n', 'call:abcdef-30'].flatMap((toolCallId, index) => [
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId, toolName: 'read_file', input: { path: String(index) } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName: 'read_file', output: { type: 'text', value: `result-${index}` } }] },
  ])
  const before = JSON.stringify(messages)
  const transform = resolveProviderModelTransform({ providerId: 'mistral', modelId: 'mistral-large-4-0' })
  const normalized = transform.normalizeMessages({ messages })
  assert.deepEqual(transform.normalizeMessages({ messages }), normalized, 'allocation is stable across requests')
  assert.equal(JSON.stringify(messages), before, 'normalization preserves stored raw IDs')
  let body
  const model = createMistral({ apiKey: 'synthetic', fetch: async (_url, init) => {
    body = JSON.parse(init.body)
    throw new Error('Stopped before transport')
  } })('mistral-large-4-0')
  await assert.rejects(generateText({ model, messages: normalized, maxRetries: 0 }), /Stopped before transport/)
  const calls = body.messages.flatMap(message => message.tool_calls || [])
  assert.equal(calls.length, 2)
  assert.notEqual(calls[0].id, calls[1].id)
  for (const [index, call] of calls.entries()) {
    assert.match(call.id, /^[a-zA-Z0-9]{9}$/)
    assert.equal(body.messages.find(message => message.tool_call_id === call.id)?.content, `result-${index}`)
  }
})

test('Mistral reserves collision resolutions within one parallel tool batch', () => {
  const ids = ['call:abcdef-1n', 'call:abcdef-30', 'call:abcdef-31']
  const messages = [
    { role: 'assistant', content: ids.map(toolCallId => ({ type: 'tool-call', toolCallId, toolName: 'read_file', input: {} })) },
    { role: 'tool', content: ids.toReversed().map(toolCallId => ({ type: 'tool-result', toolCallId, toolName: 'read_file',
      output: { type: 'text', value: toolCallId } })) },
  ]
  const rows = resolveProviderModelTransform({ providerId: 'mistral', modelId: 'mistral-large-4-0' }).normalizeMessages({ messages })
  const calls = rows[0].content
  assert.equal(new Set(calls.map(call => call.toolCallId)).size, 3)
  for (const [index, call] of calls.entries()) {
    assert.match(call.toolCallId, /^[a-zA-Z0-9]{9}$/)
    assert.equal(rows[1].content.find(result => result.toolCallId === call.toolCallId).output.value, ids[index])
  }
})

test('mistral route asks for watermarked text on chat completions only', async () => {
  const { default: mistralProviderAdapter, withMistralWatermarking } = await import('../../src/main/api-clients/ai-provider-mistral.mjs')
  let sentBody = null
  const model = mistralProviderAdapter.buildModel({
    apiKey: 'synthetic',
    modelId: 'mistral-small-2603',
    fetchImpl: async (_url, init) => {
      sentBody = JSON.parse(init.body)
      throw new Error('Stopped before transport')
    },
  })
  await assert.rejects(generateText({ model, prompt: 'hi', maxRetries: 0 }), /Stopped before transport/)
  assert.equal(sentBody.watermarking, true)
  assert.equal(sentBody.model, 'mistral-small-2603')

  let otherInit = null
  await withMistralWatermarking(async (_url, init) => { otherInit = init })('https://api.mistral.ai/v1/models', { method: 'GET' })
  assert.deepEqual(otherInit, { method: 'GET' })
})
