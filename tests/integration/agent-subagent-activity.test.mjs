import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeSubagentActivity, formatSubagentActivity, normalizeSubagentActivity } from '../../src/main/agents/agent-subagent-activity.mjs'

test('only the owning recorded spawn refusals count; reused call ids and duplicate completions stay distinct', () => {
  const graph = { run: { id: 'run' }, nodes: [{ id: 'parent' }, { id: 'other' }], attempts: [] }
  const event = (kind, nodeId, payload, runId = 'run') => ({ kind, nodeId, payload, runId })
  const start = (name = 'spawn_agent', node = 'parent') => event('agent_tool_started', node, { toolCallId: 'reused', toolName: name })
  const end = (reason = 'subagents_off', node = 'parent') => event('agent_tool_completed', node, {
    toolCallId: 'reused', toolOutcome: { execution: 'not_started', decision: 'blocked', denyReason: reason } })
  const facts = summarizeSubagentActivity(graph, [start(), end(), end(), start(), end('total_limit'),
    start('run_command'), end(), start('spawn_agent', 'other'), end('subagents_off', 'other'),
    event('agent_tool_started', 'parent', { toolCallId: 'reused', toolName: 'spawn_agent' }, 'foreign'), end()])
  assert.deepEqual(facts.get('parent'), { started: 0, refused: 2, refusedBecauseOff: 1 })
  assert.deepEqual(facts.get('other'), { started: 0, refused: 1, refusedBecauseOff: 1 })
  assert.match(formatSubagentActivity(facts.get('parent')), /2 spawn requests refused \(1 because subagents were off/)
})

test('queued children never count as started; follow-up nodes count once per durable conversation', () => {
  const graph = { run: { id: 'run' }, nodes: [{ id: 'parent' }, { id: 'child', parentNodeId: 'parent', conversationId: 'conversation' },
    { id: 'followup', parentNodeId: 'parent', conversationId: 'conversation' }, { id: 'queued', parentNodeId: 'parent' },
    { id: 'grandchild', parentNodeId: 'child' }, { id: 'untouched' }],
  attempts: [{ nodeId: 'child', startedAt: 1 }, { nodeId: 'followup', startedAt: 2 },
    { nodeId: 'queued', startedAt: null }, { nodeId: 'grandchild', startedAt: 3 }] }
  const facts = summarizeSubagentActivity(graph)
  assert.deepEqual(facts.get('parent'), { started: 1, refused: 0, refusedBecauseOff: 0 })
  assert.deepEqual(facts.get('child'), { started: 1, refused: 0, refusedBecauseOff: 0 })
  assert.equal(facts.has('untouched'), false)
})

test('absent or malformed facts never invent a subagent line', () => {
  for (const value of [undefined, {},
    { started: -1, refused: 1, refusedBecauseOff: 1 }, { started: 0, refused: 1, refusedBecauseOff: 2 }]) {
    assert.equal(normalizeSubagentActivity(value), null)
    assert.equal(formatSubagentActivity(value), '')
  }
})

test('a denied raise is recorded as a user choice while other capacity refusals stay distinct', () => {
  const graph = { run: { id: 'run' }, nodes: [{ id: 'parent' }], attempts: [{ nodeId: 'parent', startedAt: 1 }] }
  const events = ['user_denied', 'total_limit'].flatMap((denyReason, index) => [
    { runId: 'run', nodeId: 'parent', kind: 'agent_tool_started', payload: { toolCallId: String(index), toolName: 'spawn_agent' } },
    { runId: 'run', nodeId: 'parent', kind: 'agent_tool_completed', payload: { toolCallId: String(index),
      toolOutcome: { execution: 'not_started', decision: denyReason === 'user_denied' ? 'denied' : 'blocked', denyReason } } },
  ])
  const value = summarizeSubagentActivity(graph, events).get('parent')
  assert.equal(value.refusedByUser, 1)
  assert.equal(value.refused, 2)
  assert.match(formatSubagentActivity(value), /user chose not to allow more subagents/i)
  assert.equal(normalizeSubagentActivity({ ...value, refusedByUser: 3 }), null)
})
