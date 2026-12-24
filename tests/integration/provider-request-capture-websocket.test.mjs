import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { jsonSchema, tool } from 'ai'
import { captureProviderRequest } from '../../src/main/api-clients/provider-request-capture.mjs'
import { createStreamWithTools, buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { openaiCountRequest } from '../../src/main/api-clients/provider-token-count.mjs'
import { __setOpenAIResponsesWebSocketFactoryForTests, __resetOpenAIResponsesWebSocketFactoryForTests, __toWebSocketUrlForTests }
  from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-runtime.mjs'
import { FakeSocket } from './openai-websocket-runtime-test-helpers.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-ws-capture-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const originalFetch = globalThis.fetch, originalBaseUrl = process.env.ADDOM_OPENAI_BASE_URL
const model = 'gpt-6-luna', apiKey = 'synthetic-key'
const tools = { read_image: tool({ description: 'Read an image.', inputSchema: jsonSchema({ type: 'object',
  properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false }) }) }
const settings = { transportMode: 'responses_websocket_experimental', websocketFallbackToStream: false, websocketWarmupEnabled: false }
const messages = [{ role: 'system', content: 'Fixed host instructions.' },
  { role: 'assistant', content: 'COMMITTED_CHECKPOINT_SUMMARY', addomContext: { kind: 'checkpoint_summary', checkpointId: 'synthetic-cp' } },
  { role: 'user', content: 'CURRENT_INPUT_ONCE' }]
let requests
test.beforeEach(() => {
  requests = []
  process.env.ADDOM_OPENAI_BASE_URL = 'https://capture.invalid/tenant/v1/'
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    // A final 400: the stream stops here instead of retrying a dropped connection.
    return new Response(JSON.stringify({ error: { message: 'blocked in test' } }), { status: 400, headers: { 'content-type': 'application/json' } })
  }
})
test.afterEach(() => {
  __resetOpenAIResponsesWebSocketFactoryForTests()
  globalThis.fetch = originalFetch
  if (originalBaseUrl === undefined) delete process.env.ADDOM_OPENAI_BASE_URL
  else process.env.ADDOM_OPENAI_BASE_URL = originalBaseUrl
})
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

async function finalBody(history, runtime = settings) {
  const socket = new FakeSocket()
  let connection
  __setOpenAIResponsesWebSocketFactoryForTests(args => { connection = args; return socket })
  const pending = createStreamWithTools('openai', apiKey, history,
    { model, tools, providerRuntimeSettings: runtime }, () => {}, () => {})
  socket.emit('open')
  socket.emit('message', { data: JSON.stringify({ type: 'response.completed', response: {
    id: 'resp_offline_capture', model, status: 'completed', output_text: 'Done.', output: [] } }) })
  await pending
  assert.equal(socket.sent.length, 1)
  const { type, ...body } = JSON.parse(socket.sent[0])
  assert.equal(type, 'response.create')
  return { body, connection }
}

for (const transportMode of ['responses_websocket_experimental', 'responses_auto']) {
  test(`${transportMode}: count capture matches the final WebSocket input, tools, instructions and media`, async () => {
    const call = { id: 'current-image', name: 'read_image', input: { path: 'synthetic.png' } }
    const history = [...messages, buildAssistantToolUseMessage('Inspecting.', [call]),
      buildToolResultMessage(call.id, call.name, 'CURRENT_TOOL_MEDIA', false,
        { toolResultMedia: { type: 'image', data: 'aW1hZ2U=', mediaType: 'image/png' } })]
    const runtime = { ...settings, transportMode }
    const captured = await captureProviderRequest({ providerId: 'openai', apiKey, model, messages: history, tools, providerRuntimeSettings: runtime })
    const final = await finalBody(history, runtime)
    assert.ok(captured)
    assert.deepEqual(captured.body.input, final.body.input, 'counted input must be the actual response.create input, including current tool media')
    assert.deepEqual(captured.body.tools, final.body.tools)
    assert.equal(captured.body.instructions, final.body.instructions)
    assert.deepEqual(captured.body, final.body)
    assert.equal(captured.url, `${final.connection.baseUrl}/responses`)
    assert.equal(captured.headers.authorization, `Bearer ${apiKey}`)
    assert.ok(JSON.stringify(captured.body.input).includes('aW1hZ2U='))
    assert.equal(openaiCountRequest(captured).body.input, captured.body.input)
    assert.equal(requests.length, 0)
  })
}

test('a manually selected ineligible WebSocket turn cannot be captured through an HTTP fallback', async () => {
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey, model, messages, tools,
    providerRuntimeSettings: { ...settings, enableBackgroundMode: true } })
  assert.equal(captured, null, 'the real adapter rejects this manual WebSocket request')
  assert.equal(requests.length, 0)
})

test('auto mode with background mode uses the real HTTP body', async () => {
  const runtime = { ...settings, transportMode: 'responses_auto', websocketFallbackToStream: true, enableBackgroundMode: true }
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey, model, messages, tools,
    providerRuntimeSettings: runtime })
  assert.ok(captured)
  assert.equal(requests.length, 0)
  await createStreamWithTools('openai', apiKey, messages, { model, tools, providerRuntimeSettings: runtime },
    () => {}, () => {}).catch(() => null)
  assert.ok(requests.length > 0, 'the actual fallback reaches only the rejecting HTTP recorder')
  assert.deepEqual(captured.body, requests[0].body)
})

test('auto mode with fallback disabled returns unavailable when its WebSocket request is ineligible', async () => {
  // A content shape the WebSocket serializer does not support makes the auto-selected WebSocket request ineligible.
  const unsupported = [...messages, { role: 'user', content: [{ type: 'unsupported-fixture-part', text: 'x' }] }]
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey, model, messages: unsupported, tools,
    providerRuntimeSettings: { ...settings, transportMode: 'responses_auto' } })
  assert.equal(captured, null)
  assert.equal(requests.length, 0)
})

test('WebSocket warmup is unavailable to an exact counter because generation uses a provider-held chain', async () => {
  const runtime = { ...settings, websocketWarmupEnabled: true }
  for (const providerRuntimeSettings of [runtime, { openai: runtime }]) {
    const captured = await captureProviderRequest({ providerId: 'openai', apiKey, model,
      messages: [messages[0], messages[2]], providerRuntimeSettings })
    assert.equal(captured, null, 'direct and namespaced settings describe the same actual warmup route')
  }
  assert.equal(requests.length, 0)
})

test('a configured Responses endpoint keeps the same path and query as the WebSocket transport', async () => {
  process.env.ADDOM_OPENAI_BASE_URL = 'https://capture.invalid/tenant/v1/responses?route=synthetic'
  const captured = await captureProviderRequest({ providerId: 'openai', apiKey, model, messages, tools, providerRuntimeSettings: settings })
  const actualUrl = new URL(__toWebSocketUrlForTests(process.env.ADDOM_OPENAI_BASE_URL))
  actualUrl.protocol = 'https:'
  assert.equal(captured.url, actualUrl.toString())
  assert.equal(requests.length, 0)
})
