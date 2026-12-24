import { entryHasReasoning, entryIsExecutionEvidence, entryRole } from './dispatch-manifest-store.mjs'
import { sameCountRoute } from './context-count-anchor-store.mjs'

// A count anchored to the last request the provider measured on this route:
//   P + (E_now - E_then) - e(reply) + R
// P is the provider's input for that request and E_then the estimate of the
// same prepared request; E_now is the estimate of the request about to be sent.
// Both estimates come from one estimator on one prepared envelope, so what it
// over- or under-sizes in the shared part cancels, and only the change since
// the measurement is estimated: new rows, a pin, a tool or system change,
// rows taken out. The reply sits in the new request at its estimate e(reply);
// the provider reported it as R output tokens, which replaces that estimate.
export const ANCHOR_MATCH = Object.freeze({ measured: 'measured_delta' })

const clean = value => String(value ?? '').trim()
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null
const fail = reason => ({ tokens: null, reason })
const assistantBody = entry => entryRole(entry) === 'assistant' && !entryIsExecutionEvidence(entry)

// The reply's output as the provider counts it in the next request: all of it
// when that request sends the reply's reasoning back (a reasoning part or the
// route's replay field, flagged on the entry), else the output without
// reasoning. Measured on DeepSeek, which replays reasoning_content.
export function anchoredReplyTokens(anchor, replyEntries = []) {
  const output = count(anchor?.outputTokens) ?? 0
  const reasoning = Math.min(output, count(anchor?.reasoningTokens) ?? 0)
  return replyEntries.some(entryHasReasoning) ? output : output - reasoning
}

// `current` is the dispatch measurement of the envelope being counted
// (measureDispatchEnvelope on the adapter-prepared messages). A recorded
// thread's anchor names its reply events, and the reply must be in the
// envelope: a request without it (a rewind) no longer extends the measured
// one, and the estimate counts it instead. A worker's anchor has no event ids
// (replyEventIds null); its reply stays at its estimate.
export function anchoredEnvelopeCount({ anchor = null, current = null } = {}) {
  if (!anchor || !Array.isArray(current?.manifest)) return fail('anchor_unavailable')
  if (!sameCountRoute(anchor, current)) return fail('route_mismatch')
  if (current.scope !== 'full_request') return fail('provider_owned_request')
  // A request under another checkpoint does not extend the measured one, even
  // when a kept row still carries the reply.
  if (clean(anchor.checkpointId) !== clean(current.checkpointSelection?.checkpointId)) return fail('checkpoint_changed')
  const providerTokens = count(anchor.providerTokens), measuredEstimate = count(anchor.estimateTokens)
  const estimate = count(current.inputTokens)
  if (!providerTokens || !measuredEstimate || estimate === null) return fail('anchor_unavailable')
  let replyEstimate = 0, replyTokens = 0
  if (Array.isArray(anchor.replyEventIds)) {
    const replyIds = new Set(anchor.replyEventIds.map(String))
    const reply = current.manifest.filter(entry => entry.sourceId && replyIds.has(clean(entry.sourceId)) && assistantBody(entry))
    if (!reply.length) return fail('reply_not_in_envelope')
    replyEstimate = reply.reduce((total, entry) => total + entry.e, 0)
    replyTokens = anchoredReplyTokens(anchor, reply)
  }
  const changeTokens = estimate - measuredEstimate - replyEstimate
  const tokens = Math.max(1, providerTokens + replyTokens + changeTokens)
  return { tokens, countSource: 'anchored', anchor: { eventId: anchor.eventId, turnId: anchor.turnId, round: anchor.round,
    requestId: anchor.requestId, match: ANCHOR_MATCH.measured, providerTokens, replyTokens, changeEstimateTokens: changeTokens,
    measuredEstimateTokens: measuredEstimate, estimateTokens: estimate } }
}
