// Routes without phased commentary (Anthropic here) stream a progress line as plain text before a
// tool call. The line must not show as the reply until the whole response, the tool input included,
// has streamed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools, resolveProviderAdapter } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { createProviderTextChunkRouter } from '../../src/main/chat/chat-stream-text-routing.mjs'
import '../../src/main/api-clients/ai-provider.mjs'
import { tool, jsonSchema } from 'ai'

const MODEL = 'claude-haiku-5-5'
const sse = events => events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
const STREAM = sse([
  { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [],
    stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: "I'll read the file." } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: {} } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"path":' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"a.txt"}' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 20 } },
  { type: 'message_stop' },
])

test('the adapter reports a local tool call when it starts, before its input has streamed', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(STREAM, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  const order = []
  let result
  try {
    result = await createSharedStreamWithTools({ adapter: resolveProviderAdapter('anthropic'), providerId: 'anthropic', apiKey: 'synthetic',
      messages: [{ role: 'user', content: 'Read a.txt.' }],
      onChunk: chunk => order.push(`text:${typeof chunk === 'string' ? chunk : chunk?.chunk || ''}`),
      options: { model: MODEL, tools: { read_file: tool({ description: 'Read a file', inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } } }) }) },
        onToolInputStart: () => order.push('tool-start') } })
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.deepEqual(order, ["text:I'll read the file.", 'tool-start'])
  assert.equal(result.toolCalls?.length, 1)
})

function router() {
  const sent = []
  const commentary = []
  const textChunks = createProviderTextChunkRouter({
    tools: { read_file: {} }, providerId: 'anthropic', threadId: 'thread', turnId: 'turn', round: 1,
    send: (channel, payload) => sent.push({ channel, ...payload }),
    executionChunks: { write: (kind, payload) => commentary.push(payload.content) },
    reasoningPhases: { appendCommentary: chunk => ({ currentBuffer: chunk, segment: 0 }) },
  })
  return { textChunks, sent, commentary }
}

test('a tool start persists pre-tool text as commentary without wiping or re-sending chunks, and the round end does not repeat it', () => {
  const { textChunks, sent, commentary } = router()
  textChunks.handle({ chunk: "I'll read the file." })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].chunk, "I'll read the file.", 'it streams once directly into the unified turn stream')
  textChunks.toolInputStarted()
  assert.equal(sent.length, 1, 'no replaceText wipe or duplicate chunk is sent to the renderer')
  assert.equal(textChunks.snapshot().answerBuffer, '', 'internal answer buffer resets once persisted as commentary')
  assert.deepEqual(commentary, ["I'll read the file."])
  const settled = textChunks.settle({ text: "I'll read the file.", toolCalls: [{ id: 'toolu_1' }] })
  assert.deepEqual(commentary, ["I'll read the file."], 'persisted once')
  assert.equal(textChunks.snapshot().unphasedTextClassified, true)
  assert.equal(settled.text, "I'll read the file.")
})

test('without a tool start the round end still classifies the text, and a plain answer stays the answer', () => {
  const late = router()
  late.textChunks.handle({ chunk: 'Checking.' })
  late.textChunks.settle({ text: 'Checking.', toolCalls: [{ id: 'toolu_1' }] })
  assert.deepEqual(late.commentary, ['Checking.'])

  const plain = router()
  plain.textChunks.handle({ chunk: 'The file says A.' })
  plain.textChunks.settle({ text: 'The file says A.', toolCalls: [] })
  assert.deepEqual(plain.commentary, [])
  assert.equal(plain.textChunks.snapshot().answerBuffer, 'The file says A.')
})

test('text from a reconnected attempt starts a new paragraph after the text the failed attempt showed', () => {
  const { textChunks, sent } = router()
  textChunks.handle({ chunk: 'Now add inputRef to the store:' })
  textChunks.handle({ chunk: 'Adding inputRef now.', boundaryBefore: true })
  assert.equal(sent.at(-1).chunk, '\n\nAdding inputRef now.')
  textChunks.settle({ text: 'Adding inputRef now.', toolCalls: [{ id: 'call_1' }] })
  assert.equal(textChunks.snapshot().commentaryBuffer, 'Now add inputRef to the store:\n\nAdding inputRef now.')
})
