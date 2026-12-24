import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCanonicalTurnFromEvents } from '../../src/common/chat/canonical-turn-engine.mjs'
import { validateAgentEvent } from '../../src/common/agents/agent-event-contract.mjs'
import { makeAgentEventDraft } from '../helpers/agent-runtime-fixtures.mjs'

test('collaboration evidence IDs are bounded optional contract fields', () => {
  const validate = (kind, payload) => validateAgentEvent({ ...makeAgentEventDraft(kind, payload), schemaVersion: 1, runSequence: 1, nodeSequence: 1 })
  for (const [kind, payload, fields] of [
    ['agent_spawn_requested', { spawnRequestId: 'spawn', parentAttemptId: 'attempt', taskSummary: 'Inspect.' }, ['toolCallId', 'childNodeId']],
    ['agent_spawned', { spawnRequestId: 'spawn', childNodeId: 'child' }, ['toolCallId', 'parentAttemptId']],
    ['agent_tool_completed', { toolCallId: 'call', status: 'completed' }, ['targetNodeId']],
  ]) {
    assert.doesNotThrow(() => validate(kind, payload))
    for (const field of fields) {
      assert.equal(validate(kind, { ...payload, [field]: 'valid:id' }).payload[field], 'valid:id')
      for (const invalid of ['', {}, 'a'.repeat(257)]) assert.throws(() => validate(kind, { ...payload, [field]: invalid }))
    }
  }
})

test('legacy spawn order alone does not attach a child to a tool session', () => {
  const turn = buildCanonicalTurnFromEvents([
    { eventId: 'start', nodeSequence: 1, kind: 'agent_tool_started', payload: { toolCallId: 'legacy', toolName: 'spawn_agent' } },
    { eventId: 'request', nodeSequence: 2, kind: 'agent_spawn_requested', payload: { spawnRequestId: 'old-spawn', childNodeId: 'old-child' } },
    { eventId: 'end', nodeSequence: 3, kind: 'agent_tool_completed', payload: { toolCallId: 'legacy', status: 'completed' } },
  ])
  assert.equal(turn.sessionsById.legacy.targetNodeId, undefined)
  assert.equal(turn.sessionsById.legacy.childNodeId, undefined)
})

test('an explicit spawn link cannot bind a reused call ID from another parent attempt', () => {
  const scope = { runId: 'run', nodeId: 'parent', attemptId: 'attempt-a' }
  const start = { ...scope, eventId: 'start', nodeSequence: 1, kind: 'agent_tool_started', payload: { toolCallId: 'same', toolName: 'spawn_agent' } }
  const request = { ...scope, eventId: 'request', nodeSequence: 2, kind: 'agent_spawn_requested', payload: { toolCallId: 'same', childNodeId: 'child' } }
  assert.equal(buildCanonicalTurnFromEvents([start, { ...request, attemptId: 'attempt-b' }]).sessionsById.same.childNodeId, undefined)
  assert.equal(buildCanonicalTurnFromEvents([start, request]).sessionsById.same.childNodeId, 'child')
})
