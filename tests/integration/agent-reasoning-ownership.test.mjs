import assert from 'node:assert/strict'
import test from 'node:test'
import { makeAgentEventDraft } from '../helpers/agent-runtime-fixtures.mjs'
import { validateAgentEvent } from '../../src/common/agents/agent-event-contract.mjs'
import { normalizeReasoningEventMetadata } from '../../src/common/chat/reasoning-event-metadata.mjs'
import { buildCanonicalTurnFromEvents } from '../../src/common/chat/canonical-turn-engine.mjs'

const thoughts = ['**Preparing relay**', '**Checking limits**', '**Checking limits**', '**Creating output**']
const details = entries => Object.values(buildCanonicalTurnFromEvents(entries).reasoningById).map(row => row.detail)

test('legacy request aggregate snapshots restating exact completed segments do not duplicate them', () => {
  const entries = []
  const push = (kind, payload) => entries.push({ kind, payload, eventId: `legacy-${entries.length}`, nodeSequence: entries.length + 1, attemptId: 'attempt' })
  for (const [index, thought] of thoughts.entries()) {
    push('agent_reasoning_delta', { delta: thought })
    if (index < 3) {
      push('agent_tool_started', { toolCallId: `call-${index}`, toolName: 'read_file' })
      push('agent_tool_completed', { toolCallId: `call-${index}`, status: 'completed' })
    }
  }
  push('agent_reasoning_delta', { delta: thoughts.join('\n'), snapshot: true })
  assert.deepEqual(details(entries), thoughts)
})

test('a scoped request correction replaces only its own segments, even after a later request started', () => {
  const entry = (id, delta, scope, segment, extra = {}) => ({ kind: 'agent_reasoning_delta', eventId: id, nodeSequence: Number(id),
    payload: { delta, reasoningScopeId: scope, reasoningSegmentId: segment, ...extra } })
  const entries = [entry('1', 'Old first.', 'request-a', 'part-1'), entry('2', 'Old second.', 'request-a', 'part-2'),
    entry('3', 'Keep later request.', 'request-b', 'part-1'),
    entry('4', 'Corrected request.', 'request-a', 'part-2', { snapshot: true, snapshotScope: 'request' })]
  assert.deepEqual(details(entries), ['Corrected request.', 'Keep later request.'])
  assert.deepEqual(details([...entries, entries[3]]), ['Corrected request.', 'Keep later request.'], 'delivery replay is idempotent')
})

test('reasoning ownership metadata has bounded fields and rejects malformed stored facts', () => {
  assert.deepEqual(normalizeReasoningEventMetadata({ snapshot: true, reasoningScopeId: 'request:1', reasoningSegmentId: 'part:2',
    snapshotScope: 'request', content: 'SYNTHETIC_PRIVATE' }), {
    snapshot: true, reasoningScopeId: 'request:1', reasoningSegmentId: 'part:2', snapshotScope: 'request',
  })
  for (const [field, value] of [['snapshot', 'true'], ['reasoningScopeId', 'x'.repeat(129)],
    ['reasoningSegmentId', {}], ['snapshotScope', 'everything']]) {
    assert.throws(() => validateAgentEvent({ ...makeAgentEventDraft('agent_reasoning_delta', { delta: 'Fixture.', [field]: value }),
      schemaVersion: 1, runSequence: 1, nodeSequence: 1 }), /reasoning|snapshot/)
  }
  assert.deepEqual(normalizeReasoningEventMetadata(Object.create({ snapshot: true, reasoningScopeId: 'inherited' })), {})
})

test('an agent thought keeps the time it started, so its live row can count the seconds like the main chat', () => {
  const turn = buildCanonicalTurnFromEvents([
    { kind: 'agent_reasoning_delta', eventId: 'r1', nodeSequence: 1, createdAt: 5_000, payload: { delta: 'Looking at the reader.' } },
    { kind: 'agent_reasoning_delta', eventId: 'r2', nodeSequence: 2, createdAt: 6_000, payload: { delta: ' Still looking.' } },
  ])
  assert.deepEqual(Object.values(turn.reasoningById).map(row => [row.detail, row.createdAt]), [['Looking at the reader. Still looking.', 5_000]])
})
