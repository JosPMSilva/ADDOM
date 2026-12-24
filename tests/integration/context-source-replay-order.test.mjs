import test from 'node:test'
import assert from 'node:assert/strict'
import { contextSourcesToHistory } from '../../src/main/chat/continuity/context-source-policy.mjs'

const source = (eventId, message) => ({ eventId, turnId: 't', kind: 'tool_step', role: 'assistant', content: '', meta: { contextEvidence: { message } } })
const call = source(2, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'a', toolName: 'read_file', input: {} }] })
const result = source(1, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a', output: 'ok' }] })

test('a tool result recorded before its call replays as quoted evidence, not as a paired result', () => {
  const rows = contextSourcesToHistory([result, call])
  assert.equal(rows[0].role, 'assistant')
  assert.match(rows[0].content, /historical data/)
})

test('a result recorded after its call still replays as a native pair', () => {
  const rows = contextSourcesToHistory([{ ...call, eventId: 1 }, { ...result, eventId: 2 }])
  assert.deepEqual(rows.map(row => row.role), ['assistant', 'tool'])
})

test('an out-of-order pair leaves no open batch: the call is evidence too', async () => {
  const { assembleContext } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const rows = contextSourcesToHistory([result, call])
  assert.equal(rows.length, 2)
  assert.ok(rows.every(row => typeof row.content === 'string'))
  assert.match(rows[0].content, /historical data/)
  assert.match(rows[1].content, /historical data/)
  const assembled = assembleContext({ systemMessages: [{ role: 'system', content: 'Runtime' }], recentMessages: rows,
    currentMessages: [{ role: 'user', content: 'Continue' }],
    budget: { modelWindowTokens: 1000000, outputReserveTokens: 1000, inputCeilingTokens: 500000 } })
  assert.equal(assembled.status, 'ready')
})

test('a call held only by a row the replay leaves out does not make its result look paired', () => {
  const skipped = { ...call, eventId: 1, kind: 'browser_action' }
  const rows = contextSourcesToHistory([skipped, { ...result, eventId: 2 }])
  assert.equal(rows.length, 1)
  assert.match(rows[0].content, /historical data/)
})

test('both passes read the same snapshot when a row carries a native capture and an older history snapshot', () => {
  const capture = { message: { role: 'assistant', content: [{ type: 'text', text: 'Reading.' }] } }
  const both = { ...call, eventId: 1, kind: 'assistant_message', meta: { assistantNativeCapture: capture, modelHistorySnapshot: call.meta.contextEvidence } }
  const rows = contextSourcesToHistory([both, { ...result, eventId: 2 }])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].content[0].text, 'Reading.')
  assert.match(rows[1].content, /historical data/)
})
