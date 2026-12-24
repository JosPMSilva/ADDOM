import { captureProviderRequest } from '../api-clients/provider-request-capture.mjs'
import { countProviderRequestTokens, providerCountSupport } from '../api-clients/provider-token-count.mjs'
import { createProviderCredentialFingerprint } from '../api-clients/provider-credential-fingerprint.mjs'
import { measurePendingDispatch } from './context-count-layers.mjs'

// Layer 1 at compaction boundaries: the provider's own count of the envelope.
// A before count is asked for only near the trigger (or for a manual job); one
// call per phase per job; a count is reused while the envelope is unchanged.
//
// The envelope changes every round, so a thread that stays in the band would
// count before every request. A thread's last before count is kept instead:
// while that count plus the growth of the layered count since then stays under
// the trigger, the next job uses that projection and makes no call. The first
// round whose projection reaches the trigger (or whose layered count shrank or
// changed scale) counts again and becomes the new base.
export const PROVIDER_COUNT_TRIGGER_BAND = 0.9
// A bare estimate (no measurement on this route since the last checkpoint)
// enters the band as if it were this many times larger.
const ESTIMATE_HEADROOM = 2
const CACHE_LIMIT = 64
const counts = new Map()
const lastBefore = new Map()

export function resetProviderCountCacheForTests() {
  counts.clear()
  lastBefore.clear()
}

function remember(cache, key, value) {
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
}

// The caller turns this on with `providerCount` (the chat round does). The
// network transport is off until the app's main process enables it at
// startup, so a test that drives a chat round reaches no provider; a test
// that counts passes its own fetchImpl.
let defaultTransportEnabled = false

export function enableProviderCountTransport() {
  defaultTransportEnabled = true
}

export function providerCountEnabled(providerCount = null) {
  if (!providerCount || typeof providerCount !== 'object') return false
  if (typeof providerCount.fetchImpl === 'function') return true
  return defaultTransportEnabled
}

const provided = (count, counted, cached = false) => ({ tokens: counted.tokens, countSource: 'provider_count',
  providerCount: { method: counted.method, exactness: counted.exactness, envelopeHash: counted.envelopeHash,
    latencyMs: cached ? 0 : counted.latencyMs, ...(cached ? { cached: true } : {}) },
  layeredTokens: count.tokens, layeredCountSource: count.countSource, estimateTokens: count.estimateTokens })

const projected = (count, last, deltaTokens) => ({ tokens: last.tokens + deltaTokens, countSource: 'provider_count',
  providerCount: { method: last.method, exactness: 'projected', latencyMs: 0, projected: true, baseTokens: last.tokens, deltaTokens },
  layeredTokens: count.tokens, layeredCountSource: count.countSource, estimateTokens: count.estimateTokens })

const countableScope = pending => pending?.scope === 'full_request'

// A count holds only under the runtime settings it was made with; thread and turn
// ids stay out so a count is reused across turns.
function countPolicyId(providerId, providerRuntimeSettings = null) {
  return JSON.stringify([providerRuntimeSettings?.[providerId] || providerRuntimeSettings])
}

export function createProviderCountConfirmer({ providerCount = null, providerId = '', model = '', authMethod = 'api_key', apiKey = '',
  tools = {}, providerRuntimeSettings = null, threadId = '', triggerTokens = 0, force = false, abortSignal = null } = {}) {
  const active = providerCountEnabled(providerCount) && providerCountSupport({ providerId, authMethod }).supported
  // The request is captured with the tools the stream sends; the envelope is
  // measured with the tools the layered count used.
  const requestTools = providerCount?.tools && typeof providerCount.tools === 'object' ? providerCount.tools : tools
  const used = new Set()
  const fingerprint = active ? createProviderCredentialFingerprint(providerId, apiKey) : ''
  const policy = active ? countPolicyId(providerId, providerRuntimeSettings) : ''
  const lineKey = active && threadId ? [providerId, model, fingerprint, policy, threadId].join('\n') : ''
  // The base is the previous job's before count; counts made in this job are
  // the base for the next one.
  const base = lineKey ? lastBefore.get(lineKey) || null : null
  const projection = count => {
    if (!base || base.layeredCountSource !== count.countSource) return null
    // Growth is scaled by what the base count measured: a layered count that ran low then runs low now.
    const ratio = Math.max(1, base.tokens / base.layeredTokens)
    const delta = Math.ceil((count.tokens - base.layeredTokens) * ratio)
    return delta >= 0 && base.tokens + delta < triggerTokens ? projected(count, base, delta) : null
  }
  const rememberBase = (counted, count) => {
    if (lineKey) remember(lastBefore, lineKey, { tokens: counted.tokens, method: counted.method,
      layeredTokens: count.tokens, layeredCountSource: count.countSource })
  }
  // count: a layered count ({ tokens, countSource, estimateTokens?, ... }) of the same messages.
  async function confirm(messages, count, phase = 'before') {
    if (!active || !Array.isArray(messages) || !(Number(count?.tokens) > 0) || abortSignal?.aborted) return count
    const before = phase === 'before' && !force
    // The band is entered on the larger of the layered count and the
    // estimate, so an anchored undercount still reaches the counter.
    const bandTokens = Math.max(Number(count.tokens), Number(count.estimateTokens) || 0)
    // A bare estimate with no measurement on this route can be low by up to half.
    const headroom = count.countSource === 'estimate' ? ESTIMATE_HEADROOM : 1
    if (before && !(bandTokens * headroom >= PROVIDER_COUNT_TRIGGER_BAND * triggerTokens)) return count
    let pending
    try { pending = measurePendingDispatch(messages, tools, { providerId, model, authMethod, threadId, providerRuntimeSettings,
      requestContext: providerCount.requestContext || null }) } catch { pending = null }
    if (!countableScope(pending)) return count
    const key = [providerId, pending.model, fingerprint, policy, pending.envelopeHash].join('\n')
    const hit = counts.get(key)
    if (hit) {
      if (phase === 'before') rememberBase(hit, count)
      return provided(count, hit, true)
    }
    const under = before ? projection(count) : null
    if (under) return under
    if (used.has(phase)) return count
    used.add(phase)
    try {
      const request = await captureProviderRequest({ providerId, apiKey, model, messages, tools: requestTools, providerRuntimeSettings,
        requestContext: providerCount.requestContext || {}, abortSignal })
      const counted = await countProviderRequestTokens({ providerId, model: pending.model, authMethod, apiKey, request, abortSignal,
        fetchImpl: providerCount.fetchImpl || globalThis.fetch, timeoutMs: providerCount.timeoutMs })
      if (counted.status !== 'counted') return { ...count, providerCountUnavailable: counted.reason }
      counted.envelopeHash = pending.envelopeHash
      remember(counts, key, counted)
      if (phase === 'before') rememberBase(counted, count)
      return provided(count, counted)
    } catch {
      return { ...count, providerCountUnavailable: 'capture_failed' }
    }
  }
  confirm.active = active
  return confirm
}
