import test from 'node:test'
import assert from 'node:assert/strict'

import { mapActivityToCanonicalExecutionEvents } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import {
  closeIncompleteToolSessions,
  MAX_CANONICAL_TOOL_OUTPUT_CHARS,
  MAX_CANONICAL_TOOL_OUTPUT_SEGMENTS,
  reconcileFinalAssistantTextInCanonicalState,
  reduceCanonicalExecutionEvent,
} from '../../src/renderer/store/chat/live-execution-canonical-reducer.mjs'

function reduce(events) {
  return events.reduce(
    (state, event) => reduceCanonicalExecutionEvent(state, event),
    { turnsById: {}, turnOrder: [] },
  )
}

function event(kind, patch = {}) {
  return {
    kind,
    turnId: 'turn-1',
    threadId: 'thread-1',
    emittedAt: 100,
    ...patch,
  }
}

test('canonical reducer aggregates a tool lifecycle into one session', () => {
  const state = reduce([
    event('tool_started', { eventId: 'start-1', sessionId: 'step-1', toolKind: 'command', state: 'active' }),
    event('tool_output', { eventId: 'out-1', sessionId: 'step-1', stream: 'stdout', detail: 'first\n', sequence: 1 }),
    event('tool_output', { eventId: 'out-2', sessionId: 'step-1', stream: 'stderr', detail: 'second\n', sequence: 2 }),
    event('tool_result', { eventId: 'result-1', sessionId: 'step-1', state: 'failed', detail: 'exit 1', emittedAt: 120 }),
  ])

  const turn = state.turnsById['turn-1']
  assert.deepEqual(turn.itemOrder, ['tool:step-1'])
  assert.equal(Object.keys(turn.sessionsById).length, 1)
  assert.equal(turn.sessionsById['step-1'].state, 'failed')
  assert.deepEqual(
    turn.sessionsById['step-1'].outputs.map(({ stream, detail }) => ({ stream, detail })),
    [
      { stream: 'stdout', detail: 'first\n' },
      { stream: 'stderr', detail: 'second\n' },
    ],
  )
  assert.equal(turn.status, 'active')
})

test('canonical reducer bounds high-volume output while retaining the newest ordered evidence', () => {
  const events = [
    event('tool_started', {
      eventId: 'burst-start',
      sessionId: 'burst-step',
      toolKind: 'command',
      state: 'active',
    }),
  ]
  for (let sequence = 1; sequence <= 4_000; sequence += 1) {
    events.push(event('tool_output', {
      eventId: `burst-${sequence}`,
      sessionId: 'burst-step',
      stream: sequence % 2 === 0 ? 'stderr' : 'stdout',
      detail: `${String(sequence).padStart(4, '0')}:${'x'.repeat(1_594)}\n`,
      sequence,
      emittedAt: 100 + sequence,
    }))
  }

  const state = reduce(events)
  const session = state.turnsById['turn-1'].sessionsById['burst-step']
  const retainedChars = session.outputs.reduce(
    (total, output) => total + String(output?.detail || '').length,
    0,
  )

  assert.ok(session.outputs.length <= MAX_CANONICAL_TOOL_OUTPUT_SEGMENTS)
  assert.ok(retainedChars <= MAX_CANONICAL_TOOL_OUTPUT_CHARS)
  assert.equal(session.outputTruncated, true)
  assert.equal(session.lastOutputSequence, 4_000)
  assert.match(session.outputs.at(-1).detail, /^4000:/)
  assert.equal(Object.keys(state.turnsById['turn-1'].seenEventIds).length, 1)
})

test('canonical reducer rejects replayed output sequences without losing later chunks', () => {
  const state = reduce([
    event('tool_output', { sessionId: 'step-1', detail: 'first', sequence: 1, emittedAt: 101 }),
    event('tool_output', { sessionId: 'step-1', detail: 'duplicate', sequence: 1, emittedAt: 102 }),
    event('tool_output', { sessionId: 'step-1', detail: 'second', sequence: 2, emittedAt: 103 }),
  ])

  assert.deepEqual(
    state.turnsById['turn-1'].sessionsById['step-1'].outputs.map((output) => output.detail),
    ['first', 'second'],
  )
})

test('failed attempts stay local and successful terminal state is authoritative', () => {
  const state = reduce([
    event('tool_started', { eventId: 'start-1', sessionId: 'attempt-1', toolKind: 'command', state: 'active' }),
    event('tool_result', { eventId: 'result-1', sessionId: 'attempt-1', state: 'failed' }),
    event('tool_started', { eventId: 'start-2', sessionId: 'attempt-2', toolKind: 'command', state: 'active' }),
    event('tool_result', { eventId: 'result-2', sessionId: 'attempt-2', state: 'succeeded' }),
    event('turn_state', { eventId: 'turn-result', state: 'succeeded', terminal: true, emittedAt: 150 }),
  ])

  const turn = state.turnsById['turn-1']
  assert.deepEqual(turn.itemOrder, ['tool:attempt-1', 'tool:attempt-2'])
  assert.equal(turn.sessionsById['attempt-1'].state, 'failed')
  assert.equal(turn.sessionsById['attempt-2'].state, 'succeeded')
  assert.equal(turn.terminalState, 'succeeded')
  assert.equal(turn.status, 'done')
})

test('terminal failure is authoritative and closes active sessions as interrupted', () => {
  const state = reduce([
    event('tool_started', { eventId: 'start-1', sessionId: 'step-1', toolKind: 'command', state: 'active' }),
    event('turn_state', { eventId: 'turn-result', state: 'failed', terminal: true, emittedAt: 150 }),
  ])

  const turn = state.turnsById['turn-1']
  assert.equal(turn.status, 'error')
  assert.equal(turn.sessionsById['step-1'].state, 'interrupted')
  assert.equal(turn.sessionsById['step-1'].completedAt, 150)
})

test('warning diagnostics remain local and canonical events are idempotent', () => {
  const warning = event('diagnostic', {
    eventId: 'warning-1',
    diagnosticSeverity: 'warning',
    detail: 'recoverable issue',
  })
  const once = reduce([warning])
  const twice = reduceCanonicalExecutionEvent(once, warning)

  assert.deepEqual(twice, once)
  assert.equal(once.turnsById['turn-1'].status, 'active')
  assert.equal(once.turnsById['turn-1'].diagnosticsById['warning-1'].detail, 'recoverable issue')
})

test('canonical reducer preserves unidentified reasoning deltas emitted in the same millisecond', () => {
  const state = reduce([
    event('reasoning_chunk', {
      messageId: 'message-1',
      reasoningRole: 'commentary',
      detail: 'apro',
      emittedAt: 100,
    }),
    event('reasoning_chunk', {
      messageId: 'message-1',
      reasoningRole: 'commentary',
      detail: 'vada',
      emittedAt: 100,
    }),
  ])

  assert.equal(state.turnsById['turn-1'].reasoningById['message-1'].detail, 'aprovada')
})

test('closeIncompleteToolSessions does not overwrite terminal turn outcome', () => {
  const active = reduce([
    event('tool_started', { eventId: 'start-1', sessionId: 'step-1', state: 'active' }),
  ])
  const closed = closeIncompleteToolSessions(active, {
    turnId: 'turn-1',
    completedAt: 200,
    terminalState: 'succeeded',
  })

  assert.equal(closed.turnsById['turn-1'].status, 'done')
  assert.equal(closed.turnsById['turn-1'].sessionsById['step-1'].state, 'interrupted')
})

test('same-round execution commentary gets a new canonical slot after a tool boundary', () => {
  const state = reduce([
    event('reasoning_chunk', {
      eventId: 'commentary-before-tool',
      messageId: 'execution_commentary:turn-1:1',
      reasoningRole: 'commentary',
      detail: 'Inspecting the workspace first.',
      emittedAt: 10,
    }),
    event('tool_started', {
      eventId: 'start-1',
      sessionId: 'step-1',
      toolKind: 'read_file',
      state: 'active',
      emittedAt: 20,
    }),
    event('tool_result', {
      eventId: 'result-1',
      sessionId: 'step-1',
      toolKind: 'read_file',
      state: 'succeeded',
      emittedAt: 30,
    }),
    event('reasoning_chunk', {
      eventId: 'commentary-after-tool',
      messageId: 'execution_commentary:turn-1:1',
      reasoningRole: 'commentary',
      detail: 'Now I am writing the files.',
      emittedAt: 40,
    }),
  ])

  const turn = state.turnsById['turn-1']
  assert.deepEqual(turn.itemOrder, [
    'reasoning:execution_commentary:turn-1:1',
    'tool:step-1',
    'reasoning:execution_commentary:turn-1:1:segment:1',
  ])
  assert.deepEqual(
    Object.values(turn.reasoningById).map((reasoning) => reasoning.detail),
    ['Inspecting the workspace first.', 'Now I am writing the files.'],
  )
})

test('mid-sentence same-round commentary stays in its canonical slot across a tool boundary', () => {
  const state = reduce([
    event('reasoning_chunk', {
      eventId: 'commentary-before-tool',
      messageId: 'execution_commentary:turn-1:1',
      reasoningRole: 'commentary',
      detail: 'Checking ',
      emittedAt: 10,
    }),
    event('tool_started', {
      eventId: 'start-1',
      sessionId: 'step-1',
      toolKind: 'read_file',
      state: 'active',
      emittedAt: 20,
    }),
    event('tool_result', {
      eventId: 'result-1',
      sessionId: 'step-1',
      toolKind: 'read_file',
      state: 'succeeded',
      emittedAt: 30,
    }),
    event('reasoning_chunk', {
      eventId: 'commentary-after-tool',
      messageId: 'execution_commentary:turn-1:1',
      reasoningRole: 'commentary',
      detail: 'the workspace.',
      emittedAt: 40,
    }),
  ])

  const turn = state.turnsById['turn-1']
  assert.deepEqual(turn.itemOrder, [
    'reasoning:execution_commentary:turn-1:1',
    'tool:step-1',
  ])
  assert.equal(
    turn.reasoningById['execution_commentary:turn-1:1'].detail,
    'Checking the workspace.',
  )
})

test('reconcileFinalAssistantTextInCanonicalState keeps pre-tool commentary intact and marks trailing answer terminal', () => {
  const preTool = reduce([
    event('reasoning_chunk', {
      eventId: 'commentary-1',
      messageId: 'execution_commentary:turn-1:1',
      reasoningRole: 'commentary',
      detail: 'Creating a calculator.py file.',
      emittedAt: 10,
    }),
    event('tool_started', { eventId: 'start-1', sessionId: 'step-1', toolKind: 'tool', state: 'active', emittedAt: 20 }),
  ])
  const untouched = reconcileFinalAssistantTextInCanonicalState(preTool, {
    turnId: 'turn-1',
    finalText: 'Final answer.',
  })
  assert.equal(untouched.turnsById['turn-1'].reasoningById['execution_commentary:turn-1:1']?.isTerminalAnswer, undefined)

  const trailing = reduce([
    event('reasoning_chunk', {
      eventId: 'commentary-2',
      messageId: 'execution_commentary:turn-1:2',
      reasoningRole: 'commentary',
      detail: 'All done.',
      emittedAt: 30,
    }),
  ])
  const reconciled = reconcileFinalAssistantTextInCanonicalState(trailing, {
    turnId: 'turn-1',
    finalText: 'All done.',
  })
  assert.equal(reconciled.turnsById['turn-1'].reasoningById['execution_commentary:turn-1:2']?.isTerminalAnswer, true)
  assert.equal(reconciled.turnsById['turn-1'].reasoningById['execution_commentary:turn-1:2']?.state, 'done')
})

test('a tool first seen as a bare pending step takes its real kind once a later event names it', async () => {
  const { buildExecutionStreamItems } = await import('../../src/renderer/components/chat/live-execution-stream-items.mjs')
  const { summarizeExecutionActions } = await import('../../src/renderer/components/chat/execution-collapsed-summary.mjs')
  // A saved turn replays a "pending" event with no tool name before the named start and result.
  const named = (sessionId, toolKind, toolName, path, at) => [
    event('tool_started', { eventId: `${sessionId}-pending`, sessionId, toolKind: 'tool', state: 'active', emittedAt: at }),
    event('tool_started', { eventId: `${sessionId}-start`, sessionId, toolKind, toolName, state: 'active',
      toolInput: { path }, detail: path, emittedAt: at + 1 }),
    event('tool_result', { eventId: `${sessionId}-result`, sessionId, toolKind, toolName, state: 'succeeded',
      detail: path, emittedAt: at + 2 }),
  ]
  const state = reduce([
    ...named('read-1', 'file_read', 'read_file', 'index.html', 100),
    ...named('edit-1', 'file_edit', 'edit_file', 'index.html', 110),
    ...named('other-1', 'tool', 'turn_diff', '', 120),
  ])
  const turn = state.turnsById['turn-1']
  assert.equal(turn.sessionsById['read-1'].toolKind, 'file_read')
  assert.equal(turn.sessionsById['edit-1'].toolKind, 'file_edit')
  assert.equal(turn.sessionsById['other-1'].toolKind, 'tool')
  const t = (_key, { count, defaultValue }) => String(defaultValue).replace('{{count}}', count)
  const summary = summarizeExecutionActions({ items: buildExecutionStreamItems(turn, { tools: true }), t })
  assert.match(summary, /Edited 1 file/)
  assert.match(summary, /Read 1 file/)
})

test('a later generic event never downgrades a tool kind that is already known', () => {
  const state = reduce([
    event('tool_started', { eventId: 's', sessionId: 'step-1', toolKind: 'command', toolName: 'run_command', state: 'active' }),
    event('tool_result', { eventId: 'r', sessionId: 'step-1', toolKind: 'tool', state: 'succeeded', emittedAt: 120 }),
  ])
  assert.equal(state.turnsById['turn-1'].sessionsById['step-1'].toolKind, 'command')
})

test('streamed reasoning is appended per chunk with the same text as a full merge, and stored once', async () => {
  const { mergeReasoningChunks, appendReasoningChunk } = await import('../../src/renderer/store/chat/live-execution-store-reasoning.mjs')
  const { REASONING_PHASE_BOUNDARY } = await import('../../src/common/chat/reasoning-phase-boundary.mjs')
  const chunks = []
  for (let index = 0; index < 600; index += 1) chunks.push(index % 97 === 50 ? REASONING_PHASE_BOUNDARY : `w${index} `)
  let incremental = ''
  for (const chunk of chunks) incremental = appendReasoningChunk(incremental, chunk)
  assert.equal(incremental, mergeReasoningChunks(chunks))

  const state = reduce(chunks.map((detail, index) => event('reasoning_chunk', {
    messageId: 'message-long', reasoningRole: 'reasoning', detail, emittedAt: 100 + index,
  })))
  const stored = state.turnsById['turn-1'].reasoningById['message-long']
  assert.equal(stored.detail, mergeReasoningChunks(chunks))
  assert.equal(stored.chunks.length, 1, 'the chunk list does not grow with the thought')
})

test('streamed tool output does not copy the seen-event map on every chunk', () => {
  const started = reduce([event('tool_started', { eventId: 'start-1', sessionId: 'step-1', state: 'active' })])
  const seen = started.turnsById['turn-1'].seenEventIds
  const next = reduceCanonicalExecutionEvent(started, event('tool_output', { sessionId: 'step-1', stream: 'stdout', detail: 'x', sequence: 1 }))
  assert.equal(next.turnsById['turn-1'].seenEventIds, seen)
  const after = reduceCanonicalExecutionEvent(next, event('tool_result', { eventId: 'result-1', sessionId: 'step-1', state: 'succeeded' }))
  assert.notEqual(after.turnsById['turn-1'].seenEventIds, seen)
  assert.equal(seen['result-1'], undefined, 'the earlier state is not changed')
})

test('a step with automations is named once its input says whether it changed one', () => {
  const named = (action) => Object.values(reduce([{}, { toolInput: { action } }, {}].flatMap((patch, index) => (
    mapActivityToCanonicalExecutionEvents({ id: `a${index}`, turnId: 'turn-1', threadId: 'thread-1', stepId: 'step-1', type: 'executing', toolName: 'automations', ...patch })
  ))).turnsById['turn-1'].sessionsById)[0].toolKind
  assert.equal(named('list'), 'automation_read')
  assert.equal(named('change'), 'automation_change')
})
