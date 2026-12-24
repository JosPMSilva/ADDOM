import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __setSharedStreamTextForTests,
  __resetSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { resolveAgentStreamIdleTimeoutMs } from '../../src/main/moa/agent-runtime-provider-runtime.mjs'

const adapter = {
  // `doStream` resolving stands for the provider's HTTP response arriving.
  buildModel: () => ({ id: 'fixture', specificationVersion: 'v4', doStream: async () => ({ stream: new ReadableStream() }) }),
  buildProviderOptions: () => undefined,
  normalizeMessages: ({ messages }) => messages,
  prepareContinuationMessages: ({ messages }) => ({ messages }),
  prepareBackgroundTurn: () => ({ eligible: false }),
}
const flush = () => new Promise(resolve => setImmediate(resolve))

async function startFixture(t, providerId = 'ollama', options = {}, adapterOverrides = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  // AbortSignal.timeout uses a native timer outside node:test's clock.
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms).unref?.()
    return controller.signal
  })
  const caller = new AbortController()
  let stream = null
  let calls = 0
  let outcome = null
  __setSharedStreamTextForTests(({ model, onChunk, abortSignal }) => {
    calls += 1
    let complete
    let fail
    const text = new Promise((resolve, reject) => {
      complete = () => resolve('Done.')
      fail = reject
      const abort = () => reject(abortSignal.reason)
      if (abortSignal.aborted) abort()
      else abortSignal.addEventListener('abort', abort, { once: true })
    })
    // The SDK calls the model's `doStream`; it resolves once the provider's HTTP response is in.
    const startResponse = async () => { await model.doStream({}) }
    stream = { emit: chunk => onChunk({ chunk }), startResponse, complete, fail }
    return { text, reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]), toolCalls: Promise.resolve([]),
      finishReason: Promise.resolve('stop'), usage: Promise.resolve(null), providerMetadata: Promise.resolve(null),
      response: Promise.resolve(null), warnings: Promise.resolve([]) }
  })
  const result = createSharedStreamWithTools({ adapter: { ...adapter, ...adapterOverrides }, providerId, apiKey: '', messages: [{ role: 'user', content: 'Hello' }],
    options: { model: 'fixture', resolvedModelCapabilities: { supportsTools: false }, streamRetries: 0, ...options, abortSignal: caller.signal },
  }).then(value => { outcome = { value }; return outcome }, error => { outcome = { error }; return outcome })
  t.after(async () => {
    caller.abort(new DOMException('Fixture cleanup', 'AbortError'))
    await result
    __resetSharedStreamTextForTests()
  })
  for (let round = 0; !stream && !outcome && round < 100; round += 1) await flush()
  assert.ok(stream, 'the scripted provider request started')
  return {
    advance: async ms => { t.mock.timers.tick(ms); await flush() },
    emit: chunk => stream.emit(chunk),
    startResponse: async () => { await stream.startResponse(); await flush() },
    fail: error => stream.fail(error),
    complete: async () => { stream.complete(); return result },
    outcome: () => outcome,
    calls: () => calls,
    abort: () => caller.abort(new DOMException('Stopped by user', 'AbortError')),
  }
}

for (const providerId of ['ollama', 'lmstudio']) {
  test(`${providerId} can load and prefill beyond the old 60-second first-chunk guard`, async t => {
    const request = await startFixture(t, providerId)
    await request.advance(90_000)
    assert.equal(request.outcome(), null)
    request.emit({ type: 'text-delta', delta: 'Done.' })
    assert.equal((await request.complete()).value.text, 'Done.')
    assert.equal(request.calls(), 1)
  })
}

test('a silent local request waits the same 20 minutes before its first chunk', async t => {
  const request = await startFixture(t)
  await request.advance(1_199_000)
  assert.equal(request.outcome(), null)
  await request.advance(1_251)
  assert.equal(request.outcome()?.error?.code, 'provider_stream_stale')
  assert.equal(request.outcome()?.error?.timeoutMs, 1_200_000)
})

test('a longer explicit idle allowance is not shortened by the local startup default', async t => {
  const request = await startFixture(t, 'ollama', { streamIdleTimeoutMs: 420_000 })
  await request.advance(310_000)
  assert.equal(request.outcome(), null)
  await request.advance(110_251)
  assert.equal(request.outcome()?.error?.timeoutMs, 420_000)
})

for (const providerId of ['ollama', 'lmstudio']) {
  test(`${providerId} allows 20 minutes of silence after reasoning starts`, async t => {
    const request = await startFixture(t, providerId)
    await request.advance(90_000)
    request.emit({ type: 'reasoning-delta', delta: 'Inspecting files' })
    await request.advance(120_000)
    assert.equal(request.outcome(), null)
    await request.advance(1_079_000)
    assert.equal(request.outcome(), null)
    await request.advance(1_251)
    assert.equal(request.outcome()?.error?.timeoutMs, 1_200_000)
  })
}

test('a shorter explicit local idle interval overrides the 20-minute default', async t => {
  const request = await startFixture(t, 'ollama', { streamIdleTimeoutMs: 60_000 })
  request.emit({ type: 'text-delta', delta: 'Starting' })
  await request.advance(60_251)
  assert.equal(request.outcome()?.error?.timeoutMs, 60_000)
})

test('remote reasoning progress waits 20 minutes between chunks', async t => {
  const request = await startFixture(t, 'openai')
  request.emit({ type: 'reasoning-delta', delta: 'Inspecting files' })
  await request.advance(1_199_000)
  assert.equal(request.outcome(), null)
  await request.advance(1_251)
  assert.equal(request.outcome()?.error?.timeoutMs, 1_200_000)
})

test('the overall deadline still interrupts the longer local idle allowance', async t => {
  const request = await startFixture(t, 'ollama', { streamTimeoutMs: 120_000 })
  request.emit({ type: 'text-delta', delta: 'Starting' })
  await request.advance(120_000)
  assert.equal(request.outcome()?.error?.name, 'TimeoutError')
  assert.notEqual(request.outcome()?.error?.streamStale, true)
  assert.equal(request.calls(), 1)
})

test('delegated local request options retain their 180-second idle interval after first reasoning', async t => {
  const idle = resolveAgentStreamIdleTimeoutMs('ollama', { policy: { localAgentStreamIdleTimeoutMs: 180_000 } })
  const request = await startFixture(t, 'ollama', { streamIdleTimeoutMs: idle })
  await request.advance(190_000)
  assert.equal(request.outcome(), null)
  request.emit({ type: 'reasoning-delta', delta: 'Inspecting files' })
  await request.advance(180_251)
  assert.equal(request.outcome()?.error?.timeoutMs, 180_000)
})

test('a local response that arrives before the model loads keeps the startup window', async t => {
  const idle = resolveAgentStreamIdleTimeoutMs('lmstudio', { policy: { localAgentStreamIdleTimeoutMs: 180_000 } })
  const request = await startFixture(t, 'lmstudio', { streamIdleTimeoutMs: idle })
  await request.startResponse()
  await request.advance(190_000)
  assert.equal(request.outcome(), null)
  request.emit({ type: 'text-delta', delta: 'Done.' })
  assert.equal((await request.complete()).value.text, 'Done.')
})

test('a remote request with no response after two minutes ends as a reconnectable timeout', async t => {
  const request = await startFixture(t, 'openai')
  await request.advance(119_000)
  assert.equal(request.outcome(), null)
  await request.advance(1_251)
  assert.equal(request.outcome()?.error?.code, 'provider_response_timeout')
  assert.equal(request.outcome()?.error?.streamStale, true)
  assert.equal(request.outcome()?.error?.timeoutMs, 120_000)
})

test('once a remote response starts, silent thinking waits the 20-minute idle time', async t => {
  const request = await startFixture(t, 'anthropic')
  await request.advance(1_000)
  await request.startResponse()
  await request.advance(1_199_000)
  assert.equal(request.outcome(), null)
  await request.advance(1_251)
  assert.equal(request.outcome()?.error?.code, 'provider_stream_stale')
  assert.equal(request.outcome()?.error?.timeoutMs, 1_200_000)
})

test('a remote request with no response reconnects', async t => {
  const request = await startFixture(t, 'openai', { streamRetries: 1 })
  await request.advance(120_251)
  for (let round = 0; request.calls() < 2 && round < 20; round += 1) await request.advance(1_000)
  assert.equal(request.calls(), 2)
})

test('recognized provider keep-alives switch local startup to the idle phase', async t => {
  const request = await startFixture(t, 'ollama', {}, {
    includeRawChunks: true,
    createRawStreamMetaCollector: () => ({ isProgressChunk: raw => raw?.fixturePing === true }),
  })
  await request.advance(90_000)
  request.emit({ type: 'raw', rawValue: { fixturePing: true } })
  await request.advance(1_200_251)
  assert.equal(request.outcome()?.error?.timeoutMs, 1_200_000)
})

test('provider tool progress switches local startup to the idle phase', async t => {
  const request = await startFixture(t)
  await request.advance(90_000)
  request.emit({ type: 'tool-input-start', id: 'fixture-tool', toolName: 'web_search', providerExecuted: true })
  await request.advance(1_200_251)
  assert.equal(request.outcome()?.error?.timeoutMs, 1_200_000)
})

test('a non-retryable transport failure is returned immediately during local startup', async t => {
  const request = await startFixture(t)
  request.fail(Object.assign(new Error('Connection refused'), { statusCode: 401 }))
  await request.advance(0)
  assert.equal(request.outcome()?.error?.statusCode, 401)
  assert.equal(request.calls(), 1)
})

test('explicitly disabling the idle guard also disables the local startup guard', async t => {
  const request = await startFixture(t, 'ollama', { streamIdleTimeoutMs: 0 })
  await request.advance(600_000)
  assert.equal(request.outcome(), null)
  assert.equal((await request.complete()).value.text, 'Done.')
})

test('caller cancellation interrupts a local cold start immediately', async t => {
  const request = await startFixture(t)
  request.abort()
  await request.advance(0)
  assert.equal(request.outcome()?.error?.name, 'AbortError')
  assert.equal(request.calls(), 1)
})

test('an explicit shorter request deadline wins during local startup without a retry', async t => {
  const request = await startFixture(t, 'ollama', { streamTimeoutMs: 30_000 })
  await request.advance(30_000)
  assert.equal(request.outcome()?.error?.name, 'TimeoutError')
  assert.notEqual(request.outcome()?.error?.streamStale, true)
  assert.equal(request.calls(), 1)
})

test('request retry does not renew the original overall deadline', async t => {
  const request = await startFixture(t, 'ollama', { streamTimeoutMs: 100_000, streamRetries: 1 })
  await request.advance(30_000)
  // A transient transport failure can retry, using the same deadline.
  request.fail(Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' }))
  await request.advance(0)
  await request.advance(2_000)
  assert.equal(request.calls(), 2)
  await request.advance(68_000)
  assert.equal(request.outcome()?.error?.name, 'TimeoutError')
  assert.notEqual(request.outcome()?.error?.streamStale, true)
  assert.equal(request.calls(), 2)
})
