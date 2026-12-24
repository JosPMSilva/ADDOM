import test from 'node:test'
import assert from 'node:assert/strict'
import { createSharedStreamWithTools } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import { supportsNativeFileMediaTypeForProvider } from '../../src/common/attachments/attachment-support-policy.mjs'
import perplexity, {
  PERPLEXITY_AGENT_PRESET_BY_MODEL_ID,
  keepPerplexityAgentContent,
  resolvePerplexityAgentModelId,
} from '../../src/main/api-clients/ai-provider-perplexity.mjs'

const PDF_PART = { type: 'file', mediaType: 'application/pdf', data: 'JVBERi0xLjQK', filename: 'brief.pdf' }

function sse(events) {
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    status: 200, headers: { 'content-type': 'text/event-stream' } })
}

// A completed Agent API stream with one cited answer and search results.
function completedStream() {
  const response = {
    id: 'resp_1', created_at: 1790000000, model: 'perplexity/sonar', object: 'response', status: 'completed',
    output: [
      { type: 'search_results', results: [{ id: 1, title: 'Source one', url: 'https://example.com/one', snippet: 'One' }] },
      { type: 'message', id: 'msg_1', content: [{ type: 'output_text', text: 'Answer.',
        annotations: [{ type: 'url_citation', url: 'https://example.com/two', title: 'Source two' }] }] },
    ],
    usage: { input_tokens: 55, output_tokens: 24, total_tokens: 79,
      input_tokens_details: { cached_tokens: 10 }, output_tokens_details: { reasoning_tokens: 5 },
      tool_calls_details: { web_search: { invocation: 2 } } },
  }
  return sse([
    { type: 'response.created', sequence_number: 0, response: { ...response, status: 'in_progress', output: [], usage: null } },
    { type: 'response.output_text.delta', sequence_number: 1, item_id: 'msg_1', output_index: 1, content_index: 0, delta: 'Answer.' },
    { type: 'response.completed', sequence_number: 2, response },
  ])
}

// Sends one turn through the real SDK with a stubbed fetch. The stub answers
// 400 unless a reply is given, so only the request matters.
async function send(model, { messages = [{ role: 'user', content: 'Hello' }], reply = null } = {}) {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(init.body) })
    return reply ? reply() : new Response(JSON.stringify({ error: { message: 'synthetic stop', code: 400 } }), {
      status: 400, headers: { 'content-type': 'application/json' } })
  }
  let result = null
  try {
    result = await createSharedStreamWithTools({ adapter: perplexity, providerId: 'perplexity', apiKey: 'synthetic',
      messages, options: { model, providerRuntimeSettings: {}, requestContext: {} } }).catch(() => null)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(requests.length > 0, `perplexity/${model} sent no request`)
  return { request: requests[0], result }
}

test('each saved Sonar id goes to the Agent API with its preset', async () => {
  assert.deepEqual(PERPLEXITY_AGENT_PRESET_BY_MODEL_ID, {
    sonar: 'fast', 'sonar-pro': 'low', 'sonar-reasoning-pro': 'medium', 'sonar-deep-research': 'high' })
  for (const [model, preset] of Object.entries(PERPLEXITY_AGENT_PRESET_BY_MODEL_ID)) {
    const { request } = await send(model)
    assert.equal(new URL(request.url).pathname, '/v1/agent')
    assert.equal(request.body.preset, preset)
    assert.equal('model' in request.body, false)
    assert.equal(request.body.stream, true)
    assert.deepEqual(request.body.input, [{ type: 'message', role: 'user', content: 'Hello' }])
  }
})

test('presets and direct Agent API model ids pass through unchanged', async () => {
  assert.equal(resolvePerplexityAgentModelId('xhigh'), 'xhigh')
  assert.equal(resolvePerplexityAgentModelId('perplexity/sonar'), 'perplexity/sonar')
  const direct = await send('perplexity/sonar')
  assert.equal(direct.request.body.model, 'perplexity/sonar')
  assert.equal('preset' in direct.request.body, false)
})

test('a PDF is never sent to Perplexity', async () => {
  assert.equal(supportsNativeFileMediaTypeForProvider({ providerId: 'perplexity',
    modelAttachmentSupport: { supportsPdf: true }, mediaType: 'application/pdf', fileName: 'brief.pdf' }), false)
  assert.equal(resolveProviderModelAdapter('perplexity', 'sonar-pro').attachment.supportsPdf, false)
  for (const model of ['sonar-pro', 'some-unlisted-model']) {
    const { request } = await send(model, { messages: [{ role: 'user', content: [{ type: 'text', text: 'Summarize' }, PDF_PART] }] })
    const wire = JSON.stringify(request.body)
    assert.equal(wire.includes('JVBERi0xLjQK'), false)
    assert.equal(wire.includes('input_file'), false)
    assert.match(request.body.input[0].content, /brief\.pdf/)
  }
})

test('the adapter boundary turns parts the Agent API refuses into text notes', () => {
  const image = { type: 'file', mediaType: 'image/png', data: 'iVBORw0KGgo=' }
  const [user, assistant, tool] = keepPerplexityAgentContent([
    { role: 'user', content: [{ type: 'text', text: 'Look' }, image, PDF_PART] },
    { role: 'assistant', content: [{ type: 'text', text: 'Done' }, { type: 'file', mediaType: 'image/png', data: 'x' }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file',
      output: { type: 'content', value: [{ type: 'text', text: 'ok' }, { type: 'media', mediaType: 'image/png', data: 'x' }] } }] },
  ])
  assert.deepEqual(user.content.slice(0, 2), [{ type: 'text', text: 'Look' }, image])
  assert.equal(user.content[2].type, 'text')
  assert.match(user.content[2].text, /brief\.pdf/)
  assert.deepEqual(assistant.content.map((part) => part.type), ['text', 'text'])
  assert.deepEqual(tool.content[0].output.value.map((part) => part.type), ['text', 'text'])
  const untouched = [{ role: 'user', content: 'Hello' }]
  assert.equal(keepPerplexityAgentContent(untouched)[0], untouched[0])
})

test('Agent API usage, text and sources reach ADDOM', async () => {
  const { result } = await send('sonar', { reply: completedStream })
  assert.ok(result, 'the stream did not complete')
  assert.equal(result.text, 'Answer.')
  assert.equal(result.stopReason, 'stop')
  assert.equal(result.usage.inputTokens, 55)
  assert.equal(result.usage.outputTokens, 24)
  assert.equal(result.usage.reasoningTokens, 5)
  assert.equal(result.usage.totalTokens, 79)
  assert.equal(result.usage.cachedInputTokens, 10)
  assert.deepEqual(result.sources.map((source) => source.url).sort(), ['https://example.com/one', 'https://example.com/two'])
})
