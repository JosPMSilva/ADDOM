import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AGENT_CONVERSATION_REFRESH_MS,
  AGENT_CONVERSATION_STREAM_REFRESH_MS,
  conversationRefreshDelay,
  createConversationRefreshScheduler,
} from '../../src/renderer/components/agents/agent-conversation-refresh-gate.mjs'

test('only events of the opened conversation refresh it, streamed text at a slower pace', () => {
  const nodes = new Set(['node_open', 'node_followup'])
  assert.equal(conversationRefreshDelay({ nodeId: 'node_other', kind: 'agent_tool_completed' }, nodes), null)
  assert.equal(conversationRefreshDelay({ kind: 'agent_tool_completed' }, nodes), null)
  assert.equal(conversationRefreshDelay({ nodeId: 'node_open', kind: 'agent_assistant_delta' }, nodes), AGENT_CONVERSATION_STREAM_REFRESH_MS)
  assert.equal(conversationRefreshDelay({ nodeId: 'node_followup', kind: 'agent_tool_completed' }, nodes), AGENT_CONVERSATION_REFRESH_MS)
})

test('a burst of streamed events is one refresh, and a later event moves it forward', () => {
  let clock = 0
  const timers = new Map()
  let next = 0
  let refreshes = 0
  const scheduler = createConversationRefreshScheduler(() => { refreshes += 1 }, {
    setTimer: (callback, ms) => { next += 1; timers.set(next, { callback, at: clock + ms }); return next },
    clearTimer: (id) => timers.delete(id),
    now: () => clock,
  })
  for (let index = 0; index < 200; index += 1) scheduler.request(AGENT_CONVERSATION_STREAM_REFRESH_MS)
  assert.equal(timers.size, 1)
  clock = 100
  scheduler.request(AGENT_CONVERSATION_REFRESH_MS)
  assert.equal(timers.size, 1)
  const [[id, timer]] = [...timers]
  assert.equal(timer.at, 160)
  timers.delete(id)
  timer.callback()
  assert.equal(refreshes, 1)
})
