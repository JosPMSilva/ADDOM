import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

test('reloaded Plan action shows its own marker before its 45-second status card', async () => {
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'assistant_message', turnId: 'prior-turn', content: 'Previous final answer', createdAt: 1000 },
    { eventId: 2, kind: 'turn_started', turnId: 'action-turn', createdAt: 2000, meta: { turnId: 'action-turn' } },
    { eventId: 3, kind: 'user_action', turnId: 'action-turn', createdAt: 2001, meta: { timelineAction: 'draft_plan' } },
    { eventId: 4, kind: 'tool_result', turnId: 'action-turn', createdAt: 4000, meta: { turnId: 'action-turn', stepId: 'read-plan', toolName: 'plan_read', decision: 'approved', input: { plan_id: 'plan' } } },
    { eventId: 5, kind: 'turn_completed', turnId: 'action-turn', createdAt: 47000, meta: { turnId: 'action-turn' } },
  ])
  const html = renderToStaticMarkup(React.createElement(Timeline, {
    notices: [], visibleTimelineLength: mapped.timeline.length,
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    configuredProvidersCount: 1,
  }))
  const replyAt = html.indexOf('Previous final answer')
  const markerAt = html.indexOf('Create implementation plan')
  const durationAt = html.indexOf('>Worked for 45s<')
  assert.ok(replyAt >= 0 && markerAt > replyAt && durationAt > markerAt, html)
  assert.equal((html.match(/data-ui="chat-user-action"/g) || []).length, 1)
})

test('a reloaded Revise plan marker lists the review comments it sent', async () => {
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const mapped = mapTimelineFromPersistedEvents([
    { eventId: 1, kind: 'turn_started', turnId: 'revise-turn', createdAt: 2000, meta: { turnId: 'revise-turn' } },
    { eventId: 2, kind: 'user_action', turnId: 'revise-turn', createdAt: 2001, meta: {
      timelineAction: 'revise_plan',
      reviewNotes: [
        { instruction: 'Explain the failure boundary.', excerpt: 'Preserve this paragraph.' },
        { instruction: 'Name the <tests> to run.', excerpt: '' },
      ],
    } },
    { eventId: 3, kind: 'turn_completed', turnId: 'revise-turn', createdAt: 9000, meta: { turnId: 'revise-turn' } },
  ])
  const html = renderToStaticMarkup(React.createElement(Timeline, {
    notices: [], visibleTimelineLength: mapped.timeline.length,
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    configuredProvidersCount: 1,
  }))
  assert.ok(html.includes('Revise implementation plan'), html)
  assert.equal((html.match(/data-ui="chat-user-action-review-notes"/g) || []).length, 1)
  assert.ok(html.indexOf('Preserve this paragraph.') < html.indexOf('Explain the failure boundary.'))
  assert.ok(html.includes('Name the &lt;tests&gt; to run.'))
  assert.equal((html.match(/<li/g) || []).length, 2)
})
