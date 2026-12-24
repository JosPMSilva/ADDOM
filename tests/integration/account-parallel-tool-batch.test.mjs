import test from 'node:test'
import assert from 'node:assert/strict'
import { contextSourcesToHistory } from '../../src/main/chat/continuity/context-source-policy.mjs'
import { completeBatches } from '../../src/main/chat/tool-batches.mjs'
import { modelToolEvidence } from '../../src/main/chat/tool-message-capture.mjs'

const route = { providerId: 'openai', model: 'gpt-6-luna' }
const call = id => ({ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path: `${id}.md` } })
const result = id => ({ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: `body of ${id}` } })
let nextId = 100
const source = (kind, turnId, extra = {}) => ({ eventId: nextId++, kind, role: kind === 'user_message' ? 'user' : 'assistant', turnId, content: '', meta: {}, ...extra })
const pendingSource = (turnId, id) => source('tool_pending', turnId,
  { meta: { contextEvidence: modelToolEvidence({ role: 'assistant', content: [call(id)] }, route) } })
const resultSource = (turnId, id) => source('tool_result', turnId,
  { meta: { contextEvidence: modelToolEvidence({ role: 'tool', content: [result(id)] }, route) } })

test('a parallel tool batch replays as one call row with its results in call order', () => {
  const turn = 'turn-parallel'
  const sources = [
    source('user_message', turn, { content: 'Generate the logo.' }),
    pendingSource(turn, 'a'), pendingSource(turn, 'b'), pendingSource(turn, 'c'), pendingSource(turn, 'd'),
    resultSource(turn, 'd'), resultSource(turn, 'b'), resultSource(turn, 'a'), resultSource(turn, 'c'),
    source('assistant_message', turn, { content: 'Saved assets/logo.png.' }),
  ]
  const rows = contextSourcesToHistory(sources)
  assert.deepEqual(rows.map(row => row.role), ['user', 'assistant', 'tool', 'tool', 'tool', 'tool', 'assistant'])
  assert.deepEqual(rows[1].content.map(part => part.toolCallId), ['a', 'b', 'c', 'd'])
  assert.deepEqual(rows.slice(2, 6).map(row => row.content[0].toolCallId), ['a', 'b', 'c', 'd'])
  assert.deepEqual(rows[1].addomHistory.mergedSourceEventIds, [sources[2].eventId, sources[3].eventId, sources[4].eventId])
  const gaps = []
  assert.equal(completeBatches(rows, gaps).length, 1)
  assert.deepEqual(gaps, [])
})

test('sequential calls still replay one call and one result at a time', () => {
  const turn = 'turn-sequential'
  const sources = [source('user_message', turn, { content: 'Read both files.' }),
    pendingSource(turn, 's1'), resultSource(turn, 's1'), pendingSource(turn, 's2'), resultSource(turn, 's2'),
    source('assistant_message', turn, { content: 'Done.' })]
  const rows = contextSourcesToHistory(sources)
  assert.deepEqual(rows.map(row => row.role), ['user', 'assistant', 'tool', 'assistant', 'tool', 'assistant'])
  assert.equal(rows[1].addomHistory.mergedSourceEventIds, undefined)
  const gaps = []
  assert.equal(completeBatches(rows, gaps).length, 2)
  assert.deepEqual(gaps, [])
})

test('calls from different turns are never merged into one row', () => {
  const sources = [source('user_message', 't1', { content: 'One.' }), pendingSource('t1', 'x1'),
    pendingSource('t2', 'x2'), resultSource('t1', 'x1'), resultSource('t2', 'x2')]
  const rows = contextSourcesToHistory(sources)
  assert.equal(rows.filter(row => row.role === 'assistant' && Array.isArray(row.content)).length, 2)
  const gaps = []
  completeBatches(rows, gaps)
  assert.ok(gaps.length > 0, 'an interleaved cross-turn batch stays a recorded gap')
})
