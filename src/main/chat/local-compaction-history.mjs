import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'
import { restorePersistedToolHistory } from './persisted-tool-history.mjs'
function toolBoundaryIds(message) {
  return (Array.isArray(message.content) ? message.content : [])
    .filter(part => ['tool-call', 'tool-result'].includes(part?.type) && part.toolCallId)
    .map(part => [part.toolCallId, part.toolName])
}

// The checkpoint covers the summarized messages and the recent tail it keeps as
// text, so its boundary is the last message of that range.
export function buildLocalHistorySummary(compaction = {}) {
  const last = (compaction.coveredMessages || compaction.removedMessages)?.at(-1)
  const turnId = String(last?.addomHistory?.turnId || '').trim()
  const checkpoint = compaction.history?.find(m => m.addomContext?.kind === 'checkpoint_summary')
  const text = String(checkpoint?.content || '').trim()
  if (!turnId || !text) return null
  const toolCallIds = toolBoundaryIds(last)
  const toolEvidenceIds = last?.addomHistory?.toolEvidenceIds
  return { text, summaryContext: checkpoint.addomContext, boundary: { turnId, role: last.role, phase: String(last.phase || ''),
    ...(toolCallIds.length ? { toolCallIds } : {}),
    ...(toolEvidenceIds?.length ? { toolEvidenceIds } : {}) } }
}

export function applyLocalCompactionHistory(history = [], events = []) {
  const summary = [...events]
    .reverse()
    .find((event) => event.kind === 'context_compacted' && event.meta?.localHistorySummary)?.meta.localHistorySummary
  if (!summary?.text || !summary.boundary?.turnId) return history
  const boundaryIndex = history.findLastIndex(
    (message) =>
      message.addomHistory?.turnId === summary.boundary.turnId &&
      (summary.boundary.toolEvidenceIds?.length
        ? summary.boundary.toolEvidenceIds.every(id => message.addomHistory?.toolEvidenceIds?.includes(id))
        : message.role === summary.boundary.role &&
          String(message.phase || '') === String(summary.boundary.phase || '') &&
          (!summary.boundary.toolCallIds || JSON.stringify(toolBoundaryIds(message)) === JSON.stringify(summary.boundary.toolCallIds))),
  )
  // Isolated commands or already compacted requests may not contain this boundary.
  if (boundaryIndex < 0) return history
  const leadingSystem = history[0]?.role === 'system' ? [history[0]] : []
  return [...leadingSystem, { role: 'user', content: summary.text, ...(summary.summaryContext ? { addomContext: summary.summaryContext } : {}) },
    ...history.slice(boundaryIndex + 1)]
}

// Only the newest local summary is replayed. Checkpoint notices never carry
// one, so they are skipped by id without parsing their payload.
function latestLocalSummaryEvent(threadId, db) {
  const rows = db.prepare(`SELECT * FROM chat_events INDEXED BY idx_chat_events_kind_thread_event_desc
    WHERE kind = 'context_compacted' AND thread_id = ?
      AND (canonical_event_id IS NULL OR canonical_event_id NOT LIKE 'checkpoint:%')
    ORDER BY event_id DESC`).iterate(threadId)
  for (const row of rows) {
    const event = mapEventRow(row)
    if (event.meta?.localHistorySummary) return event
  }
  return null
}

export function restoreLocalCompactionHistory(threadId = '', history = [], { db = getDb() } = {}) {
  if (!threadId) return history
  const latest = latestLocalSummaryEvent(threadId, db)
  const events = latest ? [latest] : []
  const boundary = latest?.meta.localHistorySummary.boundary
  // Native calls are not replayed here. If a summary ends at a saved tool step,
  // labelled evidence still gives it the same boundary.
  const prepared = boundary?.toolEvidenceIds?.length
    ? restorePersistedToolHistory(threadId, history, { evidenceOnly: true }) : history
  return applyLocalCompactionHistory(prepared, events)
}
