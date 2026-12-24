import { setTimeout as delay } from 'node:timers/promises'

export function normalizeWebFetchRequesterKey(value) {
  const key = String(value ?? '').trim()
  return key || ''
}

export function createWebFetchRateLimiter({
  capacity = 12,
  refillPerSecond = 0.5,
  staleAfterMs = 120_000,
  now = () => Date.now(),
} = {}) {
  const limit = Math.max(1, Number(capacity) || 1)
  const refillRate = Math.max(0, Number(refillPerSecond) || 0)
  const staleMs = Math.max(1_000, Number(staleAfterMs) || 120_000)
  const readNow = typeof now === 'function' ? now : () => Date.now()
  const buckets = new Map()

  function getBucket(key) {
    const bucketKey = normalizeWebFetchRequesterKey(key) || 'global'
    const rawNow = Number(readNow())
    const nowMs = Number.isFinite(rawNow) ? rawNow : Date.now()
    const existing = buckets.get(bucketKey)
    if (!existing || (nowMs - existing.lastSeenAt) > staleMs) {
      const resetBucket = { tokens: limit, updatedAt: nowMs, lastSeenAt: nowMs }
      buckets.set(bucketKey, resetBucket)
      return { key: bucketKey, bucket: resetBucket }
    }
    const elapsedMs = Math.max(0, nowMs - existing.updatedAt)
    if (elapsedMs > 0 && refillRate > 0) {
      existing.tokens = Math.min(limit, existing.tokens + ((elapsedMs / 1000) * refillRate))
      existing.updatedAt = nowMs
    }
    existing.lastSeenAt = nowMs
    return { key: bucketKey, bucket: existing }
  }

  return {
    consume(key) {
      const { key: bucketKey, bucket } = getBucket(key)
      if (bucket.tokens >= 1) {
        bucket.tokens -= 1
        return {
          ok: true,
          key: bucketKey,
          limit,
          remaining: Math.max(0, Math.floor(bucket.tokens)),
          retryAfterMs: 0,
        }
      }
      const deficit = 1 - bucket.tokens
      const retryAfterMs = refillRate > 0
        ? Math.max(1, Math.ceil((deficit / refillRate) * 1000))
        : staleMs
      return {
        ok: false,
        key: bucketKey,
        limit,
        remaining: 0,
        retryAfterMs,
      }
    },
  }
}


// Only admission is queued; admitted network requests can run in parallel. All callers of a
// requester share the queue, so creating another helper cannot evade the app's fetch budget.
// The admission reports how long it waited and how many fetches were ahead of it.
export function createWebFetchScheduler({ limiter, sleep = delay, maxQueued = 32, maxWaitMs = 60_000, now = () => Date.now() } = {}) {
  const queues = new Map()
  const limited = (message, timing) => Object.assign(new Error(`${message} This is ADDOM's own fetch limit, shared by every agent in the app, not the website.`), {
    code: 'WEB_FETCH_RATE_LIMITED', category: 'throttled', ...timing,
  })
  return async (requesterKey, { signal } = {}) => {
    signal?.throwIfAborted()
    const key = normalizeWebFetchRequesterKey(requesterKey) || 'global'
    const queue = queues.get(key) || { tail: Promise.resolve(), count: 0 }
    if (queue.count >= maxQueued) {
      throw limited('The shared fetch queue is full. No request ran; wait for pending fetches to finish before retrying.', { queuedAhead: queue.count, waitedMs: 0 })
    }
    const timeout = AbortSignal.timeout(maxWaitMs)
    const cancellation = signal ? AbortSignal.any([signal, timeout]) : timeout
    const queuedAhead = queue.count
    const startedAt = Number(now())
    const reason = () => signal?.aborted ? signal.reason
      : limited(`The shared fetch queue did not become available within ${maxWaitMs} ms. No request ran.`,
        { queuedAhead, waitedMs: Math.max(0, Number(now()) - startedAt) })
    queue.count += 1
    const task = queue.tail.catch(() => {}).then(async () => {
      while (true) {
        if (cancellation.aborted) throw reason()
        const capacity = limiter.consume(key)
        if (capacity.ok) return { ...capacity, queuedAhead, waitedMs: Math.max(0, Number(now()) - startedAt) }
        try { await sleep(capacity.retryAfterMs, undefined, { signal: cancellation }) }
        catch (error) { throw cancellation.aborted ? reason() : error }
      }
    })
    queue.tail = task
    queues.set(key, queue)
    const cleaned = task.finally(() => {
      queue.count -= 1
      if (queue.count === 0) queues.delete(key)
    })
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(reason())
      cancellation.addEventListener('abort', onAbort, { once: true })
      if (cancellation.aborted) onAbort()
      cleaned.then(resolve, reject).finally(() => cancellation.removeEventListener('abort', onAbort))
    })
  }
}
