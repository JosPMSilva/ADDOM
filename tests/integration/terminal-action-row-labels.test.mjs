import test from 'node:test'
import assert from 'node:assert/strict'

import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { resolveTerminalActionLabel } from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'

let clock = 1000

function runTool(state, stepId, toolName, toolInput, { finished = true } = {}) {
  clock += 1000
  let next = upsertLiveExecutionActivity(state, {
    type: 'executing', eventKind: 'tool_executing', turnId: 'turn', stepId, createdAt: clock, toolName, toolInput,
  })
  if (finished) {
    next = upsertLiveExecutionActivity(next, {
      type: 'result', decision: 'approved', turnId: 'turn', stepId, createdAt: clock + 500, toolName, toolInput,
    })
  }
  return next
}

test('terminal actions without a command are named by what they did', () => {
  let state = runTool(undefined, 'open', 'terminal_session_open', toToolEventInput('terminal_session_open', { cwd: '.' }))
  state = runTool(state, 'wait', 'terminal_session_wait_for_output', toToolEventInput('terminal_session_wait_for_output', { sessionId: 'term_fixture', text: 'READY' }))
  state = runTool(state, 'answer', 'terminal_session_write', toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'y' }))
  state = runTool(state, 'read', 'terminal_session_read_snapshot', toToolEventInput('terminal_session_read_snapshot', { sessionId: 'term_fixture' }), { finished: false })

  const labels = Object.fromEntries(
    buildExecutionStreamItems(state.turnsById.turn, { tools: true })
      .flatMap((row) => (row.kind === 'cluster' ? row.items : [row]))
      .map((row) => [row.sessionId.split(':').pop(), row.label]),
  )
  assert.equal(labels.open, 'Opened terminal')
  assert.equal(labels.wait, 'Waited for terminal output')
  assert.equal(labels.answer, 'Wrote to terminal')
  assert.equal(labels.read, 'Reading terminal output')
})

test('a submitted terminal command keeps its command as the row label', () => {
  const state = runTool(undefined, 'cmd', 'terminal_session_write', toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'git status', submit: true }))
  const [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.match(row.label, /git status/)
  assert.doesNotMatch(row.label, /Wrote to terminal/)
})

test('a wait for a pattern is not shown as a command named after the pattern', () => {
  let state = runTool(undefined, 'cmd', 'terminal_session_write', toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'npm start', submit: true }))
  state = runTool(state, 'wait', 'terminal_session_wait_for_output', toToolEventInput('terminal_session_wait_for_output', { sessionId: 'term_fixture', pattern: 'READY_S2', timeoutMs: 15000 }))
  const labels = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
    .flatMap((row) => (row.kind === 'cluster' ? row.items : [row]))
    .map((row) => row.label)
  assert.equal(labels.length, 2)
  assert.match(labels[0], /npm start/)
  assert.equal(labels[1], 'Waited for terminal output')
})

test('failed, stopped and unknown terminal actions keep the shared wording', () => {
  assert.equal(resolveTerminalActionLabel('open', 'failed'), '')
  assert.equal(resolveTerminalActionLabel('open', 'cancelled'), '')
  assert.equal(resolveTerminalActionLabel('list', 'succeeded'), '')
  assert.equal(resolveTerminalActionLabel('', 'succeeded'), '')
})

test('the stored event keeps the text of a terminal write only for a submitted command', () => {
  const literal = toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'hunter2' })
  assert.equal(literal.data_preview, undefined)
  assert.equal(literal.submit, undefined)
  assert.equal(literal.dataBytes, 7)
  assert.doesNotMatch(JSON.stringify(literal), /hunter2/)

  const submitted = toToolEventInput('terminal_session_write', { sessionId: 'term_fixture', data: 'npm test\r' })
  assert.equal(submitted.submit, true)
  assert.match(submitted.data_preview, /npm test/)
})

test('a failed terminal action with no command to name says why it failed', () => {
  const toolInput = toToolEventInput('terminal_session_open', { cwd: 'gone' })
  let state = upsertLiveExecutionActivity(undefined, {
    type: 'executing', eventKind: 'tool_executing', turnId: 'turn', stepId: 'open', createdAt: 1, toolName: 'terminal_session_open', toolInput,
  })
  state = upsertLiveExecutionActivity(state, {
    type: 'result', decision: 'approved', isError: true, turnId: 'turn', stepId: 'open', createdAt: 2, toolName: 'terminal_session_open', toolInput,
    result: 'Tool error: Terminal not opened. Folder not found: gone\nmore',
  })
  const [row] = buildExecutionStreamItems(state.turnsById.turn, { tools: true })
  assert.equal(row.label, 'Command failed · Terminal not opened. Folder not found: gone')
})
