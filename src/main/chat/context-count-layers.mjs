import { prepareDispatchRequest } from '../api-clients/ai-provider-adapter-core.mjs'
import { countContextEnvelope } from './continuity/context-assembly.mjs'
import { measureDispatchEnvelope } from './dispatch-envelope-snapshot.mjs'
import { anchoredEnvelopeCount } from './context-count-anchor.mjs'

const CONFIDENCE = Object.freeze({ provider_count: 'provider_mapped', tokenizer: 'calibrated_estimate',
  anchored: 'calibrated_estimate', estimate: 'rough_estimate' })
// A provider count is mapped only where the provider documents it as the exact
// input of the same request; a counter documented as an estimate is calibrated.
export function countSourceConfidence(countSource = '', exactness = '') {
  if (countSource === 'provider_count') return exactness === 'exact' ? 'provider_mapped' : 'calibrated_estimate'
  return CONFIDENCE[countSource] || 'rough_estimate'
}

// The request context a count prepares with: the turn's identity and its Turn
// State, as the dispatch sends them, without a response chain (a count is of
// the whole conversation, which a chained request also holds).
export function countRequestContext({ threadId = '', turnId = '', turnState = '', turnStateChangeKey = '', turnStateEpoch = '' } = {}) {
  return { ...(threadId ? { threadId } : {}), ...(turnId ? { turnId } : {}), ...(turnState ? { turnState } : {}),
    ...(turnStateChangeKey ? { turnStateChangeKey } : {}), ...(threadId && turnId ? { turnStateEpoch: String(turnStateEpoch || '') } : (turnStateEpoch ? { turnStateEpoch } : {})) }
}

// The dispatch measurement of an envelope that has not been sent: prepared by
// the route's adapter and measured exactly as a dispatch is. Placing the Turn
// State reads the turn's copies without recording them.
export function measurePendingDispatch(messages = [], tools = {}, { providerId = '', model = '', authMethod = 'api_key',
  threadId = '', providerRuntimeSettings = null, requestContext = null } = {}) {
  try {
    const prepared = prepareDispatchRequest({ providerId, model, messages, tools, providerRuntimeSettings, authMethod,
      requestContext: requestContext || {} })
    if (!prepared) return null
    return measureDispatchEnvelope({ messages: prepared.messages, tools: prepared.tools, prepared: true, providerId,
      model: prepared.model, authMethod, threadId })
  } catch {
    return null
  }
}

// The count of the request this envelope would send: measured plus what
// changed since, when this route has a measurement since the last checkpoint
// (see context-count-anchor), else the estimate of the prepared request.
// estimateTokens is always that estimate, for gates that compare estimates.
export function countEnvelopeLayered({ messages = [], tools = {}, route = {}, anchor = null } = {}) {
  const { providerId = '', model = '' } = route
  const current = providerId ? measurePendingDispatch(messages, tools, route) : null
  const estimateTokens = current?.inputTokens > 0 ? current.inputTokens : countContextEnvelope(messages, tools, { providerId, model })
  const result = { tokens: estimateTokens, countSource: 'estimate', estimateTokens }
  if (!anchor) return result
  const anchored = current ? anchoredEnvelopeCount({ anchor, current }) : { tokens: null, reason: 'projection_unavailable' }
  if (anchored.tokens) return { ...result, tokens: anchored.tokens, countSource: anchored.countSource, countAnchor: anchored.anchor }
  return { ...result, anchorFallbackReason: anchored.reason }
}

// A compacted request extends no measured one. It is counted on the before request's measured
// scale: its estimate times the measured before count over that request's estimate. The raw
// estimate alone read a /compact on DeepSeek as growth (15,790 -> 17,769) while the provider's
// input fell from 17,167 to 15,148. A delta (before plus the estimated change) would carry the
// estimator's skew on all the removed history instead.
export function afterOnMeasuredScale(before = null, count = null) {
  if (!before || before.countSource === 'estimate' || !(before.estimateTokens > 0) || !(before.tokens > 0)) return count
  if (!(count?.estimateTokens > 0)) return count
  const scale = before.tokens / before.estimateTokens
  return { ...count, tokens: Math.max(1, Math.round(count.estimateTokens * scale)), countSource: 'anchored',
    countAnchor: { match: 'compaction_scale', providerTokens: before.tokens, measuredEstimateTokens: before.estimateTokens,
      estimateTokens: count.estimateTokens } }
}
