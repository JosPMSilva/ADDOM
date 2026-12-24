import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

test('tool-free commentary turn keeps one Completed status and duration after reload', async () => {
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'turn_started', turnId: 'turn', createdAt: 1000, meta: { turnId: 'turn' } },
    { eventId: 2, kind: 'user_message', turnId: 'turn', createdAt: 1001, content: 'Explain this snippet' },
    { eventId: 3, kind: 'assistant_commentary', turnId: 'turn', createdAt: 2000, content: 'Checking the snippet' },
    { eventId: 4, kind: 'assistant_message', turnId: 'turn', createdAt: 6000, content: 'The answer' },
    { eventId: 5, kind: 'turn_completed', turnId: 'turn', createdAt: 6000, meta: { turnId: 'turn' } },
  ])
  const html = renderToStaticMarkup(React.createElement(Timeline, {
    notices: [], visibleTimelineLength: mapped.timeline.length,
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    configuredProvidersCount: 1,
  }))
  assert.equal((html.match(/data-live-execution-stream-root="true"/g) || []).length, 1)
  assert.match(html, />Completed</)
  assert.match(html, />5s</)
})

test('live completed turn without tools or reasoning still has a noninteractive status header', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  let state = upsertLiveExecutionActivity(undefined, { type: 'turn', turnId: 'turn', eventKind: 'turn_started', turnState: 'active', createdAt: 1000 })
  state = upsertLiveExecutionActivity(state, { type: 'turn', turnId: 'turn', eventKind: 'turn_completed', turnState: 'completed', createdAt: 6000 })
  const html = renderToStaticMarkup(React.createElement(Block, { turn: state.turnsById.turn }))
  assert.match(html, />Completed</)
  assert.match(html, />5s</)
  assert.doesNotMatch(html, /aria-expanded=/)
})
