import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} from '../../src/main/api-clients/ai-provider-adapter-core.mjs'
import { formatProviderErrorForUser } from '../../src/main/chat/chat-error-hints.mjs'
import { withRetry } from '../../src/main/api-clients/provider-policy.mjs'

test.afterEach(__resetSharedStreamTextForTests)

const adapter = {
  buildModel: () => ({ id: 'fixture' }),
  normalizeMessages: ({ messages }) => messages,
  prepareContinuationMessages: ({ messages }) => ({ messages }),
  prepareBackgroundTurn: ({ messages, modelId }) => ({ eligible: false, messages, modelId }),
}

test('long server retry windows fail immediately with the original retry guidance', async () => {
  for (const retryAfter of ['600', new Date(Date.now() + 600000).toUTCString()]) {
    const root = Object.assign(new Error('Rate limit exceeded'), {
      statusCode: 429, responseHeaders: { 'retry-after': retryAfter },
    })
    let attempts = 0
    await assert.rejects(withRetry(async () => { attempts += 1; throw root }, { retries: 1 }),
      (error) => error === root)
    assert.equal(attempts, 1)
    // An HTTP date has no milliseconds, so the wait read back can be a second or two short.
    assert.match(formatProviderErrorForUser(root, 'lmstudio', 'fixture'), /Retry in about (?:59\d|600)s/)
  }
})

test('a stream retry wait of three seconds is announced and Stop cancels it', async () => {
  const controller = new AbortController()
  const notices = []
  const reason = new Error('Stopped by user')
  let attempts = 0
  __setSharedStreamTextForTests(async ({ onError }) => {
    attempts += 1
    const root = Object.assign(new Error('Rate limit exceeded'), {
      statusCode: 429, responseHeaders: { 'retry-after': '3' },
    })
    onError({ error: root })
    return { text: Promise.reject(root) }
  })
  const pending = createSharedStreamWithTools({
    adapter, providerId: 'lmstudio', apiKey: 'synthetic-test-key',
    messages: [{ role: 'user', content: 'Fixture request.' }],
    options: { model: 'fixture', abortSignal: controller.signal, onProviderWarning: (notice) => {
      notices.push(notice)
      controller.abort(reason)
    } },
  })
  const fallbackStop = setTimeout(() => controller.abort(reason), 25)
  try { await assert.rejects(pending, (error) => error === reason) } finally { clearTimeout(fallbackStop) }
  assert.equal(attempts, 1)
  assert.equal(notices[0]?.meta?.noticeType, 'provider_retry')
  assert.equal(notices[0]?.meta?.seconds, 3)
})

test('streamed HTTP failures retain status and the provider message, retrying only transient failures', async () => {
  for (const [status, message, expectedAttempts, expectedCopy] of [
    [401, 'Invalid API key', 1, /Authentication failed/],
    [403, 'API key revoked: access denied', 1, /revoked|denied/],
    [429, 'Rate limit exceeded', 2, /Quota or rate limit/],
    [429, 'insufficient_quota', 1, /No credit left for lmstudio\/fixture/],
    [500, 'Internal provider error', 2, /Internal provider error/],
    [503, 'Service temporarily unavailable', 2, /temporarily unavailable/],
    [400, 'context_length_exceeded', 1, /context window.*[Cc]ompact/],
    [502, 'Bad gateway', 2, /Bad gateway/],
  ]) {
    const root = Object.assign(new Error(message), { statusCode: status })
    let attempts = 0
    __setSharedStreamTextForTests(async ({ onError }) => {
      attempts += 1
      onError({ error: root })
      return { text: Promise.reject(new Error('No output generated. Check the stream for errors.')) }
    })
    await assert.rejects(
      createSharedStreamWithTools({
        adapter,
        providerId: 'lmstudio',
        apiKey: 'synthetic-test-key',
        messages: [{ role: 'user', content: 'Fixture request.' }],
        options: { model: 'fixture', streamRetries: 1 },
      }),
      (error) => error === root,
    )
    assert.equal(attempts, expectedAttempts, `${status}: ${message}`)
    assert.match(formatProviderErrorForUser(root, 'lmstudio', 'fixture'), expectedCopy)
  }
})

test('retry-after controls the delay instead of retrying at the exponential backoff time', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let attempts = 0
  let retryDelay = 0
  const result = withRetry(
    async () => {
      attempts += 1
      if (attempts === 1)
        throw Object.assign(new Error('Rate limit'), { statusCode: 429, responseHeaders: { 'retry-after': '20' } })
      return 'done'
    },
    {
      retries: 1,
      baseDelayMs: 1,
      maxDelayMs: 10,
      onRetry: ({ delayMs }) => {
        retryDelay = delayMs
      },
    },
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(retryDelay, 20000)
  context.mock.timers.tick(19999)
  await Promise.resolve()
  assert.equal(attempts, 1)
  context.mock.timers.tick(1)
  assert.equal(await result, 'done')
})

test('Stop cancels a server-requested retry wait without another request', async () => {
  const controller = new AbortController()
  let attempts = 0
  const reason = new Error('Stopped by user')
  const result = withRetry(
    async () => {
      attempts += 1
      throw Object.assign(new Error('Rate limit'), { statusCode: 429, responseHeaders: { 'retry-after': '20' } })
    },
    { retries: 1, abortSignal: controller.signal, onRetry: () => controller.abort(reason) },
  )
  await assert.rejects(result, (error) => error === reason)
  assert.equal(attempts, 1)
})

test('gateway 502/504 errors with long proxy Retry-After still retry on normal backoff, while 503 honors Retry-After', async () => {
  for (const statusCode of [502, 504]) {
    let attempts = 0
    const delays = []
    const result = await withRetry(
      async () => {
        attempts += 1
        if (attempts === 1) {
          throw Object.assign(new Error('Gateway Timeout'), { statusCode, responseHeaders: { 'retry-after': '120' } })
        }
        return 'recovered'
      },
      { retries: 2, baseDelayMs: 1, maxDelayMs: 5, onRetry: ({ delayMs }) => delays.push(delayMs) },
    )
    assert.equal(result, 'recovered', `HTTP ${statusCode}`)
    assert.equal(attempts, 2, `HTTP ${statusCode}`)
    assert.ok(delays[0] <= 5, `HTTP ${statusCode} used normal backoff (${delays[0]} ms)`)
  }
  const unavailable = Object.assign(new Error('Service Unavailable'), { statusCode: 503, responseHeaders: { 'retry-after': '120' } })
  let attempts503 = 0
  await assert.rejects(withRetry(async () => { attempts503 += 1; throw unavailable }, { retries: 2, baseDelayMs: 1, maxDelayMs: 5 }),
    (error) => error === unavailable)
  assert.equal(attempts503, 1)
})
