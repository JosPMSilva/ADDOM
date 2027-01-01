import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { upsertLiveExecutionActivity } from '../../src/renderer/store/chat/live-execution-store.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

test('tool-free commentary turn folds pre-answer narration behind a quiet line above the final answer without a Completed card', async () => {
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
  assert.match(html, /data-ui="settled-work-toggle"[^>]*aria-expanded="false"/)
  assert.match(html, />Worked for 5s</)
  assert.match(html, /The answer/)
  assert.ok(html.indexOf('data-ui="settled-work-toggle"') < html.indexOf('The answer'))
  assert.doesNotMatch(html, /data-ui="live-execution-header-shell"/)
})

test('standalone completed turn without an answer keeps a noninteractive status line', async () => {
  const { default: Block } = await ssrLoadRendererModule('/components/chat/LiveExecutionStreamBlock.jsx')
  let state = upsertLiveExecutionActivity(undefined, { type: 'turn', turnId: 'turn', eventKind: 'turn_started', turnState: 'active', createdAt: 1000 })
  state = upsertLiveExecutionActivity(state, { type: 'turn', turnId: 'turn', eventKind: 'turn_completed', turnState: 'completed', createdAt: 6000 })
  const html = renderToStaticMarkup(React.createElement(Block, { turn: state.turnsById.turn }))
  assert.match(html, />Worked for 5s</)
  assert.doesNotMatch(html, /aria-expanded=/)
})

test('a turn whose card is its answer ends the same live and after a reload: its work folded, its last words shown', async () => {
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'turn_started', turnId: 'turn', createdAt: 1000, meta: { turnId: 'turn' } },
    { eventId: 2, kind: 'user_action', turnId: 'turn', createdAt: 1001, meta: { timelineAction: 'draft_plan' } },
    { eventId: 3, kind: 'assistant_commentary', turnId: 'turn', createdAt: 2000, content: 'Reading the files', meta: { round: 1 } },
    { eventId: 4, kind: 'tool_result', turnId: 'turn', createdAt: 3000, content: '{}', meta: { turnId: 'turn', stepId: 'turn:step:1', toolName: 'plan_document_write', round: 1 } },
    { eventId: 5, kind: 'assistant_commentary', turnId: 'turn', createdAt: 5000, content: 'The plan is ready for review.', meta: { round: 2 } },
    { eventId: 6, kind: 'turn_completed', turnId: 'turn', createdAt: 6000, meta: { turnId: 'turn' } },
  ])
  const render = (timeline) => renderToStaticMarkup(React.createElement(Timeline, {
    notices: [], visibleTimelineLength: timeline.length, timelineBlocks: buildTimelineBlocks(timeline),
    liveExecutionTurns: mapped.liveExecution.turnsById, configuredProvidersCount: 1,
  }))
  const reply = { id: 'reply', role: 'assistant', content: '', status: 'done', streamMeta: { turnId: 'turn' } }
  for (const timeline of [mapped.timeline, [...mapped.timeline, { id: 'message:reply', kind: 'message', message: reply, createdAt: 1002 }]]) {
    const html = render(timeline)
    assert.match(html, /data-ui="settled-work-toggle"[^>]*aria-expanded="false"/)
    assert.match(html, /data-terminal-answer="true"/)
    assert.match(html, /The plan is ready for review\./)
    assert.doesNotMatch(html, /data-ui="live-execution-header-shell"/)
  }
})
