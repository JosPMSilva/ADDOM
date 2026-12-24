import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'

export function applyProviderReportedContextLimit(modelContext, events = [], { providerId = '', model = '' } = {}) {
  const matchingEvents = events.filter(
    (event) => event.meta?.providerId === providerId && (event.meta?.model || event.meta?.modelId) === model,
  )
  const event = [...matchingEvents]
    .reverse()
    .find(
      (event) =>
        Number.isSafeInteger(event.meta?.contextLimitError?.limitTokens) &&
        event.meta.contextLimitError.limitTokens > 0,
    )
  if (!event) return modelContext
  const limitTokens = event.meta.contextLimitError.limitTokens
  const errorIndex = matchingEvents.indexOf(event)
  if (
    matchingEvents
      .slice(errorIndex + 1)
      .some((later) => later.kind === 'chat_usage' && Number(later.meta?.providerInputTokens) > limitTokens)
  )
    return modelContext
  const liveTime = Number(modelContext.lastVerified) || Date.parse(modelContext.lastVerified || '')
  const errorTime = Number(event.createdAt) || Date.parse(event.createdAt || '')
  if (modelContext.precision === 'exact' && /live|loaded/.test(modelContext.source || '') && liveTime > errorTime)
    return modelContext
  return {
    ...modelContext,
    limitTokens,
    source: 'provider_reported',
    provenance: 'provider_reported',
    precision: 'exact',
    ...(Number.isFinite(modelContext.maxOutputTokens)
      ? { maxOutputTokens: Math.min(modelContext.maxOutputTokens, Math.max(1, Math.floor(limitTokens * 0.25))) }
      : { maxOutputTokens: Math.max(1, Math.floor(limitTokens * 0.25)) }),
  }
}


export function restoreProviderReportedContextLimit(threadId, modelContext, selection) {
  if (!threadId) return modelContext
  const rows = getDb()
    .prepare(
      `
    SELECT * FROM chat_events WHERE thread_id = ? AND kind IN ('chat_error', 'turn_failure', 'chat_usage') ORDER BY event_id ASC
  `,
    )
    .all(threadId)
  return applyProviderReportedContextLimit(modelContext, rows.map(mapEventRow), selection)
}
