import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { APICallError } from 'ai'
import {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { classifyStreamFailure, PROVIDER_POLICY } from '../../src/main/api-clients/provider-policy.mjs'
import { createOpenAICompatibleProviderAdapter } from '../../src/main/api-clients/ai-provider-openai-compatible-core.mjs'
import { buildRunbookErrorReason, formatProviderErrorForUser, isProviderConnectionClosedError } from '../../src/main/chat/chat-error-hints.mjs'

test.afterEach(__resetSharedStreamTextForTests)

const adapter = {
  buildModel: () => ({ id: 'fixture' }),
  normalizeMessages: ({ messages }) => messages,
  prepareContinuationMessages: ({ messages }) => ({ messages }),
  prepareBackgroundTurn: ({ messages, modelId }) => ({ eligible: false, messages, modelId }),
}

// The socket closed before the provider answered: the SDK wraps undici's failure in an API call error.
function closedBeforeResponse() {
  const socket = Object.assign(new Error('other side closed'), { name: 'SocketError', code: 'UND_ERR_SOCKET' })
  return new APICallError({
    message: 'Cannot connect to API: fetch failed', url: 'https://example.invalid/v1/responses',
    requestBodyValues: {}, cause: new TypeError('fetch failed', { cause: socket }), isRetryable: true,
  })
}

function codeError(code, message = code) {
  return new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) })
}

// Fails every attempt with `makeError`; mock timers skip each reconnect wait as soon as it is announced.
async function runFailingStream(context, { providerId = 'openai', makeError, partialText = '' }) {
  // A real clock never reads 0, which the offline budget takes for "not started".
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  let attempts = 0
  const notices = []
  let ended = 0
  __setSharedStreamTextForTests(async ({ onError, onChunk }) => {
    attempts += 1
    if (partialText) onChunk({ chunk: { type: 'text-delta', id: 't', text: partialText } })
    const error = makeError()
    onError({ error })
    return { text: Promise.reject(error) }
  })
  const pending = createSharedStreamWithTools({
    adapter, providerId, apiKey: 'synthetic-test-key',
    messages: [{ role: 'user', content: 'Fixture request.' }],
    options: { model: 'fixture', onProviderWarning: (notice) => {
      if (notice.meta.ended) { ended += 1; return }
      notices.push(notice)
      setImmediate(() => context.mock.timers.tick(notice.meta.seconds * 1000 + 1))
    } },
  })
  const error = await pending.catch((caught) => caught)
  return { attempts, notices, error, ended }
}

test('a connection closed before the response reconnects ten times, then reports the failure', async (context) => {
  const { attempts, notices, error, ended } = await runFailingStream(context, { makeError: closedBeforeResponse })
  assert.equal(ended, 1, 'the reconnect notice ends once, after the last attempt')
  assert.equal(attempts, PROVIDER_POLICY.stream.retries + 1)
  assert.equal(notices.length, PROVIDER_POLICY.stream.retries)
  assert.deepEqual(notices.map((notice) => notice.meta.attempt), Array.from({ length: 10 }, (_, i) => i + 1))
  assert.ok(notices.every((notice) => notice.meta.attempts === 10))
  assert.deepEqual(notices.map((notice) => notice.meta.seconds), [5, 5, 5, 5, 5, 15, 15, 15, 15, 15])
  assert.ok(APICallError.isInstance(error))
})

test('a reconnect that gets through ends the retries', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let attempts = 0
  __setSharedStreamTextForTests(async ({ onError }) => {
    attempts += 1
    if (attempts < 3) {
      const error = closedBeforeResponse()
      onError({ error })
      return { text: Promise.reject(error) }
    }
    return { text: Promise.resolve('Done.'), finishReason: Promise.resolve('stop'), toolCalls: Promise.resolve([]),
      response: Promise.resolve({ messages: [] }), usage: Promise.resolve({}), providerMetadata: Promise.resolve({}),
      steps: Promise.resolve([]), reasoning: Promise.resolve([]) }
  })
  const result = await createSharedStreamWithTools({
    adapter, providerId: 'openai', apiKey: 'synthetic-test-key',
    messages: [{ role: 'user', content: 'Fixture request.' }],
    options: { model: 'fixture', onProviderWarning: (notice) => {
      if (notice.meta.ended) return
      setImmediate(() => context.mock.timers.tick(notice.meta.seconds * 1000 + 1))
    } },
  })
  assert.equal(attempts, 3)
  assert.equal(result.text, 'Done.')
})

test('with no network path the step keeps waiting for up to an hour', async (context) => {
  const { attempts, notices } = await runFailingStream(context, { makeError: () => codeError('ENOTFOUND') })
  assert.ok(attempts > PROVIDER_POLICY.stream.retries + 1, `attempts ${attempts}`)
  assert.ok(notices.every((notice) => notice.meta.offline === true && notice.meta.seconds <= 15))
  const waitedMs = notices.reduce((sum, notice) => sum + notice.meta.seconds * 1000, 0)
  assert.ok(waitedMs >= PROVIDER_POLICY.stream.offlineBudgetMs - PROVIDER_POLICY.stream.slowDelayMs, `waited ${waitedMs}`)
  assert.ok(waitedMs < PROVIDER_POLICY.stream.offlineBudgetMs + PROVIDER_POLICY.stream.slowDelayMs)
  assert.match(notices[0].text, /^No network\. Retrying in \d+ s$/)
})

test('a timeout reconnects at most three times', async (context) => {
  const { attempts } = await runFailingStream(context, { makeError: () => codeError('UND_ERR_HEADERS_TIMEOUT') })
  assert.equal(attempts, PROVIDER_POLICY.stream.timeoutReconnects + 1)
})

test('final failures, a stopped local server and ADDOM faults never reconnect', async (context) => {
  for (const [providerId, makeError] of [
    ['openai', () => Object.assign(new Error('Invalid API key'), { statusCode: 401 })],
    ['openai', () => Object.assign(new Error('Request too large'), { statusCode: 400 })],
    ['openai', () => codeError('CERT_HAS_EXPIRED')],
    ['openai', () => Object.assign(new Error('usage limit'), { code: 'chatgpt_plan_error', isRetryable: false })],
    ['ollama', () => codeError('ECONNREFUSED')],
    ['openai', () => new TypeError("Cannot read properties of undefined (reading 'map')")],
  ]) {
    __resetSharedStreamTextForTests()
    context.mock.timers.reset()
    const { attempts, notices } = await runFailingStream(context, { providerId, makeError })
    assert.equal(attempts, 1, `${providerId}: ${makeError().message}`)
    assert.equal(notices.length, 0)
  }
})

test('a step that already showed answer text does not reconnect after a connection drop', async (context) => {
  const { attempts } = await runFailingStream(context, { makeError: closedBeforeResponse, partialText: 'Partial answer' })
  assert.equal(attempts, 1)
})

test('the classifier names each kind of failure', () => {
  assert.equal(classifyStreamFailure(closedBeforeResponse()), 'retry')
  assert.equal(classifyStreamFailure(new TypeError('terminated')), 'retry')
  assert.equal(classifyStreamFailure(codeError('EAI_AGAIN')), 'offline')
  assert.equal(classifyStreamFailure(codeError('ETIMEDOUT')), 'timeout')
  assert.equal(classifyStreamFailure(Object.assign(new Error('Too many requests'), { statusCode: 429 })), 'retry')
  assert.equal(classifyStreamFailure(codeError('ECONNREFUSED'), { providerId: 'openai' }), 'retry')
  assert.equal(classifyStreamFailure(codeError('ECONNREFUSED'), { providerId: 'lmstudio' }), 'final')
  assert.equal(classifyStreamFailure(Object.assign(new Error('x'), { code: 'context_length_exceeded' })), 'final')
  assert.equal(classifyStreamFailure(new Error('Unexpected token in tool schema')), 'final')
})

// A real server and the real SDK: the first requests lose their socket, the last one answers.
async function scriptedServer(t, handlers) {
  let requests = 0
  const server = http.createServer((request, response) => {
    const handle = handlers[Math.min(requests, handlers.length - 1)]
    requests += 1
    request.resume()
    request.on('end', () => handle(request, response))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  const adapter = createOpenAICompatibleProviderAdapter({ providerId: 'deepseek',
    resolveBaseUrl: () => `http://127.0.0.1:${server.address().port}/v1`, resolveApiKey: () => 'fixture' })
  return { adapter, requests: () => requests }
}

const sseLine = (delta, finishReason = null) => `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1,
  model: 'fixture', choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`
const closeBeforeHeaders = (request) => request.socket.destroy()
const closeMidBody = (request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  response.write(sseLine({ role: 'assistant', content: '' }))
  setTimeout(() => response.destroy(), 20)
}
const answer = (request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  response.end(`${sseLine({ role: 'assistant', content: 'Done.' })}${sseLine({}, 'stop')}data: [DONE]\n\n`)
}

function streamAgainst(adapter, streamRetries) {
  const notices = []
  const pending = adapter.createStreamWithTools({ providerId: 'deepseek', apiKey: 'fixture',
    messages: [{ role: 'user', content: 'Reply.' }], tools: {},
    options: { model: 'fixture', streamRetries, onProviderWarning: (notice) => notices.push(notice) } })
  return { pending, notices }
}

test('a socket closed before the response headers is the reconnectable connection drop', { timeout: 10000 }, async (t) => {
  t.mock.method(console, 'info', () => {})
  const { adapter } = await scriptedServer(t, [closeBeforeHeaders])
  const error = await streamAgainst(adapter, 0).pending.catch((caught) => caught)
  assert.ok(APICallError.isInstance(error), error?.name)
  assert.equal(isProviderConnectionClosedError(error), true)
  assert.equal(classifyStreamFailure(error, { providerId: 'deepseek' }), 'retry')
})

test('real sockets closed before the headers and mid-body reconnect, and the step finishes', { timeout: 30000 }, async (t) => {
  t.mock.method(console, 'info', () => {})
  const { adapter, requests } = await scriptedServer(t, [closeBeforeHeaders, closeMidBody, answer])
  const { pending, notices } = streamAgainst(adapter, PROVIDER_POLICY.stream.retries)
  const result = await pending
  assert.equal(result.text, 'Done.')
  assert.equal(requests(), 3)
  assert.deepEqual(notices.map((notice) => notice.meta.attempt || (notice.meta.ended && 'ended')), [1, 'ended', 2, 'ended'])
})

test('a dropped connection explains itself without blaming the key or the user’s network', () => {
  const error = new Error('No output generated', { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) })
  const summary = formatProviderErrorForUser(error, 'openai', 'fixture')
  const reason = buildRunbookErrorReason({ err: error, providerId: 'openai', model: 'fixture', summarizedMessage: summary, detailMode: 'basic' })
  assert.match(summary, /closed before the reply finished\. Try again in a moment\.$/)
  assert.match(reason, /Why it failed: The connection to the provider closed before the reply finished\./)
  assert.doesNotMatch(reason, /key\/billing|Check your connection/)
})
