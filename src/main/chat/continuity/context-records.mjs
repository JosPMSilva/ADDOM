import { getDb } from '../../memory/db.mjs'
import { backfillContinuitySources, readRecordedSource } from './recorded-source-store.mjs'
import { contextHash } from './context-assembly.mjs'
import { originalToolResult } from '../tool-result-original.mjs'
import { contextOwner } from './context-owner-store.mjs'

function sourceNumber(sourceId) {
  const text = String(sourceId ?? '')
  if (!/^(?:chat_event:)?[1-9]\d*$/.test(text)) throw new TypeError('Invalid context source id')
  const id = Number(text.replace('chat_event:', ''))
  if (!Number.isSafeInteger(id)) throw new TypeError('Invalid context source id')
  return id
}
export function loadContextSource({ threadId, sourceId, db = getDb() } = {}) {
  const id = sourceNumber(sourceId)
  const thread = contextOwner(threadId, db)
  if (!thread) throw new Error('Context record not found in this thread')
  backfillContinuitySources({ threadId, throughEventId: id, db })
  return readRecordedSource({ threadId, eventId: id, db })
}
export function getContextRecord({ threadId, sourceId, start = 0, end, representation = 'source', resultId = '', db = getDb() } = {}) {
  const source = loadContextSource({ threadId, sourceId, db }), id = source.eventId
  const original = representation === 'tool_output' ? ['tool_result', 'tool_result_late'].includes(source.kind) ? originalToolResult(source, resultId, { db })
    : { text: JSON.stringify({ eventId: source.eventId, turnId: source.turnId, kind: source.kind,
      role: source.role, content: source.content, meta: source.meta }), provenance: 'recorded_event_evidence' } : null
  const text = original ? original.text : typeof source.content === 'string' ? source.content : JSON.stringify(source.content)
  const stop = end == null ? text.length : end
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(stop) || start < 0 || stop < start || start > text.length) throw new RangeError('Invalid context record range')
  const to = Math.min(stop, text.length)
  return { sourceId: `chat_event:${id}`, sourceEventId: id, threadId, turnId: source.turnId, kind: source.kind,
    role: source.role, sourceHash: contextHash(source), representation, provenance: original?.provenance || 'recorded_source', text: text.slice(start, to),
    range: { start, end: to, totalChars: text.length, hasMore: to < text.length, unit: 'utf16' } }
}
