import test from 'node:test'
import assert from 'node:assert/strict'
import { createTurnEndNotifications, turnEndKind } from '../../src/renderer/components/turn-end-notifications.mjs'

function setup({ needsAttention = true, enabled = true, ownNotice = false } = {}) {
  const state = { needsAttention, enabled, notified: [], dismissed: [], opened: [], timers: new Map() }
  let next = 0
  const notifications = createTurnEndNotifications({
    needsAttention: () => state.needsAttention,
    isEnabled: () => state.enabled,
    hasOwnNotice: (threadId, turnId) => ownNotice && threadId === 't1' && turnId === 'u1',
    notify: (notification) => state.notified.push(notification),
    dismiss: (id) => state.dismissed.push(id),
    openThread: (target) => state.opened.push(target),
    translate: (_key, { defaultValue }) => defaultValue,
    setTimer: (run) => { state.timers.set(++next, run); return next },
    clearTimer: (timer) => state.timers.delete(timer),
  })
  const settle = () => { const runs = [...state.timers.values()]; state.timers.clear(); for (const run of runs) run() }
  notifications.setThreads([{ id: 't1', title: 'Best nights', projectId: 'p1' }])
  return { state, notifications, settle }
}
const end = (over = {}) => ({ threadId: 't1', turnId: 'u1', state: 'completed', status: 'completed', ...over })

test('a finished, a failed and a questioning end are told apart, and a stopped turn is none of them', () => {
  assert.equal(turnEndKind(end()), 'finished')
  assert.equal(turnEndKind(end({ status: 'error' })), 'failed')
  assert.equal(turnEndKind(end({ stopReason: 'question_user' })), 'question')
  assert.equal(turnEndKind(end({ state: 'cancelled', status: 'cancelled' })), '')
  assert.equal(turnEndKind(end({ state: 'started' })), '')
})

test('a turn that ends in the background is announced with its thread, and the click opens it', () => {
  const { state, notifications, settle } = setup()
  notifications.onTurnState(end())
  assert.equal(state.notified.length, 0)
  settle()
  assert.deepEqual(state.notified, [{ id: 'turn-end:t1', title: 'ADDOM finished', body: 'Best nights' }])
  notifications.onClick('approval_1')
  assert.equal(state.opened.length, 0)
  notifications.onClick('turn-end:t1')
  assert.deepEqual(state.opened, [{ threadId: 't1', threadProjectId: 'p1' }])
})

test('the thread keeps its name and project after another project is opened', () => {
  const { state, notifications, settle } = setup()
  notifications.setThreads([{ id: 't2', title: 'Other', projectId: 'p2' }])
  notifications.onTurnState(end())
  settle()
  assert.equal(state.notified[0].body, 'Best nights')
})

test('nothing is announced while the user is in the window, or when the next turn starts at once', () => {
  const inWindow = setup({ needsAttention: false })
  inWindow.notifications.onTurnState(end())
  inWindow.settle()
  assert.equal(inWindow.state.notified.length, 0)

  const queued = setup()
  queued.notifications.onTurnState(end())
  queued.notifications.onTurnState(end({ turnId: 'u2', state: 'started' }))
  queued.settle()
  assert.equal(queued.state.notified.length, 0)
})

test('reading the thread, or its next turn, takes the notification away', () => {
  for (const act of [(n) => n.onThreadRead('t1'), (n) => n.onTurnState(end({ turnId: 'u2', state: 'started' }))]) {
    const { state, notifications, settle } = setup()
    notifications.onTurnState(end())
    settle()
    act(notifications)
    assert.deepEqual(state.dismissed, ['turn-end:t1'])
  }
})

test('switched off in Settings, an end is not announced, but a question is', () => {
  const { state, notifications, settle } = setup({ enabled: false })
  for (const over of [{}, { status: 'error' }]) {
    notifications.onTurnState(end(over))
    settle()
  }
  assert.equal(state.notified.length, 0)
  notifications.onTurnState(end({ stopReason: 'question_user' }))
  settle()
  assert.equal(state.notified[0].title, 'ADDOM has a question for you')
  state.enabled = true
  notifications.onTurnState(end())
  settle()
  assert.equal(state.notified[1].title, 'ADDOM finished')
})

test('a turn that has its own notice by the time it is due is not announced twice', () => {
  const { state, notifications, settle } = setup({ ownNotice: true })
  notifications.onTurnState(end())
  settle()
  assert.deepEqual(state.notified, [])
})
