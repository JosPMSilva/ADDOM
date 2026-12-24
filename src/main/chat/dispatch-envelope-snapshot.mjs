import { randomUUID } from 'node:crypto'
import { contextHash, countContextEnvelope } from './continuity/context-assembly.mjs'
import { projectContextEnvelope } from './context-envelope-projection.mjs'
import { contextTokenBreakdown } from './continuity/context-token-breakdown.mjs'
import { MANIFEST_VERSION, manifestBodyHash, manifestEntry } from './dispatch-manifest-store.mjs'
import { resolveReasoningReplayTarget } from '../api-clients/provider-model-transform.mjs'

export function measureDispatchEnvelope({ messages = [], tools = {}, providerId = '', model = '', authMethod = 'api_key',
  threadId = '', turnId = '', round = 0, ownerKind = 'chat', providerOwned = false, prepared = false,
  inputLimitTokens = 0, outputReserveTokens = 0 } = {}) {
  const { contextMarkers, ...projected } = projectContextEnvelope(messages, tools, { providerId, model, prepared,
    includeContextMarkers: !providerOwned })
  const requestInputTokens = countContextEnvelope(projected.messages, projected.tools)
  const breakdown = providerOwned ? null : contextTokenBreakdown(
    projected.messages.map((row, index) => ({ ...row, ...contextMarkers[index] })), projected.tools,
    (rows, definitions) => countContextEnvelope(rows.map(row => {
      const wire = { ...row }
      delete wire.addomContext; delete wire.addomHistory
      return wire
    }), definitions),
    requestInputTokens)
  const reasoningReplay = resolveReasoningReplayTarget({ providerId, modelId: model })
  const manifest = messages.map((message, index) => manifestEntry(message, projected.messages[index], { reasoningReplay }))
  const checkpoint = messages.find(message => message.addomContext?.kind === 'checkpoint_summary' && message.addomContext.checkpointId)?.addomContext
  const selection = checkpoint ? { status: 'active', checkpointId: checkpoint.checkpointId, throughEventId: checkpoint.throughEventId }
    : messages.findLast(message => message.addomHistory?.checkpointSelection)?.addomHistory.checkpointSelection
  return { version: 1, requestId: randomUUID(), startedAt: Date.now(), providerId, model, authMethod,
    ownerId: threadId, ownerKind, turnId, round, usagePlane: ownerKind === 'agent' ? 'worker_context' : 'thread_context',
    ...(selection && !providerOwned ? { checkpointSelection: selection } : {}),
    scope: providerOwned ? 'provider_owned' : 'full_request', inputTokens: providerOwned ? null : requestInputTokens,
    ...(breakdown ? { breakdown } : {}),
    requestInputTokens, inputLimitTokens, outputReserveTokens, precision: 'estimated', method: 'dispatch_envelope_v1',
    envelopeHash: contextHash(projected), messageCount: projected.messages.length, toolCount: Object.keys(projected.tools).length,
    toolsHash: manifestBodyHash(projected.tools), manifestVersion: MANIFEST_VERSION, manifest }
}

const tally = (rows, key) => rows.reduce((counts, row) => counts.set(key(row), (counts.get(key(row)) || 0) + 1), new Map())
const take = (counts, key) => {
  const left = counts.get(key) || 0
  if (left) counts.set(key, left - 1)
  return left > 0
}

export function contextReductionBetween(previous, current) {
  if (current.scope !== 'full_request') return null
  if (!previous || previous.scope !== 'full_request' || previous.ownerId !== current.ownerId) return null
  if (previous.envelopeHash === current.envelopeHash) return null
  // Multisets: an evidence row and its reply share one identity, and each counts.
  const retained = tally(current.manifest, row => row.identity)
  const omitted = previous.manifest.filter(row => !take(retained, row.identity))
  if (!omitted.length && current.inputTokens >= previous.inputTokens) return null
  return { version: 1, id: contextHash([previous.envelopeHash, current.envelopeHash]), ownerId: current.ownerId,
    reason: current.manifest.some(row => row.contextKind === 'checkpoint_summary') ? 'checkpoint'
      : previous.turnId !== current.turnId ? 'turn_boundary_selection' : 'dispatch_projection',
    beforeTokens: previous.inputTokens, afterTokens: current.inputTokens,
    beforeEnvelopeHash: previous.envelopeHash, afterEnvelopeHash: current.envelopeHash,
    omittedSourceIds: [...new Set(omitted.map(row => row.sourceId).filter(Boolean))], omittedMessages: omitted.length }
}
