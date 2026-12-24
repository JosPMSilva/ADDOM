import { applyDelegationEnvelopeTexts } from '../moa/delegation-summary.mjs'
import { reduceDelegationOutputs } from '../moa/delegation-reducer.mjs'

const DELEGATION_DIRECTIVE_KIND = 'delegation_directive'

// A one-response instruction about a delegation (a preflight repair, a contract already dispatched).
export function delegationDirectiveRow(content = '') {
  return { role: 'system', addomHistory: { kind: DELEGATION_DIRECTIVE_KIND }, content: String(content) }
}

// A tool round means the model has already responded to the directive, so it leaves the history.
export function dropDeliveredDelegationDirectives(history = []) {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index]?.addomHistory?.kind === DELEGATION_DIRECTIVE_KIND) history.splice(index, 1)
  }
}

export function finalizeDelegationResult({
  delegationEnvelope,
  plannerPacket = null,
  orchestratorIntent = '',
  preflightRepairOffered = false,
} = {}) {
  let reducerPacket = null
  if (delegationEnvelope && Array.isArray(delegationEnvelope.agents)) {
    reducerPacket = reduceDelegationOutputs(delegationEnvelope.agents)
    delegationEnvelope.reducer = reducerPacket
  }
  if (delegationEnvelope) {
    delegationEnvelope.orchestratorIntent = String(orchestratorIntent || '').trim()
    delegationEnvelope.preflightRepairOffered = preflightRepairOffered === true
    delegationEnvelope.estimatedTokens = Number(plannerPacket?.estimatedTokens || 0)
    delegationEnvelope.estimatedUsd = Number.isFinite(Number(plannerPacket?.estimatedUsd))
      ? Number(plannerPacket.estimatedUsd)
      : null
    delegationEnvelope.estimateConfidence = String(plannerPacket?.estimateConfidence || 'token_only')
    delegationEnvelope.pricingWarning = String(plannerPacket?.pricingWarning || '')
    delegationEnvelope.actualTokens = Number(delegationEnvelope?.usage?.totalTokens || 0)
    delegationEnvelope.actualUsd = delegationEnvelope?.usage?.costAvailable === true
      ? Number(delegationEnvelope.usage.costUsd || 0)
      : null
    delegationEnvelope.parsedOk = !!reducerPacket?.parsedOk
    delegationEnvelope.dedupeCount = Number(reducerPacket?.dedupeCount || 0)
    delegationEnvelope.recommendationDedupeCount = Number(reducerPacket?.recommendationDedupeCount || 0)
    delegationEnvelope.stagedChangeDedupeCount = Number(reducerPacket?.stagedChangeDedupeCount || 0)
    delegationEnvelope.scorecardDedupeCount = Number(reducerPacket?.scorecardDedupeCount || 0)
    delegationEnvelope.mergedSeverityConflicts = Number(reducerPacket?.mergedSeverityConflicts || 0)
    delegationEnvelope.droppedFindings = Number(reducerPacket?.droppedFindings || 0)
    // The tool text carries the intent rules, so it is built after the intent is known.
    applyDelegationEnvelopeTexts(delegationEnvelope)
  }
  return { delegationEnvelope, reducerPacket }
}
