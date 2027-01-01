import { prepared } from './prepared-statements.mjs'
import {
  projectAgentRun,
  projectAgentRunGraph,
} from './agent-run-renderer-projection.mjs'
import { performance } from 'node:perf_hooks'
import { recordAgentRuntimeDiagnostic } from './agent-runtime-diagnostics.mjs'
import { agentToolInputSummary } from '../../common/agents/agent-tool-input-summary.mjs'
import { normalizeAgentToolOutcome } from '../../common/agents/agent-tool-outcome.mjs'
import { normalizeReasoningEventMetadata } from '../../common/chat/reasoning-event-metadata.mjs'

function parseJson(value, fallback = null) {
  try {
    return JSON.parse(String(value || ''))
  } catch {
    return fallback
  }
}

function requiredText(value, field, maxLength = 256) {
  const normalized = String(value || '').trim()
  if (!normalized) throw new TypeError(`${field} is required`)
  if (normalized.length > maxLength) throw new TypeError(`${field} is too long`)
  return normalized
}

function boundedLimit(value, fallback = 50, maximum = 200) {
  const normalized = value == null ? fallback : Number(value)
  if (!Number.isSafeInteger(normalized) || normalized < 1 || normalized > maximum) {
    throw new TypeError(`limit must be an integer between 1 and ${maximum}`)
  }
  return normalized
}

function cursor(value) {
  if (value == null || value === '') return 0
  const normalized = Number(value)
  if (!Number.isSafeInteger(normalized) || normalized < 0) {
    throw new TypeError('cursor must be a non-negative integer')
  }
  return normalized
}

function transcriptItem(segment, { turnId = null, transcriptSequence = 0 } = {}) {
  const payload = segment.payload && typeof segment.payload === 'object' ? segment.payload : {}
  return {
    id: segment.eventId,
    eventId: segment.eventId,
    runId: segment.runId,
    nodeId: segment.nodeId,
    attemptId: segment.attemptId || null,
    turnId: turnId || null,
    kind: segment.kind,
    content: payload.delta ?? payload.output ?? payload.text ?? '',
    toolCallId: payload.toolCallId || null,
    ...(payload.childNodeId ? { childNodeId: payload.childNodeId } : {}),
    ...(payload.targetNodeId ? { targetNodeId: payload.targetNodeId } : {}),
    ...(payload.peerNodeId ? { peerNodeId: payload.peerNodeId } : {}),
    ...(payload.messageId ? { messageId: payload.messageId } : {}),
    ...(payload.clientMessageId ? { clientMessageId: payload.clientMessageId } : {}),
    ...(payload.delivery ? { delivery: payload.delivery } : {}),
    ...(payload.parentAttemptId ? { parentAttemptId: payload.parentAttemptId } : {}),
    ...(payload.spawnRequestId ? { spawnRequestId: payload.spawnRequestId } : {}),
    ...(payload.providerToolCallId ? { providerToolCallId: payload.providerToolCallId } : {}),
    toolName: payload.toolName || null,
    toolClass: payload.toolClass || null,
    // The bounded identity of what a tool acted on (agent-tool-input-summary), never its content.
    toolInput: agentToolInputSummary(payload.toolInput),
    ...(Object.hasOwn(payload, 'toolOutcome') ? { toolOutcome: normalizeAgentToolOutcome(payload.toolOutcome) } : {}),
    ...(payload.phase ? { phase: payload.phase } : {}),
    ...(payload.compactionId ? { compactionId: payload.compactionId } : {}),
    ...(payload.result && typeof payload.result === 'object' ? { result: payload.result } : {}),
    ...(payload.error ? { error: payload.error } : {}),
    status: payload.status || null,
    ...(payload.stopReason ? { stopReason: payload.stopReason } : {}),
    boundary: payload.boundary || null,
    ...normalizeReasoningEventMetadata(payload),
    presentation: payload.presentation || null,
    runSequence: Number(segment.runSequence || 0),
    nodeSequence: Number(segment.nodeSequence || 0),
    createdAt: Number(segment.createdAt || 0),
    transcriptSequence: Number(transcriptSequence || 0),
  }
}

function conversationIdsForRun(db, runId) {
  return Object.fromEntries(prepared(db, `
    SELECT node_id, conversation_id
    FROM agent_node_conversation_bindings
    WHERE run_id = ?
  `).all(runId).map((row) => [row.node_id, row.conversation_id]))
}

export function createAgentRunQueryService({
  db,
  repository,
  diagnostics = null,
  monotonicNow = performance.now.bind(performance),
  warn = console.warn,
}) {
  if (!db || !repository) throw new TypeError('db and repository are required')

  function assertScope(input = {}, { requireRun = false, requireNode = false } = {}) {
    const projectId = requiredText(input.projectId, 'projectId')
    const threadId = requiredText(input.threadId, 'threadId')
    const thread = prepared(db, `
      SELECT id FROM chat_threads WHERE id = ? AND project_id = ?
    `).get(threadId, projectId)
    if (!thread) throw new TypeError('Agent operation is outside the owning project/thread scope')
    const result = { projectId, threadId }
    if (requireRun || input.runId) {
      const runId = requiredText(input.runId, 'runId')
      const run = prepared(db, `
        SELECT id FROM agent_runs WHERE id = ? AND project_id = ? AND thread_id = ?
      `).get(runId, projectId, threadId)
      if (!run) throw new TypeError('Agent run is outside the owning project/thread scope')
      result.runId = runId
    }
    if (requireNode || input.nodeId) {
      const nodeId = requiredText(input.nodeId, 'nodeId')
      const node = prepared(db, `
        SELECT id FROM agent_nodes WHERE id = ? AND run_id = ?
      `).get(nodeId, result.runId)
      if (!node) throw new TypeError('Agent node is outside the owning run scope')
      result.nodeId = nodeId
    }
    return result
  }

  function listRuns(input = {}) {
    const projectId = String(input.projectId || '').trim()
    const threadId = String(input.threadId || '').trim()
    if (!projectId || !threadId) {
      return {
        schemaVersion: 1,
        runs: [],
        hasMore: false,
        nextCursor: null,
      }
    }
    const scope = assertScope(input)
    const limit = boundedLimit(input.limit, 50, 100)
    const offset = cursor(input.cursor)
    const rows = prepared(db, `
      SELECT contract_json
      FROM agent_runs
      WHERE project_id = ? AND thread_id = ?
      ORDER BY updated_at DESC, id ASC
      LIMIT ? OFFSET ?
    `).all(scope.projectId, scope.threadId, limit + 1, offset)
    const runs = rows.slice(0, limit)
      .map((row) => parseJson(row.contract_json))
      .filter(Boolean)
      .map(projectAgentRun)
    return {
      schemaVersion: 1,
      runs,
      hasMore: rows.length > limit,
      nextCursor: rows.length > limit ? offset + limit : null,
    }
  }

  function projectRun(runId) {
    const graph = repository.getRunProjectionGraph(runId)
    if (!graph) throw new TypeError(`Agent run ${runId} was not found`)
    return { graph, projected: projectAgentRunGraph(graph, { conversationIdsByNode: conversationIdsForRun(db, runId) }) }
  }

  // A snapshot read writes nothing. Only a sequence gap, which is an anomaly worth keeping, is still
  // recorded.
  function getRun(input = {}) {
    const startedAt = monotonicNow()
    const scope = assertScope(input, { requireRun: true })
    const { graph, projected } = projectRun(scope.runId)
    if (input.reconciliationReason === 'sequence_gap') {
      recordAgentRuntimeDiagnostic(diagnostics, {
        kind: 'sequence_gap',
        runId: scope.runId,
        nodeId: graph.run.rootNodeId,
        providerClass: 'unknown',
        monotonicAt: startedAt,
        durationMs: Math.max(0, monotonicNow() - startedAt),
        outcome: 'reconciled',
      }, warn)
    }
    return projected
  }

  // A page of the thread's runs as full snapshots, newest first, paged like listRuns: the list
  // plus one get per run in a single call.
  function listRunSnapshots(input = {}) {
    const scope = assertScope(input)
    const limit = boundedLimit(input.limit, 50, 100)
    const offset = cursor(input.cursor)
    const rows = prepared(db, `
      SELECT id FROM agent_runs
      WHERE project_id = ? AND thread_id = ?
      ORDER BY updated_at DESC, id ASC
      LIMIT ? OFFSET ?
    `).all(scope.projectId, scope.threadId, limit + 1, offset)
    return {
      schemaVersion: 1,
      runs: rows.slice(0, limit).map((row) => projectRun(row.id).projected),
      hasMore: rows.length > limit,
      nextCursor: rows.length > limit ? offset + limit : null,
    }
  }

  function getTranscriptPage(input = {}) {
    const startedAt = monotonicNow()
    const scope = assertScope(input, { requireRun: true, requireNode: true })
    const limit = boundedLimit(input.limit)
    const after = cursor(input.cursor)
    const rows = prepared(db, `
      SELECT segment_json, node_sequence
      FROM agent_transcript_segments
      WHERE run_id = ? AND node_id = ? AND node_sequence > ?
      ORDER BY node_sequence ASC
      LIMIT ?
    `).all(scope.runId, scope.nodeId, after, limit + 1)
    const items = rows.slice(0, limit)
      .map((row) => parseJson(row.segment_json))
      .filter(Boolean)
      .map(transcriptItem)
    const page = {
      schemaVersion: 1,
      runId: scope.runId,
      nodeId: scope.nodeId,
      items,
      hasMore: rows.length > limit,
      nextCursor: rows.length > limit ? items.at(-1)?.nodeSequence || null : null,
    }
    recordAgentRuntimeDiagnostic(diagnostics, {
      kind: 'transcript_hydration',
      runId: scope.runId,
      nodeId: scope.nodeId,
      providerClass: 'unknown',
      monotonicAt: startedAt,
      durationMs: Math.max(0, monotonicNow() - startedAt),
      outcome: 'page',
      attributes: { item_count: items.length, has_more: page.hasMore },
    }, warn)
    return page
  }

  function getConversationTranscriptPage(input = {}) {
    const startedAt = monotonicNow()
    const scope = assertScope(input, { requireRun: true, requireNode: true })
    const binding = prepared(db, `
      SELECT bindings.conversation_id
      FROM agent_node_conversation_bindings AS bindings
      INNER JOIN agent_conversations AS conversations
        ON conversations.id = bindings.conversation_id
      WHERE bindings.node_id = ? AND bindings.run_id = ?
        AND conversations.project_id = ? AND conversations.root_thread_id = ?
    `).get(scope.nodeId, scope.runId, scope.projectId, scope.threadId)
    if (!binding) throw new TypeError('Agent conversation was not found for the selected node')
    const limit = boundedLimit(input.limit)
    const beforeSequence = cursor(input.cursor)
    const rows = prepared(db, `
      SELECT segments.rowid AS transcript_sequence, segments.segment_json, bindings.turn_id
      FROM agent_transcript_segments AS segments
      INNER JOIN agent_attempt_turn_bindings AS bindings
        ON bindings.attempt_id = segments.attempt_id
      INNER JOIN agent_turns AS turns
        ON turns.id = bindings.turn_id AND turns.conversation_id = bindings.conversation_id
      WHERE bindings.conversation_id = ?
        AND (? = 0 OR segments.rowid < ?)
        -- A finished turn's answer is its final message; the text before a later step is a progress note.
        AND NOT (segments.kind = 'agent_assistant_delta' AND turns.final_message_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM agent_transcript_segments AS later
            WHERE later.run_id = segments.run_id AND later.node_id = segments.node_id
              AND later.node_sequence > segments.node_sequence
              AND later.attempt_id = segments.attempt_id
              AND later.kind IN ('agent_tool_started', 'agent_user_turn_message')
          ))
      ORDER BY segments.rowid DESC
      LIMIT ?
    `).all(binding.conversation_id, beforeSequence, beforeSequence, limit + 1)
    const items = rows.slice(0, limit)
      .map((row) => ({
        segment: parseJson(row.segment_json),
        turnId: row.turn_id,
        transcriptSequence: row.transcript_sequence,
      }))
      .filter((entry) => entry.segment)
      .map((entry) => transcriptItem(entry.segment, {
        turnId: entry.turnId,
        transcriptSequence: entry.transcriptSequence,
      }))
      .reverse()
    const page = {
      schemaVersion: 1,
      conversationId: binding.conversation_id,
      items,
      hasMore: rows.length > limit,
      nextCursor: rows.length > limit ? items[0]?.transcriptSequence || null : null,
    }
    recordAgentRuntimeDiagnostic(diagnostics, {
      kind: 'transcript_hydration',
      runId: scope.runId,
      nodeId: scope.nodeId,
      providerClass: 'unknown',
      monotonicAt: startedAt,
      durationMs: Math.max(0, monotonicNow() - startedAt),
      outcome: 'conversation_page',
      attributes: { item_count: items.length, has_more: page.hasMore },
    }, warn)
    return page
  }

  return Object.freeze({
    assertScope,
    getRun,
    getConversationTranscriptPage,
    getTranscriptPage,
    listRuns,
    listRunSnapshots,
  })
}
