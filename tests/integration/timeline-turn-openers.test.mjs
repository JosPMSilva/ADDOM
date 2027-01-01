import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildTimelineBlocks } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

after(closeViteSsrLoader)

async function renderThread(events) {
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const mapped = mapTimelineFromPersistedEvents(events)
  return renderToStaticMarkup(React.createElement(Timeline, {
    notices: [], visibleTimelineLength: mapped.timeline.length,
    timelineBlocks: buildTimelineBlocks(mapped.timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    configuredProvidersCount: 1,
  }))
}

const actionTurn = (turnId, timelineAction) => [
  { eventId: 1, kind: 'turn_started', turnId, createdAt: 1000, meta: { turnId } },
  { eventId: 2, kind: 'user_action', turnId, createdAt: 1001, content: 'opening text for the model', meta: { timelineAction } },
  { eventId: 3, kind: 'tool_result', turnId, createdAt: 2000, meta: { turnId, stepId: 'read', toolName: 'read_file', decision: 'approved', input: { path: 'a.txt' } } },
  { eventId: 4, kind: 'assistant_message', turnId, content: 'Done.', createdAt: 3000 },
  { eventId: 5, kind: 'turn_completed', turnId, createdAt: 3001, meta: { turnId } },
]

test('a plan button the user pressed shows as a user bubble, not a grey label', async () => {
  const html = await renderThread(actionTurn('implement-turn', 'implement_plan'))
  assert.equal((html.match(/data-ui="chat-user-action"/g) || []).length, 1)
  assert.match(html, /bg-chat-user-surface[^"]*"><div>Implement plan<\/div>/)
  assert.ok(!html.includes('You chose'), html)
})

test('a turn ADDOM started itself has no user row and opens its stream with the reason', async () => {
  for (const [action, label] of [['helpers_finished', 'Helpers reported'], ['command_finished', 'Background command finished']]) {
    const turnId = `wake-${action}`
    const html = await renderThread(actionTurn(turnId, action))
    assert.equal((html.match(/data-ui="chat-user-action"/g) || []).length, 0, html)
    assert.ok(!html.includes('You chose') && !html.includes('Helpers finished') && !html.includes('>Command finished<'), html)
    const reasonAt = html.indexOf('data-ui="execution-turn-reason"')
    assert.ok(reasonAt >= 0, html)
    assert.ok(html.indexOf(label, reasonAt) > reasonAt, html)
    // The reason is the stream's first row, before the tool it ran.
    const toolAt = html.indexOf('a.txt')
    assert.ok(toolAt < 0 || toolAt > reasonAt, html)
  }
})

test('a wake turn shows its reason while it happens, not only once it is read back', async () => {
  const { ChatPanelTimelineArea: Timeline } = await ssrLoadRendererModule('/components/chat/ChatPanelTimelineArea.jsx')
  const mapped = mapTimelineFromPersistedEvents(actionTurn('wake-now', 'command_finished'))
  // A message sent in this session has the turn's id as its own and no stream facts yet.
  const timeline = mapped.timeline.map((row) => (row.message?.timelineAction
    ? { ...row, id: 'wake-now', message: { ...row.message, id: 'wake-now', streamMeta: undefined } } : row))
  const html = renderToStaticMarkup(React.createElement(Timeline, {
    notices: [], visibleTimelineLength: timeline.length,
    timelineBlocks: buildTimelineBlocks(timeline), liveExecutionTurns: mapped.liveExecution.turnsById,
    configuredProvidersCount: 1,
  }))
  assert.match(html, /data-ui="execution-turn-reason"[^>]*>Background command finished</)
})

test('a wake turn the user let start from the paused notice shows its button as their bubble and no reason row', async () => {
  const html = await renderThread(actionTurn('continue-turn', 'continue_helpers'))
  assert.match(html, /bg-chat-user-surface[^"]*"><div>Use the result<\/div>/)
  assert.ok(!html.includes('data-ui="execution-turn-reason"'), html)
})

test('the paused notice\'s Continue marks the next wake turn as the user\'s', async () => {
  const { default: store } = await ssrLoadRendererModule('/store/useBackgroundHelperWakeStore.js')
  const { resolveWakeTurnPayload, HELPER_WAKE_TEXT, COMMAND_WAKE_TEXT } = await ssrLoadRendererModule('/components/chat/use-background-helper-wake.mjs')
  const wake = store.getState()
  const threadId = 'thread_continue_owner'
  wake.turnStarted(threadId, 'turn_a')
  wake.turnEnded(threadId, 'failed', 'turn_a')
  wake.commandFinished(threadId, 'bg-1')
  assert.equal(resolveWakeTurnPayload(wake.getThread(threadId)).timelineAction, 'command_finished')
  wake.release(threadId, { byUser: true })
  assert.deepEqual(resolveWakeTurnPayload(wake.getThread(threadId)), { text: COMMAND_WAKE_TEXT, timelineAction: 'continue_helpers' })
  // The next wake ADDOM starts on its own is ADDOM's again.
  wake.markWaking(threadId)
  assert.equal(wake.getThread(threadId).releasedByUser, false)
  // A release that is not the user's (a model change) keeps the turn ADDOM's.
  wake.release(threadId)
  assert.equal(resolveWakeTurnPayload({ ...wake.getThread(threadId), pending: ['h1'], pendingKinds: { h1: 'helper' } }).text, HELPER_WAKE_TEXT)
  assert.equal(resolveWakeTurnPayload({ ...wake.getThread(threadId), pending: ['h1'], pendingKinds: { h1: 'helper' } }).timelineAction, 'helpers_finished')
})
