import test from 'node:test'
import assert from 'node:assert/strict'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { appendReasoningRound } from '../../src/renderer/store/chat/reasoning-round-text.mjs'

function createMemoryLocalStorage() {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)) },
    removeItem: (key) => { map.delete(String(key)) },
    clear: () => { map.clear() },
  }
}

async function withChatStore(testFn) {
  const prevWindow = globalThis.window
  const prevLocalStorage = globalThis.localStorage
  const localStorage = createMemoryLocalStorage()
  globalThis.window = { localStorage }
  globalThis.localStorage = localStorage
  try {
    const mod = await import(`../../src/renderer/store/useChatStore.js?rounds=${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
    const store = mod.default
    store.setState(store.getInitialState(), true)
    return await testFn({ store })
  } finally {
    globalThis.window = prevWindow
    globalThis.localStorage = prevLocalStorage
  }
}

const THREAD = 'thread-rounds'
const TURN = 'turn-rounds'
// Round 2 has no reasoning; round 3 streams in chunks; the others arrive whole at round end.
const ROUNDS = [
  { current: 'Plan the inspection.' },
  { current: '' },
  { current: 'Read the config file.', chunks: ['Read the ', 'config file.'] },
  { current: 'Confirm the result.' },
]
const EXPECTED = 'Plan the inspection.\n\n---\n\nRead the config file.\n\n---\n\nConfirm the result.'

test('appendReasoningRound joins rounds, skips empty rounds and does not repeat the last round', () => {
  assert.equal(appendReasoningRound('', 'A.'), 'A.')
  assert.equal(appendReasoningRound('A.', ''), 'A.')
  assert.equal(appendReasoningRound('A.', 'B.'), 'A.\n\n---\n\nB.')
  assert.equal(appendReasoningRound('A.\n\n---\n\nB.', 'B.'), 'A.\n\n---\n\nB.')
  assert.equal(appendReasoningRound('A.', 'A.'), 'A.')
})

test('live reasoning_done rounds and hydrated rows build the same turn reasoning', async () => {
  const live = await withChatStore(async ({ store }) => {
    const api = store.getState()
    const id = api.addAssistantPlaceholder()
    api.markStreamStarted(id, { startedAt: 1_000, threadId: THREAD, turnId: TURN })
    for (const [index, round] of ROUNDS.entries()) {
      for (const chunk of round.chunks || []) api.appendReasoning(id, chunk)
      api.finalizeReasoning(id, round.current, {
        authoritative: true,
        currentText: round.current,
        reasoningSegment: index,
      })
    }
    return store.getState().messages.find((entry) => entry.id === id)
  })
  assert.equal(live.reasoning, EXPECTED)

  const events = ROUNDS.map((round, index) => ({
    eventId: 10 + index,
    createdAt: 1_000 + index,
    kind: 'reasoning_done',
    turnId: TURN,
    content: round.current,
    meta: { threadId: THREAD, round: index + 1, current: round.current },
  }))
  // The final answer lands after the rounds (pending path) or before a later row (message path).
  const pendingPath = mapTimelineFromPersistedEvents([
    ...events,
    { eventId: 30, createdAt: 2_000, kind: 'assistant_message', turnId: TURN, content: 'Done.', meta: { threadId: THREAD } },
  ])
  const messagePath = mapTimelineFromPersistedEvents([
    { eventId: 5, createdAt: 900, kind: 'assistant_message', turnId: TURN, content: 'Done.', meta: { threadId: THREAD } },
    ...events,
  ])
  for (const mapped of [pendingPath, messagePath]) {
    const assistant = mapped.messages.find((message) => message.role === 'assistant')
    assert.equal(assistant.reasoning, EXPECTED)
    const rows = mapped.toolActivity.filter((activity) => activity.eventKind === 'reasoning_done')
    assert.deepEqual(rows.map((row) => row.detail), ['Plan the inspection.', 'Read the config file.', 'Confirm the result.'])
  }
})

test('hydrating many rounds keeps each round once, so message text grows linearly', () => {
  const roundText = (round) => `Round ${round}: ${'check the next step carefully. '.repeat(20)}`.trim()
  const events = Array.from({ length: 200 }, (_, index) => ({
    eventId: 10 + index,
    createdAt: 1_000 + index,
    kind: 'reasoning_done',
    turnId: TURN,
    content: roundText(index + 1),
    meta: { threadId: THREAD, round: index + 1, current: roundText(index + 1) },
  }))
  const mapped = mapTimelineFromPersistedEvents([
    ...events,
    { eventId: 500, createdAt: 5_000, kind: 'assistant_message', turnId: TURN, content: 'Done.', meta: { threadId: THREAD } },
  ])
  const assistant = mapped.messages.find((message) => message.role === 'assistant')
  const sum = events.reduce((total, event) => total + event.content.length, 0)
  assert.equal(assistant.reasoning.length, sum + (events.length - 1) * '\n\n---\n\n'.length)
  assert.equal(assistant.reasoning.split('\n\n---\n\n').length, 200)
})

test('a cached reasoning item follows its round as chunks arrive and is reused while untouched', async () => {
  const { buildExecutionStreamItems } = await import('../../src/renderer/components/chat/live-execution-stream-items.mjs')
  await withChatStore(async ({ store }) => {
    const api = store.getState()
    const id = api.addAssistantPlaceholder()
    api.markStreamStarted(id, { startedAt: 1_000, threadId: THREAD, turnId: TURN })
    api.appendReasoning(id, 'First round is settled.\n\n', { reasoningSegment: 0 })
    api.finalizeReasoning(id, 'First round is settled.', { authoritative: true, currentText: 'First round is settled.', reasoningSegment: 0 })
    api.appendReasoning(id, 'Second round starts ', { reasoningSegment: 1 })
    const turnBefore = store.getState().liveExecution.turnsById[TURN]
    const before = buildExecutionStreamItems(turnBefore, {}, { collapseSettled: false })
    api.appendReasoning(id, 'and keeps going.\n\n', { reasoningSegment: 1 })
    const turnAfter = store.getState().liveExecution.turnsById[TURN]
    const after = buildExecutionStreamItems(turnAfter, {}, { collapseSettled: false })

    const labelOf = (items, text) => items.find((item) => String(item.label || '').includes(text))
    assert.ok(labelOf(before, 'Second round starts'))
    assert.match(labelOf(after, 'Second round starts').label, /keeps going/)
    // The settled round's object did not change, so its built item is the same one.
    const settledId = labelOf(after, 'First round is settled').id
    const settledKey = settledId.slice('reasoning:'.length)
    assert.equal(turnAfter.reasoningById[settledKey], turnBefore.reasoningById[settledKey])
  })
})
