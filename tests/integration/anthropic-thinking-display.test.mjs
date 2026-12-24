// Claude 5 models and Haiku 5.5 default thinking display to "omitted", so blocks come back empty and
// no thinking streams (platform.claude.com/docs/en/build-with-claude/thinking, read 2026-12-01).
// ADDOM asks for "summarized" and shows the summary it streams.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import '../../src/main/api-clients/ai-provider.mjs'

const MODEL = 'claude-haiku-5-5'
const sse = events => events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
const STREAM = sse([
  { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [],
    stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'The folder is empty, so the plan starts from scratch.' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Done.' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } },
  { type: 'message_stop' },
])

test('Haiku 5.5 requests summarized thinking and shows the summary it streams', async () => {
  const originalFetch = globalThis.fetch
  const bodies = []
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return new Response(STREAM, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }
  const reasoning = []
  let result
  try {
    result = await createSharedStreamWithTools({ adapter: resolveProviderAdapter('anthropic'), providerId: 'anthropic', apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'Plan the bootstrap.' }],
      options: { model: MODEL, providerRuntimeSettings: { reasoningEffort: 'medium' } },
      onReasoning: chunk => reasoning.push(typeof chunk === 'string' ? chunk : chunk?.chunk || '') })
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.deepEqual(bodies[0].thinking, { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } })
  assert.match(reasoning.join(''), /folder is empty/)
  assert.match(String(result.providerReasoningParts?.[0]?.text || ''), /folder is empty/, 'the summary is kept with its signature for replay')
  assert.equal(result.text, 'Done.')
})
