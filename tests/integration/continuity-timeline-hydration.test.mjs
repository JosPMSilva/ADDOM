import test from 'node:test'
import assert from 'node:assert/strict'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { collectTurnFileChanges } from '../../src/renderer/components/chat/turn-file-changes.mjs'

test('timeline hydration coalesces durable provider progress updates by stable tool identity', () => {
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 210,
      turnId: 'turn_progress_replay',
      kind: 'provider_tool_status',
      role: 'assistant',
      content: 'Reading src/app.mjs',
      meta: {
        threadId: 'thread_progress_replay',
        turnId: 'turn_progress_replay',
        providerId: 'openai',
        model: 'gpt-5.4',
        type: 'running',
        toolCallId: 'mcp_progress_1',
        toolName: 'mcp_tool_call',
        delta: 'Reading src/app.mjs',
        activityKind: 'openai_account_mcp_progress',
        durable: true,
      },
      createdAt: 10,
    },
    {
      eventId: 211,
      turnId: 'turn_progress_replay',
      kind: 'provider_tool_status',
      role: 'assistant',
      content: 'Reviewing exports',
      meta: {
        threadId: 'thread_progress_replay',
        turnId: 'turn_progress_replay',
        providerId: 'openai',
        model: 'gpt-5.4',
        type: 'running',
        toolCallId: 'mcp_progress_1',
        toolName: 'mcp_tool_call',
        delta: 'Reviewing exports',
        activityKind: 'openai_account_mcp_progress',
        durable: true,
      },
      createdAt: 11,
    },
  ])

  const turn = mapped.liveExecution.turnsById.turn_progress_replay
  assert.ok(turn)
  const matchingSessions = Object.values(turn.sessionsById || {})
    .filter((session) => session?.id === 'session:turn_progress_replay:mcp_progress_1')
  assert.equal(matchingSessions.length, 1)
  assert.equal(matchingSessions[0].inputDetail, 'Reviewing exports')
})

test('timeline hydration maps persisted websocket reconnect lifecycle events', () => {
  const now = Date.now()
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 60,
      turnId: 'turn_ws_1',
      kind: 'openai_websocket_reconnect',
      role: 'system',
      content: 'reconnecting',
      meta: {
        threadId: 'thread_ws_a',
        turnId: 'turn_ws_1',
        status: 'reconnecting',
        attempt: 2,
        maxAttempts: 6,
        reason: 'socket_closed_before_terminal',
        waitMs: 5000,
      },
      createdAt: now,
    },
    {
      eventId: 61,
      turnId: 'turn_ws_1',
      kind: 'openai_websocket_reconnect',
      role: 'system',
      content: 'fallback',
      meta: {
        threadId: 'thread_ws_a',
        turnId: 'turn_ws_1',
        status: 'fallback',
        attempt: 6,
        maxAttempts: 6,
        reason: 'socket_closed_before_terminal',
      },
      createdAt: now + 1,
    },
    {
      eventId: 62,
      turnId: 'turn_ws_1',
      kind: 'openai_websocket_reconnect',
      role: 'system',
      content: 'recovering_stored_response',
      meta: {
        threadId: 'thread_ws_a',
        turnId: 'turn_ws_1',
        status: 'recovering_stored_response',
        reason: 'socket_closed_after_partial_output',
        responseId: 'resp_ws_partial_1',
      },
      createdAt: now + 2,
    },
  ])

  const reconnecting = mapped.toolActivity.find((item) => item.label === 'Reconnecting... 2/6')
  const fallback = mapped.toolActivity.find((item) => item.label === 'Falling back to the standard OpenAI stream')
  const recoveringStoredResponse = mapped.toolActivity.find((item) => item.label === 'Recovering the final response from stored state')

  assert.ok(reconnecting)
  assert.ok(fallback)
  assert.ok(recoveringStoredResponse)
  assert.match(String(reconnecting.detail || ''), /wait_ms: 5000/)
  assert.match(String(recoveringStoredResponse.detail || ''), /response_id: resp_ws_partial_1/)
  assert.equal(fallback.type, 'warning')
})

test('timeline hydration keeps the latest reduced thread occupancy after compaction-applied usage updates', () => {
  const now = Date.now()
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 44,
      turnId: 'turn_compact_usage_1',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage before compaction',
      meta: {
        threadId: 'thread_compact_usage_a',
        turnId: 'turn_compact_usage_1',
        modelLimit: 200000,
        effectiveOccupancyTokens: 180000,
        contextOccupancyTokens: 180000,
        contextRemainingTokens: 20000,
        occupancyAvailable: true,
        occupancySource: 'provider_thread_context',
        occupancyConfidence: 'provider_verified',
        providerOccupancyTokens: 180000,
      },
      createdAt: now,
    },
    {
      eventId: 45,
      turnId: 'turn_compact_usage_1',
      kind: 'context_compacted',
      role: 'system',
      content: 'OpenAI compaction applied.',
      meta: {
        activityId: 'openai_compaction:thread_compact_usage_a:turn_compact_usage_1:automatic:provider_chain_compaction',
        threadId: 'thread_compact_usage_a',
        turnId: 'turn_compact_usage_1',
        providerId: 'openai',
        model: 'gpt-5.4',
        status: 'applied',
        mode: 'automatic',
        reason: 'compacted',
        compactionEventType: 'local_summary',
        compactionEventPhase: 'resumed_after',
        compactionEventOccurred: true,
      },
      createdAt: now + 1,
    },
    {
      eventId: 46,
      turnId: 'turn_compact_usage_2',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage after compaction',
      meta: {
        threadId: 'thread_compact_usage_a',
        turnId: 'turn_compact_usage_2',
        modelLimit: 200000,
        effectiveOccupancyTokens: 40000,
        contextOccupancyTokens: 40000,
        contextRemainingTokens: 160000,
        occupancyAvailable: true,
        occupancySource: 'provider_thread_context',
        occupancyConfidence: 'provider_verified',
        providerOccupancyTokens: 40000,
      },
      createdAt: now + 2,
    },
  ])

  assert.equal(mapped.contextUsage.contextOccupancyTokens, 40000)
  assert.equal(mapped.contextUsage.contextRemainingTokens, 160000)
  assert.equal(mapped.contextUsage.occupancySource, 'provider_thread_context')
  assert.equal(mapped.contextUsage.occupancyConfidence, 'provider_verified')
})

test('timeline hydration preserves recalculating compaction usage refresh metadata across reload', () => {
  const now = Date.now()
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 47,
      turnId: 'turn_compact_reload_before',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage before compaction refresh',
      meta: {
        threadId: 'thread_compact_reload_a',
        turnId: 'turn_compact_reload_before',
        usage: { inputTokens: 80, outputTokens: 20, totalTokens: 100 },
        rollingInputTokens: 180,
        rollingOutputTokens: 40,
        rollingTotalTokens: 220,
        modelLimit: 400000,
        contextOccupancyTokens: 12000,
        contextRemainingTokens: 388000,
        occupancySource: 'provider_thread_context',
        occupancyConfidence: 'provider_verified',
        providerOccupancyTokens: 12000,
      },
      createdAt: now,
    },
    {
      eventId: 48,
      turnId: 'turn_compact_reload_after',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage after compaction refresh',
      meta: {
        threadId: 'thread_compact_reload_a',
        turnId: 'turn_compact_reload_after',
        usage: {},
        compactionStrategy: 'local_summary',
        compactionScope: 'thread_reset',
        compactionSource: 'provider',
        usageRefreshState: 'recalculating',
        occupancySource: 'unavailable',
        occupancyConfidence: 'unavailable',
        authMethod: 'account',
        transportMode: 'account_transport',
      },
      createdAt: now + 1,
    },
  ])

  assert.equal(mapped.contextUsage.turnId, 'turn_compact_reload_after')
  assert.equal(mapped.contextUsage.rollingTotalTokens, 220)
  assert.equal(mapped.contextUsage.compactionStrategy, 'local_summary')
  assert.equal(mapped.contextUsage.compactionScope, 'thread_reset')
  assert.equal(mapped.contextUsage.compactionSource, 'provider')
  assert.equal(mapped.contextUsage.usageRefreshState, 'recalculating')
  assert.equal(mapped.contextUsage.occupancySource, 'unavailable')
  assert.equal(mapped.contextUsage.occupancyConfidence, 'unavailable')
  assert.equal(mapped.contextUsage.authMethod, 'account')
})

test('timeline hydration preserves verified compaction usage refresh metadata across reload', () => {
  const now = Date.now()
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 49,
      turnId: 'turn_compact_verified_before',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage before compaction refresh',
      meta: {
        threadId: 'thread_compact_verified_a',
        turnId: 'turn_compact_verified_before',
        usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150 },
        rollingInputTokens: 220,
        rollingOutputTokens: 60,
        rollingTotalTokens: 280,
        modelLimit: 400000,
        contextOccupancyTokens: 180000,
        contextRemainingTokens: 220000,
        occupancySource: 'provider_thread_context',
        occupancyConfidence: 'provider_verified',
        providerOccupancyTokens: 180000,
      },
      createdAt: now,
    },
    {
      eventId: 50,
      turnId: 'turn_compact_verified_after',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage after compaction refresh',
      meta: {
        threadId: 'thread_compact_verified_a',
        turnId: 'turn_compact_verified_after',
        usage: {},
        compactionStrategy: 'local_summary',
        compactionScope: 'thread_reset',
        compactionSource: 'provider',
        usageRefreshState: 'verified',
        modelLimit: 400000,
        contextOccupancyTokens: 8000,
        effectiveOccupancyTokens: 8000,
        threadOccupancyTokens: 8000,
        providerOccupancyTokens: 8000,
        contextRemainingTokens: 392000,
        occupancySource: 'provider_thread_context',
        occupancyConfidence: 'provider_verified',
        authMethod: 'account',
        transportMode: 'account_transport',
      },
      createdAt: now + 1,
    },
  ])

  assert.equal(mapped.contextUsage.turnId, 'turn_compact_verified_after')
  assert.equal(mapped.contextUsage.rollingTotalTokens, 280)
  assert.equal(mapped.contextUsage.compactionStrategy, 'local_summary')
  assert.equal(mapped.contextUsage.compactionScope, 'thread_reset')
  assert.equal(mapped.contextUsage.compactionSource, 'provider')
  assert.equal(mapped.contextUsage.usageRefreshState, 'verified')
  assert.equal(mapped.contextUsage.contextOccupancyTokens, 8000)
  assert.equal(mapped.contextUsage.contextRemainingTokens, 392000)
  assert.equal(mapped.contextUsage.occupancySource, 'provider_thread_context')
  assert.equal(mapped.contextUsage.occupancyConfidence, 'provider_verified')
  assert.equal(mapped.contextUsage.authMethod, 'account')
})

test('timeline hydration preserves estimated local continuity compaction usage refresh metadata across reload', () => {
  const now = Date.now()
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 71,
      turnId: 'turn_local_compact_before',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage before local compaction refresh',
      meta: {
        threadId: 'thread_local_compact_a',
        turnId: 'turn_local_compact_before',
        usage: { inputTokens: 90, outputTokens: 10, totalTokens: 100 },
        rollingInputTokens: 190,
        rollingOutputTokens: 30,
        rollingTotalTokens: 220,
        modelLimit: 400000,
        contextOccupancyTokens: 180000,
        contextRemainingTokens: 220000,
        occupancySource: 'provider_thread_context',
        occupancyConfidence: 'provider_verified',
        providerOccupancyTokens: 180000,
      },
      createdAt: now,
    },
    {
      eventId: 72,
      turnId: 'turn_local_compact_after',
      kind: 'chat_usage',
      role: 'system',
      content: 'usage after local compaction refresh',
      meta: {
        threadId: 'thread_local_compact_a',
        turnId: 'turn_local_compact_after',
        usage: {},
        modelLimit: 400000,
        estimatedOccupancyTokens: 32000,
        effectiveOccupancyTokens: 32000,
        contextOccupancyTokens: 32000,
        contextRemainingTokens: 368000,
        occupancySource: 'thread_local_estimate',
        occupancyConfidence: 'calibrated_estimate',
        occupancyMethod: 'compaction_estimate',
        compactionStrategy: 'local_summary',
        compactionScope: 'partial_reduce',
        compactionSource: 'local',
        usageRefreshState: 'estimated',
      },
      createdAt: now + 1,
    },
  ])

  assert.equal(mapped.contextUsage.turnId, 'turn_local_compact_after')
  assert.equal(mapped.contextUsage.rollingTotalTokens, 220)
  assert.equal(mapped.contextUsage.compactionStrategy, 'local_summary')
  assert.equal(mapped.contextUsage.compactionScope, 'partial_reduce')
  assert.equal(mapped.contextUsage.compactionSource, 'local')
  assert.equal(mapped.contextUsage.usageRefreshState, 'estimated')
  assert.equal(mapped.contextUsage.contextOccupancyTokens, 32000)
  assert.equal(mapped.contextUsage.contextRemainingTokens, 368000)
  assert.equal(mapped.contextUsage.occupancySource, 'thread_local_estimate')
  assert.equal(mapped.contextUsage.occupancyConfidence, 'calibrated_estimate')
})

test('timeline hydration preserves assistant phase metadata for replay-sensitive turns', () => {
  const mapped = mapTimelineFromPersistedEvents([
    {
      eventId: 30,
      turnId: 'turn_phase_1',
      kind: 'assistant_message',
      role: 'assistant',
      content: 'Completed the task.',
      meta: {
        providerId: 'openai',
        model: 'gpt-5.4',
        phase: 'final_answer',
      },
      createdAt: Date.now(),
    },
  ])

  assert.equal(mapped.messages[0].role, 'assistant')
  assert.equal(mapped.messages[0].phase, 'final_answer')
})

test('a reloaded restore keeps the turn net change and a reloaded rename keeps its source', () => {
  const fileEvent = (eventId, meta) => ({
    eventId, turnId: 'turn_restore', kind: 'file_change', role: 'assistant', content: 'File changed',
    meta: { threadId: 'thread_restore', turnId: 'turn_restore', stepId: `step_${eventId}`, sequence: eventId, ...meta },
    createdAt: eventId,
  })
  const mapped = mapTimelineFromPersistedEvents([
    fileEvent(1, { filePath: 'README.md', changeType: 'edited', prevRevId: 'r0', newRevId: 'r1', addedLines: 2, removedLines: 0 }),
    fileEvent(2, {
      filePath: 'README.md', changeType: 'rolled_back', prevRevId: 'r1', newRevId: 'r2', addedLines: 0, removedLines: 2,
      turnNetFromBaseline: true, turnNetAddedLines: 0, turnNetRemovedLines: 0,
    }),
    fileEvent(3, { filePath: 'b.js', renamedFrom: 'a.js', changeType: 'renamed', prevRevId: 'r3', newRevId: 'r4', addedLines: 0, removedLines: 0 }),
  ])
  const rows = collectTurnFileChanges(mapped.toolActivity)
  const readme = rows.find((row) => row.fileChange.filePath === 'README.md')
  assert.equal(readme.fileChange.turnNetAddedLines, 0)
  assert.equal(readme.fileChange.turnNetRemovedLines, 0)
  assert.equal(rows.find((row) => row.fileChange.filePath === 'b.js').fileChange.renamedFrom, 'a.js')
})
