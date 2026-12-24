import test from 'node:test'
import assert from 'node:assert/strict'
import {
  threadHasFanoutDecision,
  threadHasPendingApproval,
  threadIdsWaitingOnDecision,
} from '../../src/renderer/components/chat/turn-waiting-on-user.mjs'

test('a live turn waits on the user only for its own thread\'s approvals', () => {
  const pending = { thread_a: [{ requestId: 'r1' }], thread_b: [] }
  assert.equal(threadHasPendingApproval(pending, 'thread_a'), true)
  assert.equal(threadHasPendingApproval(pending, ' thread_a '), true)
  assert.equal(threadHasPendingApproval(pending, 'thread_b'), false, 'an empty queue is not waiting')
  assert.equal(threadHasPendingApproval(pending, 'thread_c'), false)
  assert.equal(threadHasPendingApproval(pending, ''), false)
  assert.equal(threadHasPendingApproval(null, 'thread_a'), false)
})

test('a "Launch N agents?" question waits on the user in its own thread, active or not', () => {
  const chatState = {
    activeThreadId: 'thread_a',
    agentFanoutConfirmRequest: { requestId: 'f1', threadId: 'thread_a' },
    threadStateById: {
      // The projection is the live copy for the active thread; a stale session copy is ignored.
      thread_a: { agentFanoutConfirmRequest: null },
      thread_b: { agentFanoutConfirmRequest: { requestId: 'f2', threadId: 'thread_b' } },
      thread_c: { agentFanoutConfirmRequest: null },
    },
  }
  assert.equal(threadHasFanoutDecision(chatState, 'thread_a'), true)
  assert.equal(threadHasFanoutDecision(chatState, 'thread_b'), true, 'a thread the user left still waits')
  assert.equal(threadHasFanoutDecision(chatState, 'thread_c'), false)
  assert.equal(threadHasFanoutDecision(chatState, ''), false)
  assert.equal(threadHasFanoutDecision({ ...chatState, agentFanoutConfirmRequest: null }, 'thread_a'), false, 'answered')
  assert.equal(threadHasFanoutDecision(null, 'thread_b'), false)
})

test('the sidebar counts every decision that holds a turn, not only tool approvals', () => {
  const ids = threadIdsWaitingOnDecision({
    pendingByThreadId: { thread_tool: [{ requestId: 'r1' }], thread_empty: [] },
    chatState: {
      activeThreadId: 'thread_fanout_active',
      agentFanoutConfirmRequest: { requestId: 'f1' },
      threadStateById: { thread_fanout_bg: { agentFanoutConfirmRequest: { requestId: 'f2' } }, thread_idle: {} },
    },
  })
  assert.deepEqual([...ids].sort(), ['thread_fanout_active', 'thread_fanout_bg', 'thread_tool'])
  assert.deepEqual([...threadIdsWaitingOnDecision()], [])
})
