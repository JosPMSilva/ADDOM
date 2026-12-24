import { getDb } from '../memory/db.mjs'
import { mapEventRow } from '../workspace/workspace-store-utils.mjs'
import { readRecordedSource } from './continuity/recorded-source-store.mjs'
import { modelToolEvidence, validToolCapture } from './tool-message-capture.mjs'
import { capturedToolMessage, nativeHistoryError } from './native-tool-capture.mjs'
import {
  APPLICATION_NOTICE_KIND,
  formatTurnUserMessagePartsForModel,
  isCheckpointRow,
  isTurnUserMessageContent,
  summarizeTurnMessageAttachments,
} from '../../common/chat/turn-user-message.mjs'
import { SQL_HEAD_THROUGH_EVENT } from './continuity/checkpoint-store.mjs'
import { projectContextUpdateRow } from './project-context.mjs'
export { modelToolEvidence } from './tool-message-capture.mjs'

const MAX_SNAPSHOT_CHARS = 250_000
const MAX_EVIDENCE_CHARS = 12_000

export function snapshotModelToolMessage(message, options = {}) {
  const evidence = modelToolEvidence(message, options)
  if (evidence) delete evidence.native
  return evidence && JSON.stringify(evidence).length <= MAX_SNAPSHOT_CHARS ? evidence : null
}

function nativeSnapshot(event, options) {
  if (options.evidenceOnly) return null
  const evidence = event.meta?.contextEvidence
  if (evidence?.native && !validToolCapture(evidence)) throw nativeHistoryError('native_tool_capture_invalid')
  if (evidence?.version === 1) {
    if (validToolCapture(evidence)) return capturedToolMessage(evidence)
  }
  const snapshot = event.meta?.modelHistorySnapshot
  if (snapshot?.version !== 1 || options.providerId !== 'openai' || !options.model) return null
  if (snapshot.providerId !== options.providerId || snapshot.model !== options.model) return null
  // Saved data is checked again here, since older rows may hold cut metadata.
  const validated = snapshotModelToolMessage(snapshot.message, options)
  return validated?.messageHash === snapshot.messageHash ? validated.message : null
}

function evidenceMessage(event, historyMeta, evidenceId) {
  const input = event.meta?.toolInput
  const text = String(event.content || event.meta?.resultPreview || '').trim()
  if (!text) return null
  const excerpt = text.slice(0, MAX_EVIDENCE_CHARS)
  return {
    role: 'assistant',
    content: `Recorded tool evidence (${String(event.meta?.toolName || 'action')}; stored display text, not a reconstructed tool call):\n`
      + (input && Object.keys(input).length ? `Recorded inputs (may be shortened): ${JSON.stringify(input).slice(0, 2000)}\n` : '')
      + excerpt + (text.length > excerpt.length ? '\n[Stored result excerpt truncated.]' : ''),
    addomHistory: { ...eventHistoryMeta(historyMeta, event), toolEvidenceIds: [evidenceId] },
  }
}

// The final answer supplies turn metadata, never a tool batch's source identity.
// Old captures without an event ID stay anonymous instead of impersonating it.
// A failed turn's only row may be its execution note; restored calls are
// authored rows, not notes, or assembly would place the batch a second time.
function eventHistoryMeta(historyMeta, event) {
  const meta = { ...historyMeta }
  delete meta.sourceEventId
  delete meta.contextKind
  delete meta.contextNotes
  delete meta.executionNote
  const sourceEventId = Number(event.eventId)
  if (Number.isSafeInteger(sourceEventId) && sourceEventId > 0) meta.sourceEventId = sourceEventId
  return meta
}

function midTurnMessageRow(event, historyMeta, existingMidTurnIds, existingMidTurnTexts) {
  const text = String(event.content || '').trim()
  const attachmentParts = Array.isArray(event.meta?.userContentParts) ? event.meta.userContentParts.filter(Boolean) : []
  if (!text && attachmentParts.length === 0) return null
  const sourceId = Number(event.eventId)
  const turnId = String(historyMeta?.turnId || event.meta?.turnId || event.turnId || '').trim()
  const attachmentSig = attachmentParts.map((part) => String(part?.attachmentId || part?.filename || part?.fileName || part?.mediaType || '')).join(',')
  const textKey = turnId ? `${turnId}:${text}:${attachmentSig}` : ''
  if ((Number.isSafeInteger(sourceId) && sourceId > 0 && existingMidTurnIds.has(sourceId))
    || (textKey && existingMidTurnTexts.has(textKey))) return null
  if (Number.isSafeInteger(sourceId) && sourceId > 0) existingMidTurnIds.add(sourceId)
  if (textKey) existingMidTurnTexts.add(textKey)
  return {
    role: 'user',
    content: formatTurnUserMessagePartsForModel(text, attachmentParts),
    addomHistory: {
      ...eventHistoryMeta(historyMeta || {}, event),
      ...(turnId ? { turnId } : {}),
      requestContent: text || summarizeTurnMessageAttachments(attachmentParts),
      ...(attachmentParts.length > 0 ? { userContentParts: attachmentParts } : {}),
    },
  }
}

function backgroundNoticeRow(event, historyMeta, existingBackgroundJobIds, existingNoticeKeys) {
  const content = String(event.content || '')
  if (!content) return null
  const turnId = String(historyMeta?.turnId || event.meta?.turnId || event.turnId || '').trim()
  const backgroundJobIds = Array.isArray(event.meta?.backgroundJobIds)
    ? event.meta.backgroundJobIds.map((id) => String(id || '').trim()).filter(Boolean)
    : []
  const contentKey = `${turnId}:${content}`
  if (existingNoticeKeys.has(contentKey)) return null
  if (backgroundJobIds.length > 0 && backgroundJobIds.every((id) => existingBackgroundJobIds.has(id))) return null
  existingNoticeKeys.add(contentKey)
  for (const id of backgroundJobIds) existingBackgroundJobIds.add(id)
  // Keep addomHistory identical to live drainBackgroundJobNoticesIntoHistory (no sourceEventId)
  // so later compaction deduplicates it against the recorded background_job_ended event.
  return {
    role: 'user',
    content,
    addomHistory: {
      kind: APPLICATION_NOTICE_KIND,
      ...(backgroundJobIds.length > 0 ? { backgroundJobIds } : {}),
      ...(turnId ? { turnId } : {}),
    },
  }
}

function restoreTurnTools(events, historyMeta, options, existingCalls, existingResults, existingEvidence, existingMidTurnIds, existingMidTurnTexts, existingBackgroundJobIds, existingNoticeKeys) {
  const results = new Map()
  for (const event of events) {
    if (event.kind !== 'tool_result') continue
    const message = nativeSnapshot(event, options)
    for (const part of message?.content || []) {
      if (part.type === 'tool-result' && part.toolCallId && !results.has(part.toolCallId)) results.set(part.toolCallId, { part, event })
    }
  }
  const restored = []
  const replayedEvents = new Set()
  for (const event of events) {
    if (event.kind === 'midturn_user_message') {
      const row = midTurnMessageRow(event, historyMeta, existingMidTurnIds, existingMidTurnTexts)
      if (row) restored.push(row)
      continue
    }
    if (event.kind === 'command_result') {
      // A /pipeline, /review or /council result: the notice the root model read before it answered.
      const content = String(event.content || '')
      const turnId = String(historyMeta?.turnId || event.turnId || '').trim()
      const key = `${turnId}:${content}`
      if (content && !existingNoticeKeys.has(key)) {
        existingNoticeKeys.add(key)
        restored.push({ role: 'user', content, addomHistory: { kind: APPLICATION_NOTICE_KIND, turnId, sourceEventId: event.eventId } })
      }
      continue
    }
    if (event.kind === 'project_context_update') {
      // A change to the user's instruction files, sent as a notice; one row per recorded event.
      const eventId = Number(event.eventId)
      if (Number.isSafeInteger(eventId) && eventId > 0 && !existingNoticeKeys.has(`event:${eventId}`)) {
        existingNoticeKeys.add(`event:${eventId}`)
        restored.push(projectContextUpdateRow({ content: String(event.content || ''), projectContext: event.meta?.projectContext,
          turnId: String(historyMeta?.turnId || event.turnId || '').trim(), sourceEventId: eventId }))
      }
      continue
    }
    if (event.kind === 'background_job_notice_delivered') {
      const row = backgroundNoticeRow(event, historyMeta, existingBackgroundJobIds, existingNoticeKeys)
      if (row) restored.push(row)
      continue
    }
    if (event.kind !== 'tool_pending') continue
    const message = nativeSnapshot(event, options)
    const batchIds = new Set()
    const calls = (message?.content || []).filter(part => {
      if (part.type !== 'tool-call' || !part.toolCallId || batchIds.has(part.toolCallId)
        || results.get(part.toolCallId)?.part.toolName !== part.toolName || existingCalls.has(part.toolCallId) || existingResults.has(part.toolCallId)) return false
      batchIds.add(part.toolCallId)
      return true
    })
    if (!calls.length) continue
    const selectedCalls = new Set(calls)
    restored.push({ ...message, content: message.content.filter(part => part.type === 'text' || selectedCalls.has(part)),
      addomHistory: eventHistoryMeta(historyMeta, event) })
    restored.push(...calls.map(part => {
      const result = results.get(part.toolCallId)
      const evidenceId = String(result.event.meta?.stepId || result.event.eventId || events.indexOf(result.event))
      return { role: 'tool', content: [result.part], addomHistory: {
        ...eventHistoryMeta(historyMeta, result.event), toolEvidenceIds: [evidenceId] } }
    }))
    for (const call of calls) {
      existingCalls.add(call.toolCallId)
      existingResults.add(call.toolCallId)
      replayedEvents.add(results.get(call.toolCallId).event)
    }
  }
  for (const event of events) {
    if (event.kind !== 'tool_result' || replayedEvents.has(event)) continue
    const snapshot = nativeSnapshot(event, options)
    if (snapshot?.content.some(part => existingResults.has(part.toolCallId))) continue
    const evidenceId = String(event.meta?.stepId || event.eventId || events.indexOf(event))
    const evidenceKey = `${historyMeta.turnId}:${evidenceId}`
    if (existingEvidence.has(evidenceKey)) continue
    const message = evidenceMessage(event, historyMeta, evidenceId)
    if (message) { restored.push(message); existingEvidence.add(evidenceKey) }
  }
  return restored
}

export function applyPersistedToolHistory(history = [], events = [], rawOptions = {}) {
  const options = {
    providerId: String(rawOptions.providerId || '').trim().toLowerCase(),
    model: String(rawOptions.model || '').trim(), authMethod: String(rawOptions.authMethod || '').trim().toLowerCase(),
  }
  const byTurn = new Map()
  for (const event of events) {
    const turnId = String(event.meta?.turnId || event.turnId || '').trim()
    if (!turnId) continue
    if (!byTurn.has(turnId)) byTurn.set(turnId, [])
    byTurn.get(turnId).push(event)
  }
  const restored = [], insertedTurns = new Set(), selectedTurns = submittedToolTurns(history, rawOptions.activeTurnId)
  const currentTurnId = resolveCurrentTurnId(history, rawOptions.activeTurnId)
  const turnOrder = new Map(rawOptions.turnStartEventIds instanceof Map ? rawOptions.turnStartEventIds : [])
  const quietTurnIds = rawOptions.quietTurnIds instanceof Set ? rawOptions.quietTurnIds : new Set()
  // Drop unanchored renderer copies of notices that will replay chronologically inside their
  // turn's tool stream, while keeping already-replayed rows and between-turn idle notices intact.
  const deliveredJobTurnById = new Map()
  for (const [turnId, turnEvents] of byTurn.entries()) {
    if (!turnId || turnId === currentTurnId || (!selectedTurns.has(turnId) && !quietTurnIds.has(turnId))) continue
    for (const event of turnEvents) {
      if (event.kind !== 'background_job_notice_delivered') continue
      for (const id of event.meta?.backgroundJobIds || []) {
        const normalized = String(id || '').trim()
        if (normalized && !deliveredJobTurnById.has(normalized)) deliveredJobTurnById.set(normalized, turnId)
      }
    }
  }
  const sourceHistory = deliveredJobTurnById.size === 0 ? history : history.filter((message) => {
    if (message?.addomHistory?.kind !== APPLICATION_NOTICE_KIND) return true
    const ids = Array.isArray(message.addomHistory?.backgroundJobIds)
      ? message.addomHistory.backgroundJobIds.map((id) => String(id || '').trim()).filter(Boolean)
      : []
    if (ids.length === 0) return true
    const messageTurnId = String(message.addomHistory?.turnId || '').trim()
    return !ids.every((id) => {
      const owner = deliveredJobTurnById.get(id)
      return Boolean(owner && messageTurnId !== owner)
    })
  })
  const existingCalls = new Set(), existingResults = new Set(), existingEvidence = new Set()
  const existingMidTurnIds = new Set(), existingMidTurnTexts = new Set()
  const existingBackgroundJobIds = new Set(), existingNoticeKeys = new Set()
  for (const message of sourceHistory) {
    for (const part of [...(Array.isArray(message.content) ? message.content : []), ...(Array.isArray(message.providerHistoryParts) ? message.providerHistoryParts : [])]) {
      if (part?.type === 'tool-call') existingCalls.add(part.toolCallId)
      if (part?.type === 'tool-result') existingResults.add(part.toolCallId)
    }
    for (const id of message.addomHistory?.toolEvidenceIds || []) existingEvidence.add(`${message.addomHistory.turnId}:${id}`)
    if (message.role === 'user' && isTurnUserMessageContent(message.content)) {
      if (Number.isSafeInteger(message.addomHistory?.sourceEventId) && message.addomHistory.sourceEventId > 0) {
        existingMidTurnIds.add(message.addomHistory.sourceEventId)
      }
      const rawText = String(message.addomHistory?.requestContent || '').trim()
      if (rawText && message.addomHistory?.turnId) existingMidTurnTexts.add(`${message.addomHistory.turnId}:${rawText}`)
    }
    if (message.addomHistory?.kind === APPLICATION_NOTICE_KIND) {
      for (const id of message.addomHistory.backgroundJobIds || []) {
        const normalized = String(id || '').trim()
        if (normalized) existingBackgroundJobIds.add(normalized)
      }
      // A recorded instruction-file notice is matched by its event, not its text: the same text can be sent twice.
      if (message.addomHistory.projectContext && Number(message.addomHistory.sourceEventId) > 0) {
        existingNoticeKeys.add(`event:${Number(message.addomHistory.sourceEventId)}`)
      }
      const noticeTurnId = String(message.addomHistory?.turnId || '').trim()
      if (noticeTurnId && typeof message.content === 'string' && message.content) {
        existingNoticeKeys.add(`${noticeTurnId}:${message.content}`)
      }
    }
  }
  let previousMeta = null
  for (const message of sourceHistory) {
    const turnId = message.addomHistory?.turnId
    if (previousMeta?.turnId && previousMeta.turnId !== turnId && selectedTurns.has(previousMeta.turnId)
      && !insertedTurns.has(previousMeta.turnId)) {
      restored.push(...restoreTurnTools(byTurn.get(previousMeta.turnId) || [], previousMeta, options, existingCalls, existingResults, existingEvidence, existingMidTurnIds, existingMidTurnTexts, existingBackgroundJobIds, existingNoticeKeys))
      insertedTurns.add(previousMeta.turnId)
    }
    if (message.role === 'assistant' && turnId && !insertedTurns.has(turnId)
      && !message.addomHistory.toolEvidenceIds && !(Array.isArray(message.content) && message.content.some(part => part.type === 'tool-call'))) {
      restored.push(...restoreTurnTools(byTurn.get(turnId) || [], message.addomHistory, options, existingCalls, existingResults, existingEvidence, existingMidTurnIds, existingMidTurnTexts, existingBackgroundJobIds, existingNoticeKeys))
      insertedTurns.add(turnId)
    }
    const sourceId = message.addomHistory?.sourceEventId
    const final = message.role === 'assistant' && Number.isSafeInteger(sourceId) && sourceId > 0
      ? (byTurn.get(turnId) || []).find(event => event.kind === 'assistant_message'
        && event.eventId === sourceId && event.meta?.assistantNativeCapture) : null
    restored.push(final ? { ...message, ...capturedToolMessage(final.meta.assistantNativeCapture), addomHistory: message.addomHistory } : message)
    previousMeta = message.addomHistory
  }
  const orderOf = (message) => {
    const turnId = String(message?.addomHistory?.turnId || '').trim()
    if (currentTurnId && turnId === currentTurnId) return Infinity
    if (turnId && turnOrder.has(turnId)) return turnOrder.get(turnId)
    const sourceId = Number(message?.addomHistory?.sourceEventId)
    if (Number.isSafeInteger(sourceId) && sourceId > 0) return sourceId
    return 0
  }
  const quietTurns = [...byTurn.entries()]
    .filter(([turnId]) => turnId && turnId !== currentTurnId && !insertedTurns.has(turnId))
    .map(([turnId, turnEvents]) => ({
      turnId,
      turnEvents: quietTurnIds.has(turnId) ? turnEvents : turnEvents.filter((event) => event.kind === 'midturn_user_message'),
      firstEventId: turnEvents.reduce((min, event) => {
        const id = Number(event.eventId)
        return Number.isSafeInteger(id) && id > 0 ? Math.min(min, id) : min
      }, Infinity),
    }))
    .filter(({ turnEvents }) => turnEvents.length > 0)
    .sort((left, right) => left.firstEventId - right.firstEventId)
  for (const { turnId, turnEvents, firstEventId } of quietTurns) {
    const quietRows = restoreTurnTools(turnEvents, { turnId }, options, existingCalls, existingResults, existingEvidence, existingMidTurnIds, existingMidTurnTexts, existingBackgroundJobIds, existingNoticeKeys)
    if (!quietRows.length) continue
    let insertion = Number.isFinite(firstEventId) ? restored.findIndex((message) => orderOf(message) > firstEventId) : -1
    if (insertion < 0) {
      const trailing = restored.at(-1)
      const trailingIsUnsavedUser = trailing?.role === 'user' && !isCheckpointRow(trailing)
        && !(Number.isSafeInteger(trailing.addomHistory?.sourceEventId) && trailing.addomHistory.sourceEventId > 0)
        && !turnOrder.has(String(trailing.addomHistory?.turnId || '').trim())
      insertion = trailingIsUnsavedUser ? restored.length - 1 : restored.length
    }
    restored.splice(insertion, 0, ...quietRows)
    if (Number.isFinite(firstEventId)) turnOrder.set(turnId, firstEventId)
    insertedTurns.add(turnId)
  }
  return restored
}

function resolveCurrentTurnId(history, activeTurnId = '') {
  const explicit = String(activeTurnId || '').trim()
  if (explicit) return explicit
  const last = history.at(-1)
  return last?.role === 'user' && !isCheckpointRow(last) ? String(last.addomHistory?.turnId || '').trim() : ''
}

function submittedToolTurns(history, activeTurnId = '') {
  const current = resolveCurrentTurnId(history, activeTurnId)
  return new Set(history.filter(message => message.role === 'assistant' || message.addomHistory?.turnId !== current)
    .map(message => message.addomHistory?.turnId).filter(Boolean))
}

export function restorePersistedToolHistory(threadId = '', history = [], options = {}) {
  const turnIds = [...submittedToolTurns(history, options.activeTurnId)]
  if (!threadId || !history.length) return history
  const db = getDb()
  const rows = db.prepare(`
    SELECT e.*,s.event_id capture_event_id FROM chat_events e LEFT JOIN continuity_event_sources s
      ON s.thread_id=e.thread_id AND s.event_id=e.event_id
    WHERE e.thread_id = ? AND e.turn_id IN (${turnIds.length ? turnIds.map(() => '?').join(',') : 'NULL'})
      AND e.kind IN ('tool_pending','tool_result','midturn_user_message','background_job_notice_delivered','command_result','project_context_update','assistant_message','assistant_final')
    ORDER BY e.event_id ASC
  `).all(threadId, ...turnIds)
  // Quiet plan-lifecycle turns omit both user and assistant history rows, so
  // their tool steps and mid-turn steering are read directly from the thread
  // and placed chronologically to preserve the prompt-cache prefix.
  const currentTurnId = resolveCurrentTurnId(history, options.activeTurnId)
  const excludedTurns = [...new Set([...turnIds, ...(currentTurnId ? [currentTurnId] : [])])]
  const quietRows = db.prepare(`
    SELECT e.*,s.event_id capture_event_id FROM chat_events e LEFT JOIN continuity_event_sources s
      ON s.thread_id=e.thread_id AND s.event_id=e.event_id
    WHERE e.thread_id = ? AND e.event_id > ${SQL_HEAD_THROUGH_EVENT}
      ${excludedTurns.length ? `AND e.turn_id NOT IN (${excludedTurns.map(() => '?').join(',')})` : ''}
      AND (
        e.kind = 'midturn_user_message'
        OR (
          COALESCE(e.turn_id, '') <> ''
          AND e.kind IN ('tool_pending', 'tool_result', 'background_job_notice_delivered', 'project_context_update')
          AND EXISTS (
            SELECT 1 FROM chat_events u
            WHERE u.thread_id = e.thread_id AND u.turn_id = e.turn_id
              AND u.kind = 'user_action' AND trim(COALESCE(u.content, '')) = ''
          )
          AND NOT EXISTS (
            SELECT 1 FROM chat_events r
            WHERE r.thread_id = e.thread_id AND r.turn_id = e.turn_id
              AND (
                r.kind IN ('user_message', 'assistant_message', 'assistant_final')
                OR (r.kind = 'user_action' AND trim(COALESCE(r.content, '')) <> '')
              )
          )
        )
      )
    ORDER BY e.event_id ASC
  `).all(threadId, threadId, ...excludedTurns)
  rows.push(...quietRows)
  if (!rows.length) return history
  const turnStartEventIds = new Map()
  if (quietRows.length && turnIds.length) {
    for (const row of db.prepare(`
      SELECT turn_id, MIN(event_id) AS first_event_id FROM chat_events
      WHERE thread_id = ? AND turn_id IN (${turnIds.map(() => '?').join(',')})
      GROUP BY turn_id
    `).all(threadId, ...turnIds)) {
      if (row.turn_id && Number.isSafeInteger(row.first_event_id) && row.first_event_id > 0) {
        turnStartEventIds.set(String(row.turn_id), row.first_event_id)
      }
    }
  }
  const quietTurnIds = new Set(quietRows.map((row) => String(row.turn_id || '').trim()).filter(Boolean))
  return applyPersistedToolHistory(history, rows.map(row => row.capture_event_id
    ? readRecordedSource({ threadId, eventId: row.capture_event_id, db }) : mapEventRow(row)),
  { ...options, turnStartEventIds, quietTurnIds })
}
