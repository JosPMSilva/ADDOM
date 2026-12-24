import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { createAgentMessageBroker } from '../../src/main/agents/agent-message-broker.mjs'
import { createManagedSendMessage } from '../../src/main/agents/agent-managed-message.mjs'
import { createManagedOwnership } from '../../src/main/agents/agent-managed-ownership.mjs'
import { createManagedAgentInbox } from '../../src/main/agents/agent-managed-inbox.mjs'
import { rebuildAgentRunProjection } from '../../src/main/agents/agent-event-projector.mjs'
import { appendAgentContinuationHistory, collectLateAgentMessages } from '../../src/main/moa/agent-orchestration-continuation-history.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { makeAgentEventDraft, makeAgentNode, makeAgentAttempt, makeAgentRun, seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'

function setup() {
  const db = new Database(':memory:')
  runMigrations(db)
  seedAgentWorkspace(db)
  const eventStore = createAgentEventStore(db)
  eventStore.append(makeAgentEventDraft('agent_run_created', { policyProfileId: 'high', run: makeAgentRun(), rootNode: makeAgentNode() }, { attemptId: null }))
  const parent = makeAgentNode({ status: 'running' })
  eventStore.append(makeAgentEventDraft('agent_started', { attemptId: parent.attemptId, node: parent, attempt: makeAgentAttempt() }))
  const child = makeAgentNode({ id: 'agent_child', status: 'running' })
  eventStore.append(makeAgentEventDraft('agent_spawned', { spawnRequestId: 'spawn-child', childNodeId: child.id, node: child }, { nodeId: child.id, attemptId: null }))
  eventStore.append(makeAgentEventDraft('agent_started', { attemptId: child.attemptId, node: child, attempt: makeAgentAttempt(child.id) }, { nodeId: child.id }))
  const repository = createAgentRunRepository(db)
  let sequence = 0
  const messageBroker = createAgentMessageBroker({ eventStore, repository, messageIdFactory: () => `message-${++sequence}` })
  const sessionsByAttempt = new Map()
  const send = createManagedSendMessage({ messageBroker, sessionsByAttempt, ...createManagedOwnership({ repository }) })
  const owner = { runId: 'run_01', nodeId: parent.id, attemptId: parent.attemptId }
  const input = { inbox: [] }
  const entry = { runId: 'run_01', nodeId: child.id, attemptId: child.attemptId }
  const inbox = createManagedAgentInbox({ input, entry, repository, messageBroker })
  return { db, eventStore, repository, messageBroker, send, owner, child, inbox, sessionsByAttempt }
}

test('send_message distinguishes persistence, active-session delivery and model-boundary consumption durably', async () => {
  const state = setup()
  try {
    state.sessionsByAttempt.set(state.child.attemptId, { session: { sessionId: 'active' }, adapter: {
      async message(_session, message) { await state.inbox.receive(message); return { delivered: true } },
    } })
    const result = await state.send({ owner: state.owner, targetNodeId: state.child.id, text: 'Check cancellation.' })
    assert.deepEqual(result, { persisted: true, delivered: true, consumed: false, deliveryState: 'delivered', messageId: 'message-1', targetNodeId: state.child.id })
    const history = []
    const pending = state.inbox.runtime.consumeAgentMessages()
    assert.equal(state.messageBroker.getDelivery({ runId: 'run_01', messageId: result.messageId }).consumed, false)
    appendAgentContinuationHistory({ history, pendingAgentMessages: pending })
    state.inbox.runtime.onAgentMessagesConsumed(pending)
    assert.deepEqual(history, [{ role: 'user', content: 'Check cancellation.', addomContext: { kind: 'agent_mid_turn_message' } }])
    assert.equal(state.messageBroker.getDelivery({ runId: 'run_01', messageId: result.messageId }).consumed, true)
    assert.deepEqual(state.inbox.runtime.consumeAgentMessages(), [])
    // A delivery result arriving after the model boundary must not undo consumption.
    state.messageBroker.recordDelivery({ runId: 'run_01', targetNodeId: state.child.id,
      attemptId: state.child.attemptId, messageId: result.messageId, deliveryState: 'delivered' })
    rebuildAgentRunProjection(state.db, 'run_01')
    assert.equal(state.messageBroker.getDelivery({ runId: 'run_01', messageId: result.messageId }).consumed, true)
    assert.equal(state.repository.getRunGraph('run_01').transcript.filter(row => row.payload.messageId === result.messageId).length, 2)
  } finally { state.db.close() }
})

test('a finished target is reported as finished and points the sender to followup_agent', async () => {
  const state = setup()
  try {
    state.sessionsByAttempt.set(state.child.attemptId, { session: { sessionId: 'done' }, adapter: {
      async message() { throw new Error('a finished session must not be messaged') },
    } })
    state.eventStore.append(makeAgentEventDraft('agent_completed', {
      resultSummary: 'Child work completed.',
      node: makeAgentNode({ id: state.child.id, status: 'completed', finishedAt: Date.now() }),
      attempt: makeAgentAttempt(state.child.id, { status: 'completed', finishedAt: Date.now() }),
    }, { nodeId: state.child.id, idempotencyKey: 'run_01:child-completed' }))
    const result = await state.send({ owner: state.owner, targetNodeId: state.child.id, text: 'One more thing.' })
    assert.equal(result.persisted, true)
    assert.equal(result.delivered, false)
    assert.equal(result.consumed, false)
    assert.equal(result.reason, 'target_finished')
    assert.equal(result.deliveryState, 'undeliverable')
    assert.match(result.hint, /followup_agent/)
    // The record says so too, after a restart rebuilds it, and no later turn of the helper reads the message.
    rebuildAgentRunProjection(state.db, 'run_01')
    assert.deepEqual(state.messageBroker.getDelivery({ runId: 'run_01', messageId: result.messageId }), {
      persisted: true, delivered: false, consumed: false, deliveryState: 'undeliverable', messageId: result.messageId, reason: 'target_finished',
    })
    const followup = createManagedAgentInbox({ input: { inbox: [] },
      entry: { runId: 'run_01', nodeId: state.child.id, attemptId: 'followup' },
      repository: state.repository, messageBroker: state.messageBroker })
    assert.deepEqual(followup.runtime.consumeAgentMessages(), [])
    // An agent is not its own parent or descendant, so it cannot message itself.
    await assert.rejects(createManagedSendMessage({ messageBroker: state.messageBroker, sessionsByAttempt: state.sessionsByAttempt,
      ...createManagedOwnership({ repository: state.repository }) })({ owner: state.owner, targetNodeId: state.owner.nodeId, text: 'Self note.' }),
    /is not your parent or one of your own agents/)
  } finally { state.db.close() }
})

test('an inactive target is reported honestly and its message reaches only the original queued attempt', async () => {
  const state = setup()
  try {
    const result = await state.send({ owner: state.owner, targetNodeId: state.child.id, text: 'Read after startup.' })
    assert.equal(result.persisted, true)
    assert.equal(result.delivered, false)
    assert.equal(result.reason, 'target_inactive')
    const replacement = createManagedAgentInbox({ input: { inbox: [] },
      entry: { runId: 'run_01', nodeId: state.child.id, attemptId: 'replacement' },
      repository: state.repository, messageBroker: state.messageBroker })
    assert.deepEqual(replacement.runtime.consumeAgentMessages(), [])
    const messages = state.inbox.runtime.consumeAgentMessages()
    assert.equal(messages[0].text, 'Read after startup.')
    assert.equal(state.messageBroker.getDelivery({ runId: 'run_01', messageId: result.messageId }).delivered, true)
    assert.equal(state.messageBroker.getDelivery({ runId: 'run_01', messageId: result.messageId }).consumed, false)
  } finally { state.db.close() }
})

test('a failed or refused adapter delivery remains persisted without claiming delivery or consumption', async () => {
  for (const adapter of [{ message: async () => { throw new Error('transport unavailable') } },
    { message: async () => ({ delivered: false, reason: 'message_handler_unavailable' }) }]) {
    const state = setup()
    try {
      state.sessionsByAttempt.set(state.child.attemptId, { session: { sessionId: 'active' }, adapter })
      const result = await state.send({ owner: state.owner, targetNodeId: state.child.id, text: 'Do not lose the receipt.' })
      assert.equal(result.persisted, true)
      assert.equal(result.delivered, false)
      assert.equal(result.consumed, false)
      assert.equal(result.deliveryState, 'delivery_failed')
      assert.deepEqual(state.inbox.runtime.consumeAgentMessages(), [])
      await assert.rejects(state.send({ owner: state.owner, targetNodeId: 'foreign-node', text: 'Denied.' }), /not found/)
      assert.equal(state.repository.getRunGraph('run_01').transcript.length, 2)
    } finally { state.db.close() }
  }
})

test('messages persisted before session startup keep their order ahead of later live delivery', async () => {
  const state = setup()
  try {
    await state.send({ owner: state.owner, targetNodeId: state.child.id, text: 'First queued.' })
    state.sessionsByAttempt.set(state.child.attemptId, { session: { sessionId: 'active' }, adapter: {
      async message(_session, message) { await state.inbox.receive(message); return { delivered: true } },
    } })
    await state.send({ owner: state.owner, targetNodeId: state.child.id, text: 'Second live.' })
    assert.deepEqual(state.inbox.runtime.consumeAgentMessages().map(message => message.text), ['First queued.', 'Second live.'])
  } finally { state.db.close() }
})

test('the managed adapter never claims delivery without a handler or after interruption', async () => {
  const adapter = createAddomManagedAgentAdapter()
  const session = await adapter.create({ providerId: 'anthropic', modelId: 'fixture', appendEvent: async () => {}, context: {} })
  assert.deepEqual(await adapter.message(session.sessionId, { text: 'Hello' }), { delivered: false, reason: 'message_handler_unavailable' })
  await adapter.interrupt(session.sessionId)
  assert.deepEqual(await adapter.message(session.sessionId, { text: 'Hello' }), { delivered: false, reason: 'session_stopped' })
  await adapter.dispose(session.sessionId)
})

test('a replacement attempt does not consume live inbox messages owned by the previous attempt', async () => {
  const state = setup()
  try {
    const input = { inbox: [{ text: 'Late old-attempt message.', messageId: 'old-message',
      runId: 'run_01', targetNodeId: state.child.id, attemptId: state.child.attemptId }] }
    const replacement = createManagedAgentInbox({ input,
      entry: { runId: 'run_01', nodeId: state.child.id, attemptId: 'replacement' },
      repository: state.repository, messageBroker: state.messageBroker })
    const pending = replacement.runtime.consumeAgentMessages()
    assert.deepEqual(pending, [])
    assert.doesNotThrow(() => replacement.runtime.onAgentMessagesConsumed(pending))
  } finally { state.db.close() }
})

test('late messages stay unconsumed once the reserved conclusions round has finished', () => {
  let consumed = 0
  const history = []
  const messages = collectLateAgentMessages({ runtime: { consumeAgentMessages: () => { consumed++; return [{ text: 'Late note.' }] } },
    history, conclusionsOnly: true, providerId: 'anthropic', streamPayload: { text: 'Final.' } })
  assert.deepEqual(messages, [])
  assert.equal(consumed, 0)
  assert.deepEqual(history, [])
})
