import test from 'node:test'
import assert from 'node:assert/strict'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'

import {
  attachTurnExecutionNotes,
  buildStoppedTurnHistoryNote,
} from '../../src/renderer/components/chat/stopped-turn-history-note.mjs'

// Steps go through the live store, which records each turn as the chat does.
function toolEvents(sessionId, toolName, toolInput, { finished = true } = {}) {
  return [
    { type: 'executing', stepId: sessionId, toolName, toolInput },
    ...(finished ? [{ type: 'result', stepId: sessionId, toolName, toolInput }] : []),
  ]
}

function buildTurn(status, activities = []) {
  let state
  let createdAt = 1000
  for (const activity of activities) {
    state = upsertLiveExecutionActivity(state, { ...activity, turnId: 'turn_stopped', createdAt: createdAt++ })
  }
  const turn = state?.turnsById?.turn_stopped || { turnId: 'turn_stopped', itemOrder: [], sessionsById: {}, reasoningById: {} }
  return { ...turn, status, activities }
}

const stoppedTurn = buildTurn('cancelled', [
  ...toolEvents('write', 'write_file', { path: 'notes/stop.txt' }),
  ...toolEvents('ping', 'run_command', { command: 'ping -n 25 127.0.0.1' }, { finished: false }),
])

test('execution context never edits authored assistant text or adds an assistant reply', () => {
  const content = '  Starting.\r\n\r\n(This reply was interrupted; its actions were not completed. Do not resume its actions unless the user asks.)  '
  const history = [{ role: 'assistant', content, addomHistory: { turnId: 'turn_stopped' } }]
  const out = attachTurnExecutionNotes(history, { turnsById: { turn_stopped: stoppedTurn } })
  assert.equal(out.length, history.length)
  assert.equal(out[0].content, content)
  assert.match(out[0].addomHistory.executionNote, /stopped before it finished/)
  const noReply = attachTurnExecutionNotes([{ role: 'user', content: 'start', addomHistory: { turnId: 'turn_stopped' } }],
    { turnsById: { turn_stopped: stoppedTurn } })
  assert.equal(noReply.length, 1)
  assert.equal(noReply[0].role, 'user')
  assert.match(noReply[0].addomHistory.executionNote, /ping/)
})

test('stopped run_command evidence does not claim terminal jobs remain running', () => {
  assert.doesNotMatch(buildStoppedTurnHistoryNote(stoppedTurn), /keeps running after a stop/)
})

test('a stopped turn is described with the actions it had already started', () => {
  const note = buildStoppedTurnHistoryNote(stoppedTurn)
  assert.match(note, /stopped before it finished/)
  assert.match(note, /file write: notes\/stop\.txt \(finished\)/)
  assert.match(note, /command: ping -n 25 127\.0\.0\.1 \(was still in progress/)
  assert.match(note, /Do not resume or repeat/)
})

test('a turn that finished normally gets no note', () => {
  assert.equal(buildStoppedTurnHistoryNote(buildTurn('completed', stoppedTurn.activities)), '')
  assert.equal(buildStoppedTurnHistoryNote(null), '')
})

test('a stopped turn with no action says so', () => {
  assert.match(buildStoppedTurnHistoryNote(buildTurn('cancelled')), /It had not run any action\./)
})

test('cancelled history retains terminal actions without exposing literal input', () => {
  let state
  let createdAt = 1000
  for (const [stepId, toolName, toolInput] of [
    ['open', 'terminal_session_open', { cwd: '.' }],
    ['answer', 'terminal_session_write', { sessionId: 'term_fixture', data: 'private prompt answer', submit: false }],
  ]) {
    state = upsertLiveExecutionActivity(state, {
      type: 'executing', turnId: 'turn_stopped', stepId, toolName, toolInput, createdAt: createdAt++,
    })
    state = upsertLiveExecutionActivity(state, {
      type: 'result', turnId: 'turn_stopped', stepId, toolName, toolInput, createdAt: createdAt++,
    })
  }
  state = upsertLiveExecutionActivity(state, {
    type: 'turn', turnId: 'turn_stopped', turnState: 'cancelled', createdAt,
  })
  const history = [{ role: 'user', content: 'start the terminal', addomHistory: { turnId: 'turn_stopped' } }]
  const [user] = attachTurnExecutionNotes(history, state)
  assert.equal(user.content, history[0].content)
  assert.match(user.addomHistory.executionNote, /Opened terminal \(finished\)/)
  assert.match(user.addomHistory.executionNote, /Wrote to terminal \(finished\)/)
  assert.doesNotMatch(user.addomHistory.executionNote, /It had not run any action|private prompt answer/)
})

test('the note follows the stopped user message when the turn left no reply', () => {
  const history = [
    { role: 'user', content: 'first', addomHistory: { turnId: 'turn_done' } },
    { role: 'assistant', content: 'done', addomHistory: { turnId: 'turn_done' } },
    { role: 'user', content: 'write then ping', addomHistory: { turnId: 'turn_stopped' } },
  ]
  const out = attachTurnExecutionNotes(history, { turnsById: { turn_stopped: stoppedTurn } })
  assert.equal(out.length, 3)
  assert.deepEqual(out.slice(0, 2), history.slice(0, 2))
  assert.equal(out[2].role, 'user')
  assert.equal(out[2].content, history[2].content)
  assert.match(out[2].addomHistory.executionNote, /ping -n 25 127\.0\.0\.1/)
  assert.equal(out[2].addomHistory.turnId, 'turn_stopped')
})

test('the note is attached separately while existing interrupted text is preserved', () => {
  const history = [
    { role: 'user', content: 'write then ping', addomHistory: { turnId: 'turn_stopped' } },
    {
      role: 'assistant',
      content: 'Starting.\n\n(This reply was interrupted; its actions were not completed. Do not resume its actions unless the user asks.)',
      addomHistory: { turnId: 'turn_stopped' },
    },
  ]
  const out = attachTurnExecutionNotes(history, { turnsById: { turn_stopped: stoppedTurn } })
  assert.equal(out.length, 2)
  assert.equal(out[1].content, history[1].content)
  assert.match(out[1].addomHistory.executionNote, /^\(This reply was stopped before it finished\./)
  assert.doesNotMatch(out[1].addomHistory.executionNote, /its actions were not completed/)
})

test('history without stopped turns is returned unchanged', () => {
  const history = [{ role: 'user', content: 'hello', addomHistory: { turnId: 'turn_done' } }]
  assert.equal(attachTurnExecutionNotes(history, { turnsById: {} }), history)
  assert.equal(attachTurnExecutionNotes(history, null), history)
})

test('Continue after the round limit receives completed action history without restarting it blindly', () => {
  const limited = buildTurn('error', [
    ...toolEvents('write', 'write_file', { path: 'app.js' }),
    { type: 'turn', reason: 'max_tool_rounds' },
  ])
  const history = [{ role: 'assistant', content: 'App built.\n\n(This reply was interrupted; its actions were not completed. Do not resume its actions unless the user asks.)', addomHistory: { turnId: 'turn_stopped' } }]
  const message = attachTurnExecutionNotes(history, { turnsById: { turn_stopped: limited } })[0]
  assert.equal(message.content, history[0].content)
  const note = message.addomHistory.executionNote
  assert.match(note, /tool-round limit/)
  assert.match(note, /file write: app\.js \(finished\)/)
  assert.match(note, /Do not resume or repeat/)
  assert.doesNotMatch(note, /its actions were not completed/)
})

test('action notes for the model stay English whatever the UI language', async (t) => {
  const { initializeRendererI18n, syncRendererUiLocale } = await import('../../src/renderer/i18n/init.mjs')
  await initializeRendererI18n({ language: 'en' })
  await syncRendererUiLocale('pt-BR')
  t.after(() => syncRendererUiLocale('en'))
  const planned = buildTurn('completed', [
    ...toolEvents('click', 'browser_action', { action: 'click', selector: '#start' }),
    ...toolEvents('plan', 'plan_direction_update', { summary: 'Ship it.' }),
  ])
  const [message] = attachTurnExecutionNotes([{ role: 'user', content: 'go', addomHistory: { turnId: 'turn_done' } }],
    { turnsById: { turn_done: planned } })
  assert.match(message.addomHistory.executionNote, /browser: Clicked on the page \(#start\) \(finished\)/)
  assert.match(message.addomHistory.executionNote, /plan: Updated plan \(finished\)/)
  assert.doesNotMatch(message.addomHistory.executionNote, /Usou|Atualizou/)
})

test('a stopped command reads the same live and rebuilt from its recorded closure', () => {
  const executing = { type: 'executing', stepId: 'turn:step:1', toolName: 'run_command', toolInput: { command: 'npm test' } }
  const stop = { type: 'turn', eventKind: 'turn_cancelled', turnState: 'cancelled', turnStatus: 'cancelled' }
  const closure = { type: 'result', stepId: 'turn:step:1', toolCallId: 'call_1', toolName: 'run_command', toolInput: { command: 'npm test' }, isError: true, decision: 'cancelled' }
  const live = buildStoppedTurnHistoryNote(buildTurn('cancelled', [executing, stop]))
  const rebuilt = buildStoppedTurnHistoryNote(buildTurn('cancelled', [executing, stop, closure]))
  assert.equal(rebuilt.match(/npm test/g).length, 1)
  assert.equal(rebuilt, live)
})
