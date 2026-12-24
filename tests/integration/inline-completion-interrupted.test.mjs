import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

import { createSharedInlineCompletion, createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'

// A Responses stream that ends after text, without its completion event.
function cutShortStream() {
  const events = [
    { type: 'response.created', response: { id: 'r_cut', object: 'response', created_at: 1790000000, model: 'perplexity/sonar',
      status: 'in_progress', output: [], usage: null }, sequence_number: 0 },
    { type: 'response.output_text.delta', sequence_number: 1, item_id: 'm_cut', output_index: 0, content_index: 0, delta: 'Partial completion' },
  ]
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

test('an inline completion cut short is rejected like an interrupted chat stream', async () => {
  const previousFetch = globalThis.fetch
  globalThis.fetch = async () => cutShortStream()
  const messages = [{ role: 'user', content: 'Hello' }]
  try {
    const adapter = resolveProviderAdapter('perplexity')
    await assert.rejects(createSharedStreamWithTools({ adapter, providerId: 'perplexity', apiKey: 'local-capture-only', messages,
      options: { model: 'sonar-pro', streamTimeoutMs: 5000 } }), { code: 'provider_stream_interrupted' })
    await assert.rejects(createSharedInlineCompletion({ adapter, providerId: 'perplexity', apiKey: 'local-capture-only',
      options: { model: 'sonar-pro', messages } }), { code: 'provider_stream_interrupted' })
  } finally { globalThis.fetch = previousFetch }
})
