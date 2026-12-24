import { enableControlledClock as enableClock } from '../helpers/controlled-clock.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-provider-budget-observation-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath

const {
  normalizeProviderBudgetObservation,
} = await import('../../src/main/api-clients/provider-budget-observation.mjs')
const {
  createSharedStreamWithTools,
  __resetSharedStreamTextForTests,
  __setSharedStreamTextForTests,
} = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
const { createProviderCredentialFingerprint } = await import('../../src/main/api-clients/provider-credential-fingerprint.mjs')
const {
  getProviderBudgetProfile,
} = await import('../../src/main/api-clients/provider-budget-store.mjs')
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')

function isNativeDbLoadError(err) {
  const message = String(err?.message || '')
  return (
    String(err?.code || '') === 'ERR_DLOPEN_FAILED'
    || /NODE_MODULE_VERSION/i.test(message)
    || /better[-_ ]sqlite3/i.test(message)
  )
}

function createTestAdapter() {
  return {
    buildModel() {
      return { id: 'fake-model' }
    },
    buildProviderOptions() {
      return undefined
    },
    normalizeMessages({ messages }) {
      return Array.isArray(messages) ? messages : []
    },
    prepareContinuationMessages({ messages }) {
      return { messages: Array.isArray(messages) ? messages : [] }
    },
    prepareBackgroundTurn({ messages, modelId }) {
      return {
        eligible: false,
        reason: 'not_openai',
        messages: Array.isArray(messages) ? messages : [],
        modelId: String(modelId || '').trim(),
        openaiOptions: null,
      }
    },
  }
}

function createStreamResult({
  text = 'Done.',
  finishReason = 'stop',
  responseHeaders = null,
} = {}) {
  return {
    text: Promise.resolve(text),
    reasoningText: Promise.resolve(''),
    reasoning: Promise.resolve([]),
    toolCalls: Promise.resolve([]),
    finishReason: Promise.resolve(finishReason),
    usage: Promise.resolve(null),
    providerMetadata: Promise.resolve(null),
    response: Promise.resolve(
      responseHeaders
        ? { headers: responseHeaders, timestamp: new Date('2026-04-15T00:00:00.000Z') }
        : null
    ),
    warnings: Promise.resolve([]),
  }
}

test.afterEach(() => {
  __resetSharedStreamTextForTests()
  try { getDb().prepare('DELETE FROM provider_budget_profiles').run() } catch { /* best-effort cleanup */ }
})

test.after(() => {
  try { closeDb() } catch { /* best-effort cleanup */ }
  try { fs.rmSync(userDataPath, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
})

test('provider budget observation normalizes Anthropic success headers into a stable record', () => {
  const observation = normalizeProviderBudgetObservation({
    providerId: 'anthropic',
    apiKey: 'sk-ant-success',
    modelId: 'claude-sonnet-4-6',
    observationSource: 'success_response',
    headers: new Headers({
      'anthropic-organization-id': 'org_success',
      'anthropic-ratelimit-input-tokens-limit': '30000',
      'anthropic-ratelimit-input-tokens-remaining': '1200',
      'anthropic-ratelimit-output-tokens-limit': '8000',
      'anthropic-ratelimit-output-tokens-remaining': '4000',
      'anthropic-ratelimit-requests-limit': '50',
      'anthropic-ratelimit-requests-remaining': '12',
    }),
    observedAt: 1_234,
  })

  assert.deepEqual(observation, {
    providerId: 'anthropic',
    organizationId: 'org_success',
    workspaceId: '',
    credentialFingerprint: createProviderCredentialFingerprint('anthropic', 'sk-ant-success'),
    observationSource: 'success_response',
    modelId: 'claude-sonnet-4-6',
    observedAt: 1_234,
    inputTpmLimit: 30_000,
    inputTpmRemaining: 1_200,
    outputTpmLimit: 8_000,
    outputTpmRemaining: 4_000,
    requestsPerMinuteLimit: 50,
    requestsRemaining: 12,
    retryAfterSeconds: 0,
    rawHeaders: {
      'anthropic-organization-id': 'org_success',
      'anthropic-ratelimit-input-tokens-limit': '30000',
      'anthropic-ratelimit-input-tokens-remaining': '1200',
      'anthropic-ratelimit-output-tokens-limit': '8000',
      'anthropic-ratelimit-output-tokens-remaining': '4000',
      'anthropic-ratelimit-requests-limit': '50',
      'anthropic-ratelimit-requests-remaining': '12',
    },
  })
})

test('provider budget observation normalizes retryable Anthropic 429 headers from error responses', () => {
  const error = new Error('Rate limit exceeded.')
  error.statusCode = 429
  error.responseHeaders = {
    'anthropic-organization-id': 'org_retry',
    'anthropic-ratelimit-input-tokens-limit': '30000',
    'retry-after': '7',
  }

  const observation = normalizeProviderBudgetObservation({
    providerId: 'anthropic',
    apiKey: 'sk-ant-retry',
    modelId: 'claude-sonnet-4-6',
    observationSource: 'rate_limit_error',
    error,
    observedAt: 2_468,
  })

  assert.equal(observation?.organizationId, 'org_retry')
  assert.equal(observation?.inputTpmLimit, 30_000)
  assert.equal(observation?.retryAfterSeconds, 7)
  assert.equal(observation?.observationSource, 'rate_limit_error')
})

test('shared anthropic stream persists success observations from response headers', async (t) => {
  try {
    __setSharedStreamTextForTests(async () => createStreamResult({
      text: 'Observed success.',
      responseHeaders: {
        'anthropic-organization-id': 'org_stream_success',
        'anthropic-ratelimit-input-tokens-limit': '30000',
        'anthropic-ratelimit-output-tokens-limit': '8000',
        'anthropic-ratelimit-requests-limit': '50',
      },
    }))

    const payload = await createSharedStreamWithTools({
      adapter: createTestAdapter(),
      providerId: 'anthropic',
      apiKey: 'sk-ant-stream-success',
      messages: [{ role: 'user', content: 'Hi' }],
      options: {
        model: 'claude-sonnet-4-6',
      },
    })

    assert.equal(payload.text, 'Observed success.')

    const stored = getProviderBudgetProfile({
      providerId: 'anthropic',
      organizationId: 'org_stream_success',
      credentialFingerprint: createProviderCredentialFingerprint('anthropic', 'sk-ant-stream-success'),
    })

    assert.equal(stored?.profileSource, 'observed_headers')
    assert.equal(stored?.confidence, 'observed_once')
    assert.equal(stored?.inputTpmLimit, 30_000)
    assert.equal(stored?.outputTpmLimit, 8_000)
    assert.equal(stored?.requestsPerMinuteLimit, 50)
    assert.equal(stored?.lastSuccessObservedAt > 0, true)
    assert.equal(stored?.lastRateLimitObservedAt, 0)
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})


const flush = () => new Promise(resolve => setImmediate(resolve))
async function waitForRetry(notices) {
  for (let n = 0; notices.length === 0 && n < 100; n++) await flush()
  assert.equal(notices[0]?.meta?.noticeType, 'provider_retry')
  await flush()
}
function readRetryProfile() {
  return getProviderBudgetProfile({ providerId: 'anthropic', organizationId: 'org_stream_retry',
    credentialFingerprint: createProviderCredentialFingerprint('anthropic', 'sk-ant-stream-retry') })
}
function startRetryFixture(t, extraOptions = {}) {
  enableClock(t, 1_000_000)
  const notices = []
  let attempts = 0
  __setSharedStreamTextForTests(async () => {
    attempts++
    if (attempts === 1) throw Object.assign(new Error('Rate limit exceeded.'), {
      statusCode: 429, responseHeaders: { 'anthropic-organization-id': 'org_stream_retry',
        'anthropic-ratelimit-input-tokens-limit': '30000', 'retry-after': '9' },
    })
    return createStreamResult({ text: 'Recovered after retry.' })
  })
  const outcome = createSharedStreamWithTools({ adapter: createTestAdapter(), providerId: 'anthropic', apiKey: 'sk-ant-stream-retry',
    messages: [{ role: 'user', content: 'Hi' }],
    options: { model: 'claude-sonnet-4-6', onProviderWarning: notice => notices.push(notice), ...extraOptions },
  }).then(value => ({ value }), error => ({ error }))
  return { notices, outcome, attempts: () => attempts }
}
test('shared anthropic stream persists retryable 429 observations before retry succeeds', async (t) => {
  enableClock(t, 1_000_000)
  const notices = []
  try {
    let attempts = 0
    __setSharedStreamTextForTests(async () => {
      attempts += 1
      if (attempts === 1) {
        const error = new Error('Rate limit exceeded.')
        error.statusCode = 429
        error.responseHeaders = {
          'anthropic-organization-id': 'org_stream_retry',
          'anthropic-ratelimit-input-tokens-limit': '30000',
          'retry-after': '9',
        }
        throw error
      }
      return createStreamResult({ text: 'Recovered after retry.' })
    })

    const pending = createSharedStreamWithTools({
      adapter: createTestAdapter(),
      providerId: 'anthropic',
      apiKey: 'sk-ant-stream-retry',
      messages: [{ role: 'user', content: 'Hi' }],
      options: {
        model: 'claude-sonnet-4-6',
        onProviderWarning: notice => notices.push(notice),
      },
    })

    await waitForRetry(notices)
    assert.equal(attempts, 1)
    assert.equal(notices[0].meta.seconds, 9)
    assert.equal(notices[0].meta.retryAt, 1_009_000)
    const beforeRetry = readRetryProfile()
    assert.equal(beforeRetry?.observationCount, 1, '429 persisted before any retry')
    assert.equal(beforeRetry?.retryAfterSeconds, 9)
    t.mock.timers.tick(8999)
    await flush()
    assert.equal(attempts, 1, 'no retry one millisecond before Retry-After')
    t.mock.timers.tick(1)
    const payload = await pending
    assert.equal(attempts, 2, 'one retry at the server boundary')
    assert.equal(payload.text, 'Recovered after retry.')

    const stored = getProviderBudgetProfile({
      providerId: 'anthropic',
      organizationId: 'org_stream_retry',
      credentialFingerprint: createProviderCredentialFingerprint('anthropic', 'sk-ant-stream-retry'),
    })

    assert.equal(stored?.observationCount, 1)
    assert.equal(stored?.inputTpmLimit, 30_000)
    assert.equal(stored?.retryAfterSeconds, 9)
    assert.equal(stored?.lastSuccessObservedAt, 0)
    assert.equal(stored?.lastRateLimitObservedAt > 0, true)
    assert.equal(stored?.lastObservationSource, 'rate_limit_error')
  } catch (err) {
    if (isNativeDbLoadError(err)) {
      t.skip('better-sqlite3 native binding is unavailable for this Node runtime')
      return
    }
    throw err
  }
})

test('Stop during Retry-After cancels the wait and leaves the persisted observation', async t => {
  const controller = new AbortController()
  const reason = new Error('Stopped during backoff')
  const request = startRetryFixture(t, { abortSignal: controller.signal })
  let settled = false
  request.outcome.then(() => { settled = true })
  await waitForRetry(request.notices)
  t.mock.timers.tick(4000)
  await flush()
  assert.equal(request.attempts(), 1)
  controller.abort(reason)
  await flush()
  assert.equal(settled, true, 'Stop must interrupt a pending retry wait immediately')
  assert.equal((await request.outcome).error, reason)
  t.mock.timers.tick(10_000)
  await flush()
  assert.equal(request.attempts(), 1)
  assert.equal(readRetryProfile()?.observationCount, 1)
  assert.equal(readRetryProfile()?.retryAfterSeconds, 9)
})

test('the request deadline includes backoff and is not renewed for a retry', async t => {
  const request = startRetryFixture(t, { streamTimeoutMs: 5000 })
  await waitForRetry(request.notices)
  let settled = false
  request.outcome.then(() => { settled = true })
  t.mock.timers.tick(4999)
  await flush()
  assert.equal(settled, false)
  assert.equal(request.attempts(), 1)
  t.mock.timers.tick(1)
  await flush()
  assert.equal(settled, true, 'the request deadline must interrupt backoff at 5000 ms')
  const outcome = await request.outcome
  assert.equal(outcome.error?.name, 'TimeoutError')
  t.mock.timers.tick(10_000)
  await flush()
  assert.equal(request.attempts(), 1)
  assert.equal(readRetryProfile()?.observationCount, 1)
})
