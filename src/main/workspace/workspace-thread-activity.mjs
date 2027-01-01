import { getDb } from '../memory/db.mjs'
import { mapThreadRow, parseMetaJson } from './workspace-store-utils.mjs'

const LIFECYCLE_KINDS = [
  'turn_state',
  'turn_started',
  'turn_completed',
  'turn_cancelled',
  'turn_interrupted',
]

function parsePayloadJson(value = '') {
  try {
    const parsed = JSON.parse(String(value || ''))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function normalizeEvent(source = null) {
  const event = source && typeof source === 'object' ? source : {}
  return {
    eventId: Number(event.eventId || 0) || 0,
    kind: String(event.kind || '').trim().toLowerCase(),
    createdAt: Number(event.createdAt || 0) || 0,
    meta: event.meta && typeof event.meta === 'object' ? event.meta : {},
  }
}

export function normalizePersistedLifecycleEvent(source = null) {
  const event = normalizeEvent(source)
  if (event.kind !== 'turn_state') return event
  const timeline = source?.payload?.timeline && typeof source.payload.timeline === 'object'
    ? source.payload.timeline
    : {}
  return normalizeEvent({
    eventId: event.eventId,
    kind: timeline.kind,
    createdAt: event.createdAt,
    meta: timeline.meta,
  })
}

function terminalActivity(lifecycle, lastViewedAt) {
  const event = normalizePersistedLifecycleEvent(lifecycle)
  const status = String(event.meta.status || '').trim().toLowerCase()
  const unread = event.createdAt > lastViewedAt
  if (event.kind === 'turn_started') {
    return { status: 'active', unread: false, updatedAt: event.createdAt }
  }
  if (event.kind === 'turn_interrupted' || status === 'error' || status === 'failed') {
    return unread
      ? { status: 'failed', unread: true, updatedAt: event.createdAt }
      : { status: 'idle', unread: false, updatedAt: event.createdAt }
  }
  if (event.kind === 'turn_completed') {
    return unread
      ? { status: 'completed', unread: true, updatedAt: event.createdAt }
      : { status: 'idle', unread: false, updatedAt: event.createdAt }
  }
  return { status: 'idle', unread: false, updatedAt: event.createdAt }
}

export function derivePersistedThreadActivity({
  lastViewedAt = 0,
  lifecycle = null,
  latestUserEventId = 0,
  bridgeQuestion = null,
} = {}) {
  const viewedAt = Number(lastViewedAt || 0) || 0
  const lifecycleEvent = normalizePersistedLifecycleEvent(lifecycle)
  const bridgeEvent = normalizeEvent(bridgeQuestion)
  const userEventId = Number(latestUserEventId || 0) || 0
  // The newest turn ended by asking the user something, and they have not answered.
  const ordinaryQuestionPending = (
    lifecycleEvent.eventId > userEventId
    && lifecycleEvent.kind === 'turn_completed'
    && String(lifecycleEvent.meta.stopReason || '').trim().toLowerCase() === 'question_user'
  )
  const bridgeQuestionPending = (
    bridgeEvent.eventId > userEventId
    && bridgeEvent.kind === 'question_user_requested'
  )
  if (ordinaryQuestionPending || bridgeQuestionPending) {
    const updatedAt = Math.max(lifecycleEvent.createdAt, bridgeEvent.createdAt)
    return { status: 'needs_input', unread: true, updatedAt }
  }
  return terminalActivity(lifecycle, viewedAt)
}

function mapPersistedActivityRow(row = {}) {
  return derivePersistedThreadActivity({
    lastViewedAt: row.last_viewed_at,
    lifecycle: {
      eventId: row.latest_lifecycle_event_id,
      kind: row.latest_lifecycle_kind,
      createdAt: row.latest_lifecycle_created_at,
      meta: parseMetaJson(row.latest_lifecycle_meta_json),
      payload: parsePayloadJson(row.latest_lifecycle_payload_json),
    },
    latestUserEventId: row.latest_user_event_id,
    bridgeQuestion: {
      eventId: row.latest_bridge_question_event_id,
      kind: row.latest_bridge_question_kind,
      createdAt: row.latest_bridge_question_created_at,
    },
  })
}

const BRIDGE_QUESTION_KINDS = ['question_user_requested', 'question_user_cleared']

// The newest event of one kind is a single-argument MAX(event_id) over the (kind, thread_id, event_id)
// index, a seek. Several kinds take the larger of those seeks: multi-argument max() is NULL when any
// argument is NULL, hence the COALESCE (sqlite.org/lang_corefunc.html#max_scalar, read 2026-12-02).
// A `kind IN (...) ORDER BY event_id DESC` lookup instead walked every event of the thread when no row
// matched (16 ms each on a 9,600-event thread).
function latestEventIdOfKinds(kinds) {
  const seeks = kinds.map((kind) => `COALESCE((SELECT MAX(event_id) FROM chat_events WHERE kind = '${kind}' AND thread_id = t.id), 0)`)
  return seeks.length === 1 ? seeks[0] : `MAX(${seeks.join(', ')})`
}

export function listWorkspaceThreadsFromDb(db, projectId) {
  if (!db) throw new TypeError('db is required')
  const id = String(projectId ?? '').trim()
  if (!id) return []
  const rows = db.prepare(`
    WITH latest AS (
      SELECT
        t.id AS thread_id,
        -- The newest event by id, a backward seek on (thread_id, event_id); MAX(created_at) read every event.
        (SELECT created_at FROM chat_events WHERE thread_id = t.id ORDER BY event_id DESC LIMIT 1) AS last_event_at,
        (SELECT content FROM chat_events WHERE kind = 'user_message' AND thread_id = t.id AND LENGTH(TRIM(content)) > 0 ORDER BY event_id DESC LIMIT 1) AS latest_user_preview,
        (SELECT content FROM chat_events WHERE kind = 'assistant_final' AND thread_id = t.id AND LENGTH(TRIM(content)) > 0 ORDER BY event_id DESC LIMIT 1) AS latest_assistant_preview,
        ${latestEventIdOfKinds(['user_message'])} AS latest_user_event_id,
        ${latestEventIdOfKinds(LIFECYCLE_KINDS)} AS latest_lifecycle_event_id,
        ${latestEventIdOfKinds(BRIDGE_QUESTION_KINDS)} AS latest_bridge_question_event_id
      FROM chat_threads t
      WHERE t.project_id = ? AND t.archived = 0
    )
    SELECT
      t.*,
      latest.last_event_at,
      latest.latest_user_preview,
      latest.latest_assistant_preview,
      latest.latest_user_event_id,
      latest.latest_lifecycle_event_id,
      lifecycle.kind AS latest_lifecycle_kind,
      lifecycle.created_at AS latest_lifecycle_created_at,
      lifecycle.meta_json AS latest_lifecycle_meta_json,
      lifecycle.payload_json AS latest_lifecycle_payload_json,
      bridge.event_id AS latest_bridge_question_event_id,
      bridge.kind AS latest_bridge_question_kind,
      bridge.created_at AS latest_bridge_question_created_at,
      origins.snapshot_id AS origin_snapshot_id,
      origins.source_conversation_id AS origin_source_conversation_id,
      origins.source_turn_id AS origin_source_turn_id,
      origins.source_sequence AS origin_source_sequence,
      origins.source_role_id AS origin_source_role_id,
      origins.source_project_id AS origin_source_project_id,
      origins.source_thread_id AS origin_source_thread_id,
      origins.source_run_id AS origin_source_run_id,
      origins.source_node_id AS origin_source_node_id,
      origins.provider_provenance_json AS origin_provider_provenance_json,
      snapshots.contract_json AS origin_snapshot_json,
      -- An automation's chat that asks nothing of the user and that they have not written in, also not while it worked.
      CASE WHEN automation_chats.quiet = 1 AND NOT EXISTS (
        SELECT 1 FROM chat_events WHERE thread_id = t.id
          AND (kind = 'midturn_user_message' OR (kind = 'user_message' AND turn_id <> automation_chats.turn_id)))
      THEN 1 ELSE 0 END AS quiet_automation_run,
      CASE WHEN EXISTS (
        SELECT 1 FROM agent_node_conversation_bindings AS bindings
        INNER JOIN agent_conversations AS conversations ON conversations.id = bindings.conversation_id
        WHERE bindings.conversation_id = origins.source_conversation_id
          AND bindings.run_id = origins.source_run_id
          AND bindings.node_id = origins.source_node_id
          AND conversations.project_id = origins.source_project_id
          AND conversations.root_thread_id = origins.source_thread_id
      ) THEN 1 ELSE 0 END AS origin_source_available
    FROM latest
    INNER JOIN chat_threads t ON t.id = latest.thread_id
    LEFT JOIN chat_events AS lifecycle ON lifecycle.event_id = latest.latest_lifecycle_event_id
    LEFT JOIN chat_events AS bridge ON bridge.event_id = latest.latest_bridge_question_event_id
    LEFT JOIN project_thread_origins AS origins ON origins.thread_id = t.id
    LEFT JOIN agent_promotion_snapshots AS snapshots ON snapshots.id = origins.snapshot_id
    LEFT JOIN automation_chats ON automation_chats.thread_id = t.id
    ORDER BY t.updated_at DESC, t.created_at DESC
  `).all(id)
  return rows.map((row) => ({
    ...mapThreadRow(row),
    quietAutomationRun: row.quiet_automation_run === 1,
    persistedActivity: mapPersistedActivityRow(row),
  }))
}

export function listWorkspaceThreads(projectId) {
  return listWorkspaceThreadsFromDb(getDb(), projectId)
}

export function acknowledgeWorkspaceThreadActivity(threadId, acknowledgedAt = Date.now()) {
  const db = getDb()
  const id = String(threadId ?? '').trim()
  if (!id) throw new Error('threadId is required.')
  const at = Math.max(0, Math.round(Number(acknowledgedAt) || Date.now()))
  const result = db.prepare('UPDATE chat_threads SET last_viewed_at = ? WHERE id = ?').run(at, id)
  if (Number(result.changes || 0) === 0) throw new Error('Thread not found.')
  return { ok: true, threadId: id, lastViewedAt: at }
}
