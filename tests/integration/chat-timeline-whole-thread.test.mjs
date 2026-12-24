import assert from 'node:assert/strict'
import test from 'node:test'
import { buildChatTimelineViewModel, buildTimelineBlocksWithMeta, buildTimelineTurnIndex, createTimelineTurnIndexer } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { resolveTimelineMessageBlocks } from '../../src/renderer/components/chat/stable-timeline-message-blocks.mjs'
import { appendTimelineRow } from '../../src/renderer/store/chat/use-chat-store-helpers.mjs'
import { trimTurnBucket } from '../../src/renderer/store/chat/live-execution-store-reasoning.mjs'

const tool = (turnId, index) => ({ id: `${turnId}-tool-${index}`, kind: 'tool', activity: { id: `${turnId}-tool-${index}`, turnId, type: 'tool' } })
const turn = (id, tools) => [
  { id: `q-${id}`, kind: 'message', message: { id: `q-${id}`, role: 'user', content: `Request ${id}` } },
  { id: `a-${id}`, kind: 'message', message: { id: `a-${id}`, role: 'assistant', content: `Answer ${id}`, streamMeta: { turnId: id } } },
  ...Array.from({ length: tools }, (_, index) => tool(id, index)),
]

test('a thread of any length keeps every request, answer and step', () => {
  const timeline = Array.from({ length: 12 }, (_, index) => turn(`turn-${index}`, 1000)).flat()
  const view = buildChatTimelineViewModel(appendTimelineRow(timeline, tool('turn-11', 1000)))
  const messages = view.timelineBlocks.filter((block) => block.entry?.kind === 'message').map((block) => block.entry.message.id)
  assert.equal(messages.length, 24)
  assert.equal(messages[0], 'q-turn-0')
  assert.equal(view.timelineBlocks.find((block) => block.turnId === 'turn-0').activities.length, 1000)
  assert.equal(view.timelineBlocks.find((block) => block.turnId === 'turn-11').activities.length, 1001)
})

test('a new event rebuilds only the turn it belongs to', () => {
  const timeline = [...turn('settled', 3), ...turn('live', 2)]
  const before = buildTimelineTurnIndex(timeline)
  const after = buildTimelineTurnIndex([...timeline, tool('live', 2)], before)
  assert.equal(after.activitiesByTurn.get('settled'), before.activitiesByTurn.get('settled'))
  assert.equal(after.fileChangesByTurn.get('settled'), before.fileChangesByTurn.get('settled'))
  assert.notEqual(after.activitiesByTurn.get('live'), before.activitiesByTurn.get('live'))
  assert.equal(after.activitiesByTurn.get('live').length, 3)
})

test('a finished long turn keeps all its events and command output', () => {
  const eventOrder = Array.from({ length: 600 }, (_, index) => `event-${index}`)
  const sessionOrder = Array.from({ length: 150 }, (_, index) => `session-${index}`)
  const settled = trimTurnBucket({
    turnId: 'long', threadId: 'thread', status: 'done', eventOrder,
    eventsById: Object.fromEntries(eventOrder.map((id) => [id, { id, kind: 'tool_result' }])),
    sessionOrder,
    sessionsById: Object.fromEntries(sessionOrder.map((id) => [id, { id, status: 'done', output: { stdout: { text: 'kept' } } }])),
  })
  assert.equal(settled.eventOrder.filter((id) => id.startsWith('event-')).length, 600)
  assert.equal(settled.sessionsById['session-0'].output.stdout.text, 'kept')
})

test('a settled turn keeps its message and row arrays while another turn grows, so its memoized row skips', () => {
  const indexTurns = createTimelineTurnIndexer()
  const settledTurn = (blocks) => {
    const reply = blocks.find((block) => block.entry?.message?.id === 'a-settled')
    const runbook = blocks.find((block) => block.kind === 'runbook' && block.turnId === 'settled')
    return { message: reply.entry.message, activities: runbook.activities, fileChanges: runbook.fileChanges }
  }
  const viewOf = (timeline, streamingMessage) => {
    const { blocks } = buildTimelineBlocksWithMeta(timeline, { turnIndex: indexTurns(timeline) })
    return settledTurn(resolveTimelineMessageBlocks(blocks, streamingMessage))
  }
  const before = [...turn('settled', 2), ...turn('live', 1)]
  const after = appendTimelineRow(before, tool('live', 1))
  const first = viewOf(before, { id: 'a-live', status: 'streaming', content: 'Ans' })
  const second = viewOf(after, { id: 'a-live', status: 'streaming', content: 'Answer so far' })
  assert.ok(Object.is(first.message, second.message))
  assert.ok(Object.is(first.activities, second.activities))
  assert.ok(Object.is(first.fileChanges, second.fileChanges))
})
