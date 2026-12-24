import test from 'node:test'
import assert from 'node:assert/strict'
import { createManagedConversationContinuation } from '../../src/main/agents/agent-managed-followup.mjs'

test('recovered follow-up executes the oldest claimed text and excludes later queued requests', async () => {
  const older = { turn: { id: 'older-turn', sequence: 2, conversationId: 'conversation' },
    message: { turnId: 'older-turn', contentParts: [{ kind: 'markdown', text: 'OLDER inspect alpha.' }] },
    mailbox: { id: 'older-mailbox' }, leaseId: 'older-lease' }
  const projection = { conversation: { projectId: 'project', rootThreadId: 'thread' },
    turns: [{ id: 'finished-turn', sequence: 1 }, older.turn], mailbox: [],
    messages: [{ turnId: 'finished-turn', kind: 'final', contentParts: [{ kind: 'markdown', text: 'Prior completed evidence.' }] }, older.message] }
  let queued, dispatched
  const continueConversation = createManagedConversationContinuation({
    conversationRepository: { getConversationProjection: () => projection },
    conversationMailbox: { enqueueInbound: value => {
      queued = value
      projection.turns.push(value.turn)
      projection.messages.push(value.message)
      return value
    }, claimNext: () => older },
    idFactory: prefix => `${prefix}-new`, now: () => 1000,
    executeTaskGraph: async options => { dispatched = options; return { status: 'completed' } },
  })
  const result = await continueConversation({ conversationId: 'conversation', text: 'NEW inspect beta.',
    role: { id: 'reviewer' }, agentRuntime: {} })
  assert.equal(dispatched.tasks[0].task.instruction, 'OLDER inspect alpha.')
  assert.equal(dispatched.rootTaskSummary, 'OLDER inspect alpha.')
  // The earlier turns come back as the helper's own history, not as text in its context.
  assert.match(dispatched.tasks[0].task.injected_context, /^This continues your conversation: your earlier turns are above\./)
  assert.doesNotMatch(dispatched.tasks[0].task.injected_context, /NEW inspect beta/)
  assert.equal(dispatched.tasks[0].conversationClaim, older)
  assert.equal(result.conversationTurnId, 'older-turn')
  assert.equal(queued.message.contentParts[0].text, 'NEW inspect beta.')
})
