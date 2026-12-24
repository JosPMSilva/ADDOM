import test from 'node:test'
import assert from 'node:assert/strict'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { stopCurrentTurnOptimistically } from '../../src/renderer/components/chat/chat-panel-stop-turn.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { after } from 'node:test'

after(closeViteSsrLoader)

test('reloaded cancelled turn stays after its own prompt and keeps its six-second duration', () => {
  const turnId = 'cancelled-turn'
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'turn_started', turnId, createdAt: 1000, meta: { turnId } },
    { eventId: 2, kind: 'user_message', turnId, createdAt: 1010, content: 'Add tests' },
    { eventId: 3, kind: 'turn_cancelled', turnId, createdAt: 7000, meta: { turnId } },
    { eventId: 4, kind: 'user_message', turnId: 'later-turn', createdAt: 8000, content: 'Create a plan' },
  ])
  const blocks = buildTimelineBlocks(mapped.timeline)
  assert.equal(blocks[0]?.entry?.message?.content, 'Add tests')
  assert.equal(blocks[1]?.turnId, turnId)
  assert.equal(blocks[2]?.entry?.message?.content, 'Create a plan')
  const turn = mapped.liveExecution.turnsById[turnId]
  assert.equal(turn.completedAt - turn.createdAt, 6000)
})

test('later activity and another completed turn cannot extend a cancelled turn duration', () => {
  let state = upsertLiveExecutionActivity(undefined, {
    turnId: 'cancelled-turn',
    type: 'turn',
    eventKind: 'turn_started',
    turnState: 'started',
    createdAt: 1000,
  })
  state = upsertLiveExecutionActivity(state, {
    turnId: 'cancelled-turn',
    type: 'turn',
    eventKind: 'turn_cancelled',
    turnState: 'cancelled',
    createdAt: 7000,
  })
  state = upsertLiveExecutionActivity(state, {
    turnId: 'cancelled-turn',
    type: 'result',
    toolName: 'run_command',
    createdAt: 395000,
  })
  state = upsertLiveExecutionActivity(state, {
    turnId: 'later-turn',
    type: 'turn',
    eventKind: 'turn_completed',
    turnState: 'completed',
    createdAt: 396000,
  })
  const turn = state.turnsById['cancelled-turn']
  assert.equal(turn.status, 'cancelled')
  assert.equal(turn.completedAt - turn.createdAt, 6000)
})

test('optimistic Stop preserves partial answer text and reports cancellation as turn state', () => {
  const finalized = []
  const activities = []
  stopCurrentTurnOptimistically({
    activeThreadId: 'thread',
    streamingMessage: { id: 'message', content: 'Partial answer', streamMeta: { turnId: 'turn' } },
    finalizeMessage: (...args) => finalized.push(args),
    pushToolActivity: (activity) => activities.push(activity),
  })
  assert.equal(finalized[0][1], 'Partial answer')
  assert.equal(finalized[0][2].cancelled, true)
  assert.equal(activities[0].turnState, 'cancelled')
})

test('cancelled header uses its terminal timestamp instead of later tool metadata', async () => {
  const { default: Header } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamHeader.jsx')
  const html = renderToStaticMarkup(
    React.createElement(Header, {
      t: (_key, options) => options.defaultValue,
      statusLabel: 'Cancelled',
      turn: { createdAt: 1000, completedAt: 7000, updatedAt: 395000 },
      isLiveTurn: false,
    }),
  )
  assert.match(html, />6s</)
  assert.doesNotMatch(html, />6m/)
})

test('live reply-less turn with a user message ID stays after that prompt', () => {
  const blocks = buildTimelineBlocks([
    { id: 'prompt', kind: 'message', message: { id: 'live-turn', role: 'user', content: 'Add tests' } },
    { id: 'start', kind: 'tool', activity: { turnId: 'live-turn', eventKind: 'turn_started' } },
  ])
  assert.equal(blocks[0].entry.message.role, 'user')
  assert.equal(blocks[1].turnId, 'live-turn')
})

test('stopped turn settles to the quiet line with a fixed duration and no stored stop prose', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'turn_started', turnId: 'stopped', createdAt: 1000, meta: { turnId: 'stopped' } },
    { eventId: 2, kind: 'user_message', turnId: 'stopped', createdAt: 1010, content: 'Run the command.' },
    {
      eventId: 3,
      kind: 'turn_cancelled',
      turnId: 'stopped',
      createdAt: 7000,
      content: 'Stop requested: Stop requested. Stopping after current action.',
      meta: { turnId: 'stopped' },
    },
  ])
  const html = renderToStaticMarkup(
    React.createElement(Block, { turn: mapped.liveExecution.turnsById.stopped, isLiveTurn: false }),
  )
  assert.match(html, /data-quiet="true"/)
  assert.match(html, />Stopped by you<[^]*>6s</)
  assert.doesNotMatch(html, /role="group"|aria-hidden="true">Stopped by you/)
  assert.doesNotMatch(html, /Stop requested|Stopping after current action|Cancelled/)
  assert.equal(mapped.messages.filter((message) => message.role === 'assistant').length, 0)
})

test('a stopped header names its status and uses the last update when no completion timestamp exists', async () => {
  const { default: Header } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamHeader.jsx')
  const html = renderToStaticMarkup(React.createElement(Header, {
    t: (_key, options) => options.defaultValue,
    statusLabel: 'Stopped by you',
    turn: { status: 'cancelled', createdAt: 1000, updatedAt: 7000 },
    isLiveTurn: false, canExpand: true, expanded: false,
  }))
  assert.match(html, />Stopped by you<[^]*>6s</)
  assert.match(html, /class="sr-only">Show execution details</)
  assert.doesNotMatch(html, /role="group"/)
})
