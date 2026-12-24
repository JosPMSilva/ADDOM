import test from 'node:test'
import assert from 'node:assert/strict'

import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { getCollapsedReasoningBlocks } from '../../src/renderer/store/chat/live-execution-store-reasoning.mjs'

// A long build turn stores one reasoning_done per model round. `current` is that round's thought (empty
// when the round had none) and `full` is every thought of the turn so far. Past the visible cap, older
// thoughts move to the turn's archive.
const THREAD_ID = 'thread-archive-cost'
const TURN_ID = 'turn-archive-cost'
const ROUNDS = 300

function thoughtText(round) {
  const body = Array.from({ length: 12 }, (_, line) => `Step ${round}.${line}: check \`src/file-${line}.mjs\` and **compare** the output.`).join(' ')
  return `**Inspecting part ${round}**\n\n${body}`
}

function hasThought(round) {
  return round % 3 !== 2
}

function buildEvents() {
  const events = [{ eventId: 1, kind: 'turn_started', turnId: TURN_ID, threadId: THREAD_ID, createdAt: 1_000, meta: { threadId: THREAD_ID, turnId: TURN_ID } }]
  let eventId = 2
  const fullParts = []
  for (let round = 0; round < ROUNDS; round += 1) {
    const current = hasThought(round) ? thoughtText(round) : ''
    if (current) fullParts.push(current)
    const meta = { threadId: THREAD_ID, turnId: TURN_ID, providerId: 'openai', assistantMessageId: 'assistant-archive', round: round + 1, reasoningSegment: round }
    const createdAt = 2_000 + round * 10
    if (current) events.push({ eventId: eventId++, kind: 'execution_reasoning_chunk', turnId: TURN_ID, threadId: THREAD_ID, content: current, createdAt, meta })
    events.push({
      eventId: eventId++,
      kind: 'reasoning_done',
      turnId: TURN_ID,
      threadId: THREAD_ID,
      content: current,
      createdAt: createdAt + 1,
      meta: { ...meta, current, full: fullParts.join('\n\n') },
    })
    const toolMeta = { threadId: THREAD_ID, turnId: TURN_ID, stepId: `${TURN_ID}:step:${round + 1}`, toolCallId: `call_${round}`, toolName: 'read_file', startedAt: createdAt + 2 }
    events.push({ eventId: eventId++, kind: 'tool_execution_started', turnId: TURN_ID, threadId: THREAD_ID, content: '', createdAt: createdAt + 2, meta: toolMeta })
    events.push({ eventId: eventId++, kind: 'tool_result', turnId: TURN_ID, threadId: THREAD_ID, content: `file ${round}`, createdAt: createdAt + 3, meta: { ...toolMeta, finishedAt: createdAt + 3 } })
  }
  events.push({
    eventId: eventId++,
    kind: 'turn_completed',
    turnId: TURN_ID,
    threadId: THREAD_ID,
    createdAt: 9_000_000,
    meta: { threadId: THREAD_ID, turnId: TURN_ID, state: 'completed', status: 'ok' },
  })
  return events
}

function hydrateTurn() {
  const hydrated = mapTimelineFromPersistedEvents(buildEvents(), { threadId: THREAD_ID })
  return hydrated.liveExecution.turnsById[TURN_ID]
}

test('a round with no thought of its own never takes the turn-wide reasoning as its thought', () => {
  const turn = hydrateTurn()
  const visible = turn.eventOrder
    .map((id) => turn.eventsById[id])
    .filter((event) => event?.kind === 'reasoning' && event.archived !== true)
  const details = [...getCollapsedReasoningBlocks(turn), ...visible].map((block) => block.detail)
  const expected = Array.from({ length: ROUNDS }, (_, round) => round).filter(hasThought).map(thoughtText)
  // The turn-wide text grows with every round; taking it as a thought stored megabytes for one long turn.
  assert.deepEqual(details, expected)
})

test('turn copies share the archived blocks instead of rebuilding each one', () => {
  const turn = hydrateTurn()
  assert.ok(turn.collapsedReasoningCount > 0, 'older thoughts move to the archive')
  const blocks = getCollapsedReasoningBlocks(turn)
  assert.equal(blocks.length, turn.collapsedReasoningCount)
  // Rebuilding every archived block on each event of a running turn made a 7,000-event thread take 31 s.
  assert.ok(blocks.every((block, index) => block === turn.collapsedReasoningBlocks[index]))
  assert.equal(blocks[0].detail, thoughtText(0))
  assert.equal(blocks[0].status, 'done')
})
