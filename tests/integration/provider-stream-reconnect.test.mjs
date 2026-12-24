import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __setSharedStreamTextForTests,
  __resetSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { TOOL_ARGUMENT_PROGRESS_CAP_CHARS } from '../../src/main/api-clients/provider-stream-trace.mjs'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

const adapter = {
  buildModel: () => ({ id: 'fixture', specificationVersion: 'v4', doStream: async () => ({ stream: new ReadableStream() }) }),
  buildProviderOptions: () => undefined,
  normalizeMessages: ({ messages }) => messages,
  prepareContinuationMessages: ({ messages }) => ({ messages }),
  prepareBackgroundTurn: () => ({ eligible: false }),
}
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve)) }

// A provider whose every request is one scripted stream; each call adds a stream the test drives.
async function startFixture(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 })
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms)
    return controller.signal
  })
  t.mock.method(console, 'info', () => {})
  const streams = []
  const notices = []
  const reasoning = []
  let outcome = null
  // Each scripted request has its response in at once (the model's `doStream` resolves), then streams or stalls.
  __setSharedStreamTextForTests(({ model, onChunk, abortSignal }) => {
    void model.doStream({})
    let complete
    const text = new Promise((resolve, reject) => {
      complete = value => resolve(value)
      const abort = () => reject(abortSignal.reason)
      if (abortSignal.aborted) abort()
      else abortSignal.addEventListener('abort', abort, { once: true })
    })
    streams.push({ emit: chunk => onChunk({ chunk }), complete })
    return { text, reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]), toolCalls: Promise.resolve([]),
      finishReason: Promise.resolve('stop'), usage: Promise.resolve(null), providerMetadata: Promise.resolve(null),
      response: Promise.resolve(null), warnings: Promise.resolve([]) }
  })
  const result = createSharedStreamWithTools({ adapter, providerId: 'openai', apiKey: '', messages: [{ role: 'user', content: 'Hello' }],
    options: { model: 'fixture', resolvedModelCapabilities: { supportsTools: false }, onProviderWarning: notice => notices.push(notice) },
    onReasoning: (delta, meta) => reasoning.push([delta, meta?.boundaryBefore === true]),
  }).then(value => { outcome = { value } }, error => { outcome = { error } })
  t.after(async () => { __resetSharedStreamTextForTests() })
  await flush()
  return {
    streams, notices, reasoning, result,
    advance: async ms => { t.mock.timers.tick(ms); await flush() },
    outcome: () => outcome,
  }
}

test('a step that stalls after showing reasoning reconnects and the next attempt finishes the step', async t => {
  const run = await startFixture(t)
  run.streams[0].emit({ type: 'reasoning-delta', id: 'rs:0', delta: '**Continuing file 8**' })
  // Hidden reasoning sends nothing for minutes; that alone is not a stall.
  await run.advance(5 * 60_000)
  assert.deepEqual([run.streams.length, run.notices.length], [1, 0], 'five silent minutes keep the attempt')
  await run.advance(15 * 60_000 + 1_000)
  assert.equal(run.outcome(), null, 'the stall is not the end of the step')
  assert.equal(run.notices.at(-1)?.meta?.noticeType, 'provider_retry')
  assert.deepEqual([run.notices.at(-1).meta.attempt, run.notices.at(-1).meta.attempts], [2, 11])
  await run.advance(10_000)
  assert.equal(run.streams.length, 2, 'a second attempt was sent')
  run.streams[1].emit({ type: 'reasoning-delta', id: 'rs:0', delta: '**Reading file 8 again**' })
  run.streams[1].complete('Done.')
  await run.advance(0)
  assert.equal(run.outcome()?.value?.text, 'Done.')
  // The stalled attempt's reasoning stays; the new attempt's reasoning starts a new part after it.
  assert.deepEqual(run.reasoning, [['**Continuing file 8**', false], ['**Reading file 8 again**', true]])
})

test('a step that stalls a second time fails instead of waiting the whole idle time again', async t => {
  const run = await startFixture(t)
  await run.advance(20 * 60_000 + 1_000)
  await run.advance(10_000)
  assert.equal(run.streams.length, 2, 'the first stall reconnected')
  await run.advance(20 * 60_000 + 1_000)
  await run.advance(10_000)
  assert.equal(run.streams.length, 2, 'no third attempt')
  assert.equal(run.outcome()?.error?.code, 'provider_stream_stale')
})

test('a step that already streamed answer text fails instead of repeating it', async t => {
  const run = await startFixture(t)
  run.streams[0].emit({ type: 'text-delta', id: 't', delta: 'The answer is' })
  await run.advance(20 * 60_000 + 1_000)
  assert.equal(run.outcome()?.error?.code, 'provider_stream_stale')
  assert.equal(run.streams.length, 1)
})

test('a function call argument past the cap keeps its attempt and the step completes', async t => {
  const run = await startFixture(t)
  const piece = 'x'.repeat(16_000)
  for (let sent = 0; sent <= TOOL_ARGUMENT_PROGRESS_CAP_CHARS + 3 * piece.length; sent += piece.length) {
    run.streams[0].emit({ type: 'tool-input-delta', id: 'call_1', delta: piece })
    await run.advance(30_000)
  }
  run.streams[0].complete('Written.')
  await run.advance(0)
  assert.equal(run.streams.length, 1, 'a large argument is not cut and sent again')
  assert.equal(run.outcome()?.value?.text, 'Written.')
})

test('a function call argument past the cap no longer renews the idle limit', async t => {
  const run = await startFixture(t)
  run.streams[0].emit({ type: 'tool-input-delta', id: 'call_1', delta: 'x'.repeat(TOOL_ARGUMENT_PROGRESS_CAP_CHARS + 1) })
  await run.advance(10 * 60_000)
  run.streams[0].emit({ type: 'tool-input-delta', id: 'call_1', delta: 'x' })
  await run.advance(10 * 60_000 + 1_000)
  assert.equal(run.notices.at(-1)?.meta?.noticeType, 'provider_retry', 'the idle limit ran from the last real progress')
})

test('a function call argument that runs on in whitespace ends the attempt and the step reconnects', async t => {
  const run = await startFixture(t)
  run.streams[0].emit({ type: 'tool-input-delta', id: 'call_1', delta: '{"handle":"spill_x","max_chars":12000' })
  // The whitespace keeps arriving: 11 characters every 2 s pass the 1,000-character run at chunk 91,
  // and the attempt ends at that chunk.
  for (let i = 0; i < 160 && run.streams.length === 1; i += 1) {
    run.streams[0].emit({ type: 'tool-input-delta', id: 'call_1', delta: '    \t     \n' })
    await run.advance(2_000)
    if (i === 85) assert.equal(run.streams.length, 1, 'whitespace under the run limit still counts')
  }
  assert.equal(run.streams.length, 2, 'the whitespace loop ended the attempt and the step reconnected')
  assert.match(console.info.mock.calls.at(-1).arguments[0], /attempt ended with provider_stream_runaway_arguments/)
})

test('a reconnected step returns only the sources its own attempt received', async t => {
  const run = await startFixture(t)
  run.streams[0].emit({ type: 'source', id: 'src_1', url: 'https://example.com/first' })
  await run.advance(20 * 60_000 + 1_000)
  await run.advance(10_000)
  assert.equal(run.streams.length, 2, 'the stalled attempt reconnected')
  run.streams[1].emit({ type: 'source', id: 'src_2', url: 'https://example.com/second' })
  run.streams[1].complete('Done.')
  await run.advance(0)
  assert.deepEqual(run.outcome()?.value?.sources.map(source => source.sourceId), ['src_2'])
})

test('strict OpenAI tool schemas carry no keywords strict mode does not support', async () => {
  const { normalizeOpenAIToolSchemas } = await import('../../src/main/api-clients/openai-tool-schema-normalization.mjs')
  const { toAISDKTools } = await import('../../src/main/tools/tool-definitions.mjs')
  const { WORKSPACE_TOOLS } = await import('../../src/main/tools/tool-definitions-workspace.mjs')
  const tools = normalizeOpenAIToolSchemas(toAISDKTools(WORKSPACE_TOOLS))
  const found = []
  const walk = (schema, at) => {
    if (Array.isArray(schema)) return schema.forEach((child, i) => walk(child, `${at}[${i}]`))
    if (!schema || typeof schema !== 'object') return
    for (const [key, value] of Object.entries(schema)) {
      if (key === 'properties') { for (const [name, child] of Object.entries(value)) walk(child, `${at}.${name}`); continue }
      if (['minLength', 'maxLength', 'default'].includes(key)) found.push(`${at}.${key}`)
      if (!['enum', 'required', 'const'].includes(key)) walk(value, at)
    }
  }
  for (const [name, tool] of Object.entries(tools)) if (tool.strict) walk(tool.inputSchema.jsonSchema, name)
  assert.deepEqual(found, [])
  assert.equal(tools.read_tool_result.strict, true)
  assert.equal(tools.read_source.strict, true)
})


// The real SDK and provider over a canned server: Ollama's OpenAI endpoint reports a tool call it
// cannot parse as an error event inside the open (200) stream, then [DONE].
const sse = (...events) => new Response(events.map(event => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join(''),
  { status: 200, headers: { 'content-type': 'text/event-stream' } })
const chunk = (delta, finishReason = null) => ({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'qwen',
  choices: [{ index: 0, delta, finish_reason: finishReason }] })
const parseFailure = { error: { message: 'XML syntax error on line 135: unexpected EOF', type: 'api_error', param: null, code: null } }
const failedTurn = (...before) => sse(...before, parseFailure, '[DONE]')
// Answer text that reaches the client in an earlier read than the error, as a live server sends it.
const textThenFailure = (text) => new Response(new ReadableStream({
  async start(controller) {
    const encode = event => new TextEncoder().encode(`data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`)
    controller.enqueue(encode(chunk({ role: 'assistant', content: text })))
    await new Promise(resolve => setTimeout(resolve, 50))
    controller.enqueue(encode(parseFailure))
    controller.enqueue(encode('[DONE]'))
    controller.close()
  },
}), { status: 200, headers: { 'content-type': 'text/event-stream' } })
const finishedTurn = () => sse(chunk({ role: 'assistant', content: 'Done.' }), chunk({}, 'stop'), '[DONE]')

async function runAgainstServer(t, responses) {
  t.mock.method(console, 'info', () => {})
  let requests = 0
  const fetch = async () => responses[Math.min(requests++, responses.length - 1)]()
  const model = createOpenAICompatible({ name: 'local', baseURL: 'http://localhost:11434/v1', fetch }).chatModel('qwen')
  const notices = []
  const chunks = []
  try {
    const value = await createSharedStreamWithTools({ adapter: { ...adapter, buildModel: () => model }, providerId: 'openai', apiKey: '',
      messages: [{ role: 'user', content: 'Hello' }], onChunk: value => chunks.push(value),
      options: { model: 'qwen', resolvedModelCapabilities: { supportsTools: false }, onProviderWarning: notice => notices.push(notice) } })
    return { value, requests, notices, chunks }
  } catch (error) {
    return { error, requests, notices, chunks }
  }
}

test('a provider error event inside an open stream reconnects once and the new attempt finishes the step', async t => {
  const run = await runAgainstServer(t, [() => failedTurn(chunk({ role: 'assistant', content: '' })), finishedTurn])
  assert.equal(run.requests, 2)
  assert.equal(run.notices.at(-1)?.meta?.noticeType, 'provider_retry')
  assert.equal(run.value?.text, 'Done.')
})

test('a second provider error event ends the step with the provider message', async t => {
  const run = await runAgainstServer(t, [() => failedTurn(), () => failedTurn(), finishedTurn])
  assert.equal(run.requests, 2, 'no third attempt')
  assert.equal(run.error?.message, parseFailure.error.message)
})

test('a provider error event the provider marks as final does not reconnect', async t => {
  for (const error of [
    { message: 'Invalid value for timeout', type: 'invalid_request_error', code: 'invalid_request' },
    { message: 'Invalid API key.', type: 'authentication_error', code: 'invalid_api_key' },
    { message: 'You exceeded your current quota.', type: 'insufficient_quota', code: 'insufficient_quota' },
    { message: 'This model maximum context length is 8192 tokens.', type: 'invalid_request_error', code: 'context_length_exceeded' },
    { message: 'Payment required.', type: 'error', code: 402 },
  ]) {
    const run = await runAgainstServer(t, [() => sse({ error }, '[DONE]'), finishedTurn])
    assert.equal(run.requests, 1, `${error.code} is not retried`)
    assert.equal(run.error?.message, error.message)
  }
})

test('a stream error with a transient code reconnects until the step finishes', async t => {
  const failed = () => sse({ error: { message: 'Internal server error', type: 'api_error', code: 'server_error' } }, '[DONE]')
  const run = await runAgainstServer(t, [failed, failed, finishedTurn])
  assert.equal(run.requests, 3)
  assert.equal(run.value?.text, 'Done.')
})

test('a provider error event after answer text reconnects once, keeps the shown text and starts a new paragraph', async t => {
  const run = await runAgainstServer(t, [() => textThenFailure('Here is the store.'), finishedTurn])
  assert.equal(run.requests, 2)
  assert.deepEqual(run.chunks, ['Here is the store.', { chunk: 'Done.', boundaryBefore: true }])
  assert.equal(run.value?.text, 'Done.', 'the step returns only what its own attempt received')
})

test('a second provider error event after answer text ends the step', async t => {
  const run = await runAgainstServer(t, [() => textThenFailure('Here is the store.'), () => textThenFailure('Here it is again.'), finishedTurn])
  assert.equal(run.requests, 2, 'one reconnect in all')
  assert.equal(run.error?.message, parseFailure.error.message)
  assert.equal(run.error?.partialAssistantText, 'Here it is again.')
})

test('OpenAI in-stream chunk errors classify final vs transient accurately and preserve boundaryBefore', async t => {
  const { toOpenAIStreamChunkError } = await import('../../src/main/api-clients/ai-provider-openai-runtime.mjs')
  const { createProviderTextChunkRouter } = await import('../../src/main/chat/chat-stream-text-routing.mjs')
  t.mock.method(console, 'info', () => {})

  // Final OpenAI in-stream error mentioning "timeout" must stop on Attempt 1 (no generic retry).
  let finalAttempts = 0
  __setSharedStreamTextForTests(({ onChunk, abortSignal }) => {
    finalAttempts += 1
    const text = new Promise((_resolve, reject) => {
      abortSignal.addEventListener('abort', () => reject(abortSignal.reason), { once: true })
    })
    setImmediate(() => onChunk({
      chunk: { type: 'raw', rawValue: { type: 'error', error: { type: 'invalid_request_error', code: 'invalid_request', message: 'Invalid value for timeout' } } },
    }))
    return { text, reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]), toolCalls: Promise.resolve([]),
      finishReason: Promise.resolve('error'), usage: Promise.resolve(null), providerMetadata: Promise.resolve(null),
      response: Promise.resolve(null), warnings: Promise.resolve([]) }
  })
  t.after(() => __resetSharedStreamTextForTests())
  const openAIAdapter = { ...adapter, includeRawChunks: true, toStreamChunkError: toOpenAIStreamChunkError }
  await assert.rejects(
    createSharedStreamWithTools({ adapter: openAIAdapter, providerId: 'openai', apiKey: '', messages: [{ role: 'user', content: 'Hi' }],
      options: { model: 'fixture', resolvedModelCapabilities: { supportsTools: false } } }),
    /Invalid value for timeout/,
  )
  assert.equal(finalAttempts, 1, 'final OpenAI in-stream error does not retry')

  // Retryable OpenAI in-stream error after partial text reconnects once, keeps phase-specific boundaryBefore.
  let retryAttempts = 0
  __setSharedStreamTextForTests(({ onChunk, abortSignal }) => {
    retryAttempts += 1
    const attempt = retryAttempts
    const text = new Promise((resolve, reject) => {
      abortSignal.addEventListener('abort', () => reject(abortSignal.reason), { once: true })
      setImmediate(() => {
        if (attempt === 1) {
          onChunk({ chunk: { type: 'text-delta', id: 'a1', delta: 'First part.' } })
          onChunk({ chunk: { type: 'raw', rawValue: { type: 'error', error: { type: 'server_error', code: 'server_error', message: 'Temporary server error' } } } })
        } else {
          onChunk({ chunk: { type: 'text-delta', id: 'c2', delta: 'Checking again.', phase: 'commentary' } })
          onChunk({ chunk: { type: 'text-delta', id: 'a2', delta: 'Second part.', phase: 'final_answer' } })
          resolve('Checking again.Second part.')
        }
      })
    })
    return { text, reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]), toolCalls: Promise.resolve([]),
      finishReason: Promise.resolve('stop'), usage: Promise.resolve(null), providerMetadata: Promise.resolve(null),
      response: Promise.resolve(null), warnings: Promise.resolve([]) }
  })
  const sent = []
  const router = createProviderTextChunkRouter({
    tools: {}, providerId: 'openai', threadId: 't', turnId: 'turn', round: 1,
    send: (_ch, payload) => sent.push(payload),
    executionChunks: { write: () => {} },
    reasoningPhases: { appendCommentary: (chunk) => ({ currentBuffer: chunk, segment: 0 }) },
  })
  const received = []
  const res = await createSharedStreamWithTools({
    adapter: openAIAdapter, providerId: 'openai', apiKey: '', messages: [{ role: 'user', content: 'Hi' }],
    onChunk: (payload) => { received.push(payload); router.handle(payload) },
    options: { model: 'fixture', resolvedModelCapabilities: { supportsTools: false }, onAttemptRetry: router.resetAttempt },
  })
  assert.equal(retryAttempts, 2)
  assert.deepEqual(received, [
    'First part.',
    { chunk: 'Checking again.', phase: 'commentary' },
    { chunk: 'Second part.', phase: 'final_answer', boundaryBefore: true },
  ])
  assert.equal(router.snapshot().answerBuffer, 'First part.\n\nSecond part.')
  assert.equal(router.snapshot().attemptAnswerBuffer, 'Second part.')
  const { answerTextWithoutStreamedCommentary } = await import('../../src/main/chat/chat-stream-text-routing.mjs')
  assert.equal(answerTextWithoutStreamedCommentary(res.text, router.snapshot()), 'Second part.')

  // Verify the real OpenAI adapter wrapper preserves boundaryBefore on reconnected chunks.
  const { default: realOpenAIAdapter, __setOpenAILegacyStreamFactoryForTests, __resetOpenAILegacyStreamFactoryForTests } = await import('../../src/main/api-clients/ai-provider-openai.mjs')
  const wrappedReceived = []
  __setOpenAILegacyStreamFactoryForTests(async ({ onChunk }) => {
    onChunk({ chunk: 'After reconnect.', phase: 'final_answer', boundaryBefore: true })
    onChunk({ chunk: 'Plain reconnect.', boundaryBefore: true })
    return { text: 'After reconnect.', reasoningText: '', toolCalls: [], finishReason: 'stop' }
  })
  t.after(() => __resetOpenAILegacyStreamFactoryForTests())
  await realOpenAIAdapter.createStreamWithTools({
    apiKey: 'sk-test',
    messages: [{ role: 'user', content: 'Hi' }],
    options: { model: 'gpt-6-luna', providerRuntimeSettings: { transportMode: 'responses_stream' } },
    onChunk: (payload) => wrappedReceived.push(payload),
  })
  assert.deepEqual(wrappedReceived, [
    { chunk: 'After reconnect.', phase: 'final_answer', boundaryBefore: true },
    { chunk: 'Plain reconnect.', phase: 'commentary', boundaryBefore: true },
  ])
  const unphasedReceived = []
  await realOpenAIAdapter.createStreamWithTools({
    apiKey: 'sk-test',
    messages: [{ role: 'user', content: 'Hi' }],
    options: { model: 'gpt-4o-mini', providerRuntimeSettings: { transportMode: 'responses_stream' } },
    onChunk: (payload) => unphasedReceived.push(payload),
  })
  assert.deepEqual(unphasedReceived, [
    { chunk: 'After reconnect.', boundaryBefore: true },
    { chunk: 'Plain reconnect.', boundaryBefore: true },
  ])
})

test('Ollama text-tool guard resets buffered broken prefix on reconnect so Attempt 2 streams and settles cleanly', async t => {
  const { createProviderTextChunkRouter } = await import('../../src/main/chat/chat-stream-text-routing.mjs')
  const sent = []
  const router = createProviderTextChunkRouter({
    tools: { read_file: {} }, providerId: 'ollama', threadId: 't', turnId: 'turn', round: 1,
    send: (_ch, payload) => sent.push(payload),
    executionChunks: { write: () => {} },
    reasoningPhases: { appendCommentary: (chunk) => ({ currentBuffer: chunk, segment: 0 }) },
  })
  let requests = 0
  const responses = [
    () => textThenFailure('read_file({"path": "broken'),
    () => sse(chunk({ role: 'assistant', content: 'Clean final answer.' }), chunk({}, 'stop'), '[DONE]'),
  ]
  t.mock.method(console, 'info', () => {})
  const model = createOpenAICompatible({
    name: 'local', baseURL: 'http://localhost:11434/v1',
    fetch: async () => responses[Math.min(requests++, responses.length - 1)](),
  }).chatModel('qwen')
  const value = await createSharedStreamWithTools({
    adapter: { ...adapter, buildModel: () => model }, providerId: 'ollama', apiKey: '',
    messages: [{ role: 'user', content: 'Hello' }],
    onChunk: router.handle,
    options: { model: 'qwen', resolvedModelCapabilities: { supportsTools: false }, onAttemptRetry: router.resetAttempt },
  })
  assert.equal(requests, 2)
  assert.equal(sent.some((entry) => entry.chunk === 'Clean final answer.'), true, 'Attempt 2 streamed live without being held')
  const settled = router.settle(value, 'Hello')
  assert.equal(settled.text, 'Clean final answer.')
  assert.equal(settled.textualToolCallName, undefined)
})
