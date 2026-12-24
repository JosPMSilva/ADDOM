import { managedProviderEventKind } from './agent-managed-runtime-values.mjs'
import { readRegisteredText } from '../../common/chat/canonical-turn-engine.mjs'

const DELTA_PROVIDER_KINDS = new Set(['assistant_delta', 'commentary', 'reasoning'])

function normalizeProviderDeltaPayload(kind, payload) {
  if (!DELTA_PROVIDER_KINDS.has(kind)) return payload
  const source = payload && typeof payload === 'object' ? payload : {}
  // Prefer a field with visible text; otherwise keep a whitespace-only chunk, which is the
  // space or newline between two streamed words. Only an empty chunk is dropped.
  const delta = readRegisteredText(source, { requireNonWhitespace: true }) || readRegisteredText(source)
  if (!delta) return null
  return { ...source, delta }
}

export function createManagedProviderEventAppender({
  draft,
  eventStore,
  repository,
} = {}) {
  if (!draft || !eventStore || !repository) {
    throw new TypeError('Managed provider event appender requires runtime dependencies')
  }

  return function appendProviderEvent(entry, providerEvent) {
    if (String(providerEvent?.kind || '') === 'node_discovered') {
      throw new TypeError(`Adapter ${String(entry?.adapterId || 'unknown')} does not own node discovery`)
    }
    const canonicalKind = managedProviderEventKind(providerEvent.kind)
    if (!canonicalKind) return
    const payload = normalizeProviderDeltaPayload(providerEvent.kind, providerEvent.payload)
    if (payload === null) return
    const scope = repository.getProviderEventScope(entry.runId, entry.nodeId, entry.attemptId)
    eventStore.append(draft(canonicalKind, {
      runId: entry.runId,
      nodeId: entry.nodeId,
      parentNodeId: scope.parentNodeId,
      attemptId: entry.attemptId,
      providerEventId: providerEvent.providerEventId,
      providerCorrelationKey: scope.providerCorrelationKey || `addom-managed:${entry.attemptId}`,
      payload,
      suffix: `provider:${providerEvent.providerEventId}`,
      createdAt: providerEvent.occurredAt,
    }))
  }
}
