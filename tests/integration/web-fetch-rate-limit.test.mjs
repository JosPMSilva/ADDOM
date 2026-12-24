import { enableControlledClock, flushClockJobs } from '../helpers/controlled-clock.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'

import {
  createWebFetchRateLimiter,
  createWebFetchScheduler,
  normalizeWebFetchRequesterKey,
} from '../../src/main/tools/web-fetch-rate-limit.mjs'
import { fetchPage } from '../../src/main/tools/web-fetch-tool.mjs'

function withPatchedNetwork({ lookup, fetchImpl }, run) {
  const originalLookup = dns.lookup
  const originalFetch = global.fetch
  dns.lookup = lookup
  global.fetch = fetchImpl
  return Promise.resolve()
    .then(run)
    .finally(() => {
      dns.lookup = originalLookup
      global.fetch = originalFetch
    })
}

test('normalizeWebFetchRequesterKey trims trusted requester keys', () => {
  assert.equal(normalizeWebFetchRequesterKey('  session-a  '), 'session-a')
  assert.equal(normalizeWebFetchRequesterKey(''), '')
})

test('createWebFetchRateLimiter enforces burst limits and refills over time', () => {
  let nowMs = 0
  const limiter = createWebFetchRateLimiter({
    capacity: 2,
    refillPerSecond: 0.5,
    staleAfterMs: 60_000,
    now: () => nowMs,
  })

  assert.equal(limiter.consume('alpha').ok, true)
  assert.equal(limiter.consume('alpha').ok, true)
  const blocked = limiter.consume('alpha')
  assert.equal(blocked.ok, false)
  assert.ok(blocked.retryAfterMs >= 2000)

  nowMs += 2_100
  const recovered = limiter.consume('alpha')
  assert.equal(recovered.ok, true)

  const isolated = limiter.consume('beta')
  assert.equal(isolated.ok, true)
  assert.equal(isolated.key, 'beta')
})

test('fetchPage waits for burst capacity instead of asking the model to retry', async (t) => {
  enableControlledClock(t)
  const { fetchPage } = await import('../../src/main/tools/web-fetch-tool.mjs?clock-burst')
  let fetchCalls = 0
  await withPatchedNetwork({
    lookup: async (hostname) => {
      if (hostname === 'safe.example') return [{ address: '93.184.216.34', family: 4 }]
      throw new Error(`Unexpected hostname: ${hostname}`)
    },
    fetchImpl: async () => {
      fetchCalls += 1
      return new Response('ok', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    },
  }, async () => {
    const key = 'rate-limit-burst-test'
    for (let i = 0; i < 12; i += 1) {
      const output = await fetchPage('', { url: 'http://safe.example/page', reason: 'burst test' }, { webFetchRequesterKey: key })
      assert.match(output, /ok/i)
    }

    const waiting = fetchPage('', { url: 'http://safe.example/page', reason: 'burst test queued' }, { webFetchRequesterKey: key })
    assert.equal(fetchCalls, 12)
    await flushClockJobs()
    t.mock.timers.tick(1999)
    await flushClockJobs()
    assert.equal(fetchCalls, 12, 'fetch queue must wait for the full refill interval')
    t.mock.timers.tick(1)
    const queued = await waiting
    assert.match(queued, /ok/i)
    // The wait is visible in the result instead of looking like a failure.
    assert.match(queued, /Waited [1-9]\d* s in ADDOM's shared fetch queue before this request\./)
  })

  assert.equal(fetchCalls, 13)
})

test('fetch scheduling shares capacity in arrival order and waits only for the refill', async () => {
  let nowMs = 0
  const waits = []
  const acquire = createWebFetchScheduler({
    limiter: createWebFetchRateLimiter({ capacity: 1, refillPerSecond: 1, now: () => nowMs }),
    sleep: async (ms) => { waits.push(ms); nowMs += ms },
  })
  const completed = []
  await Promise.all([1, 2, 3].map(async (id) => { await acquire('same'); completed.push(id) }))
  assert.deepEqual(completed, [1, 2, 3])
  assert.deepEqual(waits, [1000, 1000])
})

test('an interrupted queued fetch settles immediately and never consumes a token', async () => {
  let release
  const paused = new Promise((resolve) => { release = resolve })
  let consumes = 0
  const acquire = createWebFetchScheduler({
    limiter: { consume: () => (++consumes === 1 ? { ok: false, retryAfterMs: 1000 } : { ok: true }) },
    sleep: () => paused,
  })
  const first = acquire('same')
  const controller = new AbortController()
  const second = acquire('same', { signal: controller.signal })
  controller.abort()
  await assert.rejects(second, { name: 'AbortError' })
  release()
  await first
  await acquire('same')
  assert.equal(consumes, 3)
})

test('fetch scheduling refuses excess queued work without resetting the refill timer', async () => {
  let release
  const paused = new Promise((resolve) => { release = resolve })
  let ready = false
  const acquire = createWebFetchScheduler({
    maxQueued: 1,
    limiter: { consume: () => ready ? { ok: true } : { ok: false, retryAfterMs: 1000 } },
    sleep: () => paused,
  })
  const first = acquire('same')
  await assert.rejects(acquire('same'), { code: 'WEB_FETCH_RATE_LIMITED' })
  ready = true
  release()
  await first
})

test('a queued fetch has a bounded wait and does not run after its deadline', async () => {
  const acquire = createWebFetchScheduler({
    maxWaitMs: 20,
    limiter: { consume: () => ({ ok: false, retryAfterMs: 1000 }) },
  })
  await assert.rejects(acquire('same'), { code: 'WEB_FETCH_RATE_LIMITED' })
})

test('an interrupted fetch does not reach DNS or the network', async () => {
  const controller = new AbortController()
  controller.abort()
  await withPatchedNetwork({
    lookup: () => { throw new Error('DNS must not run') },
    fetchImpl: () => { throw new Error('fetch must not run') },
  }, () => assert.rejects(fetchPage('', { url: 'https://safe.example/' }, { signal: controller.signal }), { name: 'AbortError' }))
})

test('a fetch admission reports how long it waited and how many fetches were ahead', async () => {
  let nowMs = 0
  const acquire = createWebFetchScheduler({
    limiter: createWebFetchRateLimiter({ capacity: 1, refillPerSecond: 1, now: () => nowMs }),
    sleep: async (ms) => { nowMs += ms },
    now: () => nowMs,
  })
  const admissions = await Promise.all([acquire('same'), acquire('same'), acquire('same')])
  assert.deepEqual(admissions.map(({ queuedAhead, waitedMs }) => [queuedAhead, waitedMs]), [[0, 0], [1, 1000], [2, 2000]])
})

test('a full or timed-out queue says it is ADDOM throttling, not the website', async () => {
  const acquire = createWebFetchScheduler({ maxWaitMs: 20, limiter: { consume: () => ({ ok: false, retryAfterMs: 1000 }) } })
  await assert.rejects(acquire('same'), (error) => {
    assert.equal(error.code, 'WEB_FETCH_RATE_LIMITED')
    assert.equal(error.category, 'throttled')
    assert.match(error.message, /ADDOM's own fetch limit, shared by every agent in the app, not the website/)
    return true
  })
})

test('website refusals, website rate limits and other HTTP errors are told apart', async () => {
  const replies = {
    '/forbidden': [403, 'Forbidden', {}],
    '/busy': [429, 'Too Many Requests', { 'retry-after': '120' }],
    '/broken': [500, 'Internal Server Error', {}],
  }
  await withPatchedNetwork({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (url) => {
      const [status, statusText, headers] = replies[new URL(String(url)).pathname]
      return new Response('no', { status, statusText, headers: { 'content-type': 'text/html', ...headers } })
    },
  }, async () => {
    const fetchAt = (path) => fetchPage('', { url: `http://safe.example${path}` }, { webFetchRequesterKey: 'a04-categories' })
    await assert.rejects(fetchAt('/forbidden'), (error) => {
      assert.deepEqual([error.code, error.category, error.httpStatus], ['WEB_FETCH_SITE_BLOCKED', 'site_blocked', 403])
      assert.match(error.message, /The website refused the request \(HTTP 403 Forbidden\).*not ADDOM's fetch queue: do not retry it or route around it/)
      return true
    })
    await assert.rejects(fetchAt('/busy'), (error) => {
      assert.deepEqual([error.code, error.category, error.httpStatus], ['WEB_FETCH_SITE_RATE_LIMITED', 'site_rate_limited', 429])
      assert.match(error.message, /it asked to wait 120\. Do not retry it in this turn/)
      return true
    })
    await assert.rejects(fetchAt('/broken'), { code: 'WEB_FETCH_HTTP_ERROR', category: 'http_error', httpStatus: 500 })
  })
})

test('a fetch hands its queue timing to the caller as data, and keeps it on a later website refusal', async (t) => {
  enableControlledClock(t)
  const { fetchPage } = await import('../../src/main/tools/web-fetch-tool.mjs?clock-admission')
  await withPatchedNetwork({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (url) => (new URL(String(url)).pathname === '/forbidden'
      ? new Response('no', { status: 403, statusText: 'Forbidden', headers: { 'content-type': 'text/html' } })
      : new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } })),
  }, async () => {
    const key = 'p304-timing'
    const seen = []
    const fetchAt = (path) => fetchPage('', { url: `http://safe.example${path}` }, {
      webFetchRequesterKey: key, onFetchAdmission: (timing) => seen.push(timing),
    })
    assert.match(await fetchAt('/ok'), /ok/)
    assert.deepEqual(seen[0], { queuedAhead: 0, waitedMs: seen[0].waitedMs })
    assert.ok(seen[0].waitedMs < 1000)
    for (let index = 1; index < 12; index += 1) await fetchAt('/ok')
    const denied = assert.rejects(fetchAt('/forbidden'), (error) => {
      assert.equal(error.category, 'site_blocked')
      assert.equal(error.queuedAhead, 0)
      assert.ok(error.waitedMs >= 1000)
      return true
    })
    await flushClockJobs()
    t.mock.timers.tick(1999)
    await flushClockJobs()
    assert.equal(seen.length, 12, 'the refusal cannot reach the network before refill')
    t.mock.timers.tick(1)
    await denied
    assert.equal(seen.length, 13)
    assert.ok(seen[12].waitedMs >= 1000)
  })
})

test('a full or timed-out queue reports its own count and wait', async () => {
  const stuck = { consume: () => ({ ok: false, retryAfterMs: 1000 }) }
  const acquire = createWebFetchScheduler({ maxWaitMs: 20, maxQueued: 1, limiter: stuck })
  const first = acquire('same')
  await assert.rejects(acquire('same'), { category: 'throttled', queuedAhead: 1, waitedMs: 0 })
  await assert.rejects(first, (error) => {
    assert.equal(error.category, 'throttled')
    assert.equal(error.queuedAhead, 0)
    assert.ok(error.waitedMs >= 15)
    return true
  })
})
