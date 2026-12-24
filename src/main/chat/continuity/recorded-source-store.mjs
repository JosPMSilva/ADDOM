import crypto from 'node:crypto'
import { isBrowserRuntimeContextEvent } from '../../../common/browser-action-evidence.mjs'
import { getDb } from '../../memory/db.mjs'
import { mapEventRow } from '../../workspace/workspace-store-utils.mjs'
import { recordedEventFacts } from './recorded-event-facts.mjs'
import { validToolCapture } from '../tool-message-capture.mjs'
import { validateToolCapture } from './context-source-kinds.mjs'
import { originalToolResult } from '../tool-result-original.mjs'
import { archiveAvailabilityGaps } from './archived-source-availability.mjs'
import { cachedContextRead, contextReadRevision } from './context-read-cache.mjs'
import { contextOwner, contextSourceWatermark } from './context-owner-store.mjs'

const hash = text => crypto.createHash('sha256').update(text).digest('hex')
const sourceHashes = new WeakMap()
export const recordedSourceHash = source => sourceHashes.get(source) || hash(JSON.stringify(source))
function verifiedSource(row) {
  if (hash(row.source_json) !== row.source_hash) throw new Error('Continuity source checksum mismatch')
  const source = JSON.parse(row.source_json)
  sourceHashes.set(source, row.source_hash)
  return source
}

export function readRecordedSource({ threadId, eventId, db = getDb() }) {
  return cachedContextRead(db, threadId, ['source', eventId], contextReadRevision(db, threadId).mutations, () => {
    const row = db.prepare('SELECT source_json,source_hash FROM continuity_event_sources WHERE thread_id=? AND event_id=?').get(threadId, eventId)
    if (!row) throw Object.assign(new Error('Context record not found in this thread'), { code: 'context_record_not_found' })
    return verifiedSource(row)
  })
}

function sourceWatermark(db, threadId, throughEventId) {
  const latest = contextSourceWatermark(threadId, db)
  return throughEventId == null ? latest : Math.min(latest, Math.max(0, Number(throughEventId) || 0))
}

function validModelEvidence(value, requireHash = false) {
  return validToolCapture(value, { requireHash })
}

function sourceGaps(event, captured) {
  const gaps = []
  const add = code => gaps.push({ eventId: event.eventId, code })
  if (['tool_result', 'tool_result_late'].includes(event.kind) && (event.meta?.originalToolResult || event.meta?.toolResultBudget?.truncated)) {
    try { originalToolResult(event) } catch { add('original_tool_output_unavailable') }
  }
  if (['tool_result', 'tool_pending'].includes(event.kind)
    && !validModelEvidence(event.meta?.contextEvidence) && !validModelEvidence(event.meta?.modelHistorySnapshot, true)) {
    add('model_visible_evidence_unavailable')
  }
  if (event.meta?.captureProducer && ['tool_pending', 'tool_result', 'tool_result_late'].includes(event.kind)) {
    const defect = validateToolCapture(event)
    if (defect) gaps.push(defect)
  }
  // An import whose provider parts named a local path brought the neutral capture only.
  if ((event.meta?.contextEvidence || event.meta?.assistantNativeCapture)?.nativeOmitted) add('native_evidence_not_portable')
  if (!captured && !event.canonical?.schemaVersion) add('legacy_source_completeness_unverified')
  if (!captured && event.kind === 'context_compacted') add('legacy_summary_unverified')
  if (event.kind === 'tool_result' && event.meta?.toolName === 'git_commit' && event.meta?.isError === false
    && !recordedEventFacts(event).some(f => f.type === 'commit')) add('commit_metadata_unavailable')
  for (const fact of Array.isArray(event.meta?.executionFacts) ? event.meta.executionFacts : []) {
    if (fact?.version === 1 && fact.type === 'evidence_gap' && fact.payload?.code) add(fact.payload.code)
  }
  return gaps
}

// Called inside the event transaction, before display text is pruned. Text and metadata are stored
// whole.
export function recordContinuitySource(db, event, { captured = true } = {}) {
  if (isBrowserRuntimeContextEvent(event)) return
  if (!event?.threadId || !event.eventId) throw new TypeError('Continuity source needs a persisted event identity')
  if (!captured && db.prepare('SELECT 1 FROM continuity_event_sources WHERE thread_id = ? AND event_id = ?')
    .get(event.threadId, event.eventId)) return
  const attachmentArchives = (event.meta?.userContentParts || []).filter(p => p?.attachmentId).map(part => {
    const row = db.prepare('SELECT kind,media_type,file_name,size_bytes,sha256,turn_id FROM chat_attachments WHERE id=? AND thread_id=?').get(part.attachmentId, event.threadId)
    return { kind: row?.kind === 'image' || part.type === 'image' ? 'image' : 'document',
      sourceId: `attachment:${part.attachmentId}`, attachmentId: part.attachmentId,
      mediaType: row?.media_type || part.mediaType || '', description: row?.file_name || part.filename || part.fileName || '', originTurn: row?.turn_id || event.turnId || '',
      sizeBytes: row?.size_bytes ?? null, contentHash: row?.sha256 || null }
  })
  const source = { version: 1, eventId: event.eventId, threadId: event.threadId, turnId: event.turnId,
    kind: event.kind, role: event.role, content: event.content, meta: event.meta || {}, createdAt: event.createdAt,
    lifecycle: event.canonical?.lifecycle || event.lifecycle || '',
    canonicalEventId: event.canonical?.canonicalEventId || '', capturedOriginal: captured,
    ...(attachmentArchives.length ? { attachmentArchives } : {}) }
  const json = JSON.stringify(source)
  db.prepare(`INSERT INTO continuity_event_sources (thread_id, event_id, source_json, source_hash, gaps_json)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(thread_id, event_id) DO UPDATE SET
    source_json = excluded.source_json, source_hash = excluded.source_hash, gaps_json = excluded.gaps_json`)
    .run(event.threadId, event.eventId, json, hash(json), JSON.stringify(sourceGaps(event, captured)))
}

export function backfillContinuitySources({ threadId, throughEventId, db = getDb() }) {
  if (contextOwner(threadId, db)?.kind === 'agent') return
  const indexed = db.prepare('SELECT version,scanned_event_id FROM continuity_source_state WHERE thread_id=?').get(threadId)
  if (indexed?.version >= 3 && indexed.scanned_event_id >= throughEventId) return
  db.transaction(() => {
    const state = db.prepare('SELECT * FROM continuity_source_state WHERE thread_id = ?').get(threadId)
    let cursor = state?.version >= 3 ? state.scanned_event_id : 0
    while (cursor < throughEventId) {
      const rows = db.prepare('SELECT * FROM chat_events WHERE thread_id = ? AND event_id > ? AND event_id <= ? ORDER BY event_id LIMIT 250')
        .all(threadId, cursor, throughEventId)
      if (!rows.length) break
      for (const row of rows) recordContinuitySource(db, mapEventRow(row), { captured: false })
      cursor = rows.at(-1).event_id
    }
    db.prepare(`INSERT INTO continuity_source_state (thread_id, scanned_event_id, version) VALUES (?, ?, 3)
      ON CONFLICT(thread_id) DO UPDATE SET scanned_event_id = MAX(scanned_event_id, excluded.scanned_event_id), version = 3`)
      .run(threadId, throughEventId)
  })()
}

export function readContinuitySources({ threadId, afterEventId = 0, throughEventId = null, limit = 250, db = getDb() } = {}) {
  const watermark = sourceWatermark(db, threadId, throughEventId)
  backfillContinuitySources({ threadId, throughEventId: watermark, db })
  const count = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 250)))
  const page = cachedContextRead(db, threadId, ['page', afterEventId, watermark, count], contextReadRevision(db, threadId).sources, () => {
    const rows = db.prepare(`SELECT * FROM continuity_event_sources WHERE thread_id = ? AND event_id > ? AND event_id <= ? ORDER BY event_id LIMIT ?`)
      .all(threadId, afterEventId, watermark, count + 1)
    const selected = rows.slice(0, count)
    return { sources: selected.map(verifiedSource), gaps: selected.flatMap(row => JSON.parse(row.gaps_json))
      .filter(gap => gap.code !== 'original_tool_output_unavailable'), nextEventId: selected.at(-1)?.event_id || afterEventId,
    hasMore: rows.length > count }
  })
  const { sources } = page, gaps = [...page.gaps]
  // The gap rules also apply to rows captured earlier, without rewriting their JSON, their hash or
  // any checkpoint receipt.
  for (const source of sources) if (['tool_result', 'tool_result_late'].includes(source.kind) && (source.meta?.originalToolResult || source.meta?.toolResultBudget?.truncated)) {
    try { originalToolResult(source) } catch {
      if (!gaps.some(g => g.eventId === source.eventId && g.code === 'original_tool_output_unavailable')) gaps.push({ eventId: source.eventId, code: 'original_tool_output_unavailable' })
    }
  }
  for (const source of sources) gaps.push(...archiveAvailabilityGaps(source, db))
  return { sources, gaps, nextEventId: page.nextEventId, throughEventId: watermark, hasMore: page.hasMore }
}

// Newest first, for the conversation search: the sources before `beforeEventId` (all of them when null).
// Next page: the same call with `beforeEventId` set to `nextBeforeEventId`.
export function readContinuitySourcesNewestFirst({ threadId, beforeEventId = null, limit = 250, db = getDb() } = {}) {
  const watermark = sourceWatermark(db, threadId, null)
  backfillContinuitySources({ threadId, throughEventId: watermark, db })
  const count = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 250)))
  const below = beforeEventId == null ? watermark + 1 : Math.min(watermark + 1, Math.max(0, Number(beforeEventId) || 0))
  return cachedContextRead(db, threadId, ['newest', below, watermark, count], contextReadRevision(db, threadId).sources, () => {
    const rows = db.prepare('SELECT * FROM continuity_event_sources WHERE thread_id = ? AND event_id < ? ORDER BY event_id DESC LIMIT ?')
      .all(threadId, below, count + 1)
    const selected = rows.slice(0, count)
    return { sources: selected.map(verifiedSource), nextBeforeEventId: selected.at(-1)?.event_id ?? below, hasMore: rows.length > count }
  })
}

export function resetRecordedContinuityIndex(db, { project = '', threadIds = [], all = false } = {}) {
  const projectIds = project ? db.prepare(`SELECT t.id FROM chat_threads t
    JOIN workspace_projects p ON p.id = t.project_id WHERE p.path = ?`).all(project).map(row => row.id) : []
  if (all) db.prepare('DELETE FROM continuity_source_state').run()
  else for (const id of new Set([...threadIds, ...projectIds])) db.prepare('DELETE FROM continuity_source_state WHERE thread_id = ?').run(id)
}
