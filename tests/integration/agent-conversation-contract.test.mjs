import test from 'node:test'
import assert from 'node:assert/strict'

import Database from 'better-sqlite3'

import {
  validateAgentConversation,
  validateAgentMailboxEntry,
  validateAgentMessage,
  validateAgentPromotionSnapshot,
  validateAgentTurn,
} from '../../src/common/agents/agent-conversation-contract.mjs'
import { createAgentConversationRepository } from '../../src/main/agents/agent-conversation-repository.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import {
  makeAgentAttempt,
  makeAgentEventDraft,
  makeAgentNode,
  makeAgentRun,
  seedAgentWorkspace,
} from '../helpers/agent-runtime-fixtures.mjs'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'

const NOW = 1_754_000_000_000

function conversation(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'conversation_01',
    projectId: 'project_01',
    rootThreadId: 'thread_01',
    parentConversationId: null,
    creatorTurnId: null,
    ownerKind: 'agent',
    ownerId: 'agent_root',
    createdByKind: 'orchestrator',
    createdById: 'agent_root',
    roleId: 'reviewer',
    providerRoute: { providerId: 'openai-account', modelId: 'gpt-5.6-sol' },
    scope: 'nested_agent',
    status: 'active',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function turn(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'agent_turn_01',
    conversationId: 'conversation_01',
    sequence: 1,
    authorKind: 'user',
    authorId: 'user_local',
    sourceTurnId: null,
    requestedAction: 'message',
    idempotencyKey: 'conversation_01:turn:01',
    status: 'queued',
    finalMessageId: null,
    createdAt: NOW,
    startedAt: null,
    finishedAt: null,
    ...overrides,
  }
}

function message(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'agent_message_01',
    conversationId: 'conversation_01',
    turnId: 'agent_turn_01',
    sequence: 1,
    kind: 'authored',
    authorKind: 'user',
    authorId: 'user_local',
    sourceConversationId: null,
    sourceTurnId: null,
    idempotencyKey: 'conversation_01:message:01',
    contentParts: [{ kind: 'markdown', text: 'Please review this change.' }],
    createdAt: NOW,
    ...overrides,
  }
}

function mailbox(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'mailbox_01',
    messageId: 'agent_message_01',
    conversationId: 'conversation_01',
    targetTurnId: null,
    authorKind: 'user',
    authorId: 'user_local',
    enqueueSequence: 1,
    deliveryState: 'queued',
    idempotencyKey: 'conversation_01:mailbox:01',
    createdAt: NOW,
    deliveredAt: null,
    ...overrides,
  }
}

function promotionSnapshot(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'promotion_01',
    sourceConversationId: 'conversation_01',
    sourceTurnId: 'agent_turn_01',
    sourceSequence: 1,
    sourceRoleId: 'reviewer',
    sourceRoute: { projectId: 'project_01', threadId: 'thread_01', runId: 'run_01', nodeId: 'agent_root' },
    providerProvenance: { providerId: 'openai-account', modelId: 'gpt-5.6-sol' },
    content: { messages: [message()] },
    authority: { permissions: 'reset', approvals: 'reset', providerContinuation: 'reset', workspace: 'reset', stagedWrites: 'reset', merge: 'reset' },
    idempotencyKey: 'conversation_01:turn:01:promotion',
    createdAt: NOW,
    ...overrides,
  }
}

function createDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  return db
}

function seedRun(db) {
  const store = createAgentEventStore(db)
  store.append(makeAgentEventDraft('agent_run_created', {
    policyProfileId: 'high',
    run: makeAgentRun(),
    rootNode: makeAgentNode(),
  }, { attemptId: null, eventId: 'event_run_created', idempotencyKey: 'run_01:created' }))
  store.append(makeAgentEventDraft('agent_started', {
    attemptId: 'attempt_agent_root_1',
    node: makeAgentNode({ status: 'running' }),
    attempt: makeAgentAttempt(),
  }, { eventId: 'event_agent_started', idempotencyKey: 'run_01:started' }))
  db.prepare(`
    INSERT INTO agent_transcript_segments (
      event_id, run_id, node_id, attempt_id, kind, run_sequence, node_sequence,
      segment_json, content_hash, source_sequence_start, source_sequence_end, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'legacy_corrupt_segment', 'run_01', 'agent_root', 'attempt_agent_root_1',
    'agent_commentary_delta', 3, 3,
    JSON.stringify({ payload: { text: '[object Object]' } }), 'legacy-corrupt', 3, 3, NOW,
  )
}

test('versioned conversation records validate explicit identity, provenance, ordering, and terminal timestamps', () => {
  assert.equal(validateAgentConversation(conversation()).id, 'conversation_01')
  assert.equal(validateAgentTurn(turn()).sequence, 1)
  assert.equal(validateAgentMessage(message()).contentParts[0].kind, 'markdown')
  assert.equal(validateAgentMailboxEntry(mailbox()).enqueueSequence, 1)
  assert.equal(validateAgentPromotionSnapshot(promotionSnapshot()).sourceSequence, 1)
  assert.throws(
    () => validateAgentTurn(turn({ status: 'completed', finishedAt: null })),
    /finishedAt is required/i,
  )
  assert.throws(
    () => validateAgentMessage(message({ contentParts: [{ kind: 'unregistered', text: 'No implicit provider payloads.' }] })),
    /contentParts\[0\]\.kind/i,
  )
})

test('conversation repository appends ordered idempotent records, binds new ownership, projects safely, and cascades', () => {
  const db = createDatabase()
  try {
    seedRun(db)
    const repository = createAgentConversationRepository(db)

    assert.throws(() => repository.createConversation(conversation()), /nodeId is required/i)
    repository.createConversation(conversation(), { nodeId: 'agent_root' })
    repository.createTurn(turn())
    repository.bindAttempt({ attemptId: 'attempt_agent_root_1', turnId: 'agent_turn_01' })
    const first = repository.appendMessage(message())
    const duplicate = repository.appendMessage(message({ id: 'agent_message_duplicate' }))
    repository.enqueueMailbox(mailbox())
    const snapshot = repository.createPromotionSnapshot(promotionSnapshot())
    const duplicateSnapshot = repository.createPromotionSnapshot(promotionSnapshot({ id: 'promotion_duplicate' }))

    assert.equal(first.inserted, true)
    assert.equal(duplicate.inserted, false)
    assert.equal(duplicate.item.id, 'agent_message_01')
    assert.equal(snapshot.inserted, true)
    assert.equal(duplicateSnapshot.inserted, false)
    assert.equal(duplicateSnapshot.item.id, 'promotion_01')
    assert.throws(
      () => repository.appendMessage(message({ id: 'agent_message_out_of_order', sequence: 3, idempotencyKey: 'conversation_01:message:03' })),
      /next message sequence/i,
    )
    const projection = repository.getConversationProjection('conversation_01')
    assert.deepEqual(projection.messages.map((entry) => entry.sequence), [1])
    assert.equal(Object.hasOwn(projection.messages[0], 'providerContinuationHandle'), false)
    assert.equal(projection.mailbox[0].deliveryState, 'queued')
    assert.equal(db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?').get('agent_root').conversation_id, 'conversation_01')
    assert.equal(db.prepare('SELECT turn_id FROM agent_attempt_turn_bindings WHERE attempt_id = ?').get('attempt_agent_root_1').turn_id, 'agent_turn_01')

    db.prepare('DELETE FROM chat_threads WHERE id = ?').run('thread_01')
    for (const table of ['agent_conversations', 'agent_turns', 'agent_messages', 'agent_mailbox_entries']) {
      assert.equal(Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count), 0, table)
    }
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS count FROM agent_promotion_snapshots').get().count), 1)
  } finally {
    db.close()
  }
})

test('authoritative worker attempt cancellation closes its durable pending tool batch atomically', async () => {
  const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
  const { createWorkerContextSources } = await import('../../src/main/chat/continuity/worker-context-sources.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { pendingSourceEventIds } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const db = createDatabase()
  try {
    seedRun(db)
    const repository = createAgentConversationRepository(db)
    repository.createConversation(conversation(), { nodeId: 'agent_root' })
    repository.createTurn(turn())
    repository.bindAttempt({ attemptId: 'attempt_agent_root_1', turnId: 'agent_turn_01' })
    const owner = registerAgentContextOwner({ conversationId: 'conversation_01', rootThreadId: 'thread_01', db })
    createWorkerContextSources({ ownerId: owner.id, turnId: 'agent_turn_01', db }).captureToolCall({ id: 'pending', name: 'read_file', input: {} })
    db.exec(`CREATE TEMP TRIGGER reject_worker_closure BEFORE INSERT ON continuity_event_sources
      WHEN json_extract(NEW.source_json,'$.meta.toolClosure') IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'fixture worker closure failure'); END`)
    assert.throws(() => repository.closeTurnForAttempt({ attemptId: 'attempt_agent_root_1', status: 'cancelled' }), /fixture worker closure failure/)
    assert.equal(repository.getConversationProjection('conversation_01').turns[0].status, turn().status)
    db.exec('DROP TRIGGER reject_worker_closure')
    repository.closeTurnForAttempt({ attemptId: 'attempt_agent_root_1', status: 'cancelled' })
    repository.closeTurnForAttempt({ attemptId: 'attempt_agent_root_1', status: 'cancelled' })
    const sources = readContinuitySources({ threadId: owner.id, db }).sources
    assert.deepEqual(pendingSourceEventIds(sources), [])
    assert.equal(sources.filter(s => s.meta?.toolClosure).length, 1)
    assert.equal(repository.getConversationProjection('conversation_01').turns[0].status, 'cancelled')
  } finally { db.close() }
})

test('conversation bindings are foreign-key owned and reject cross-project node scope', () => {
  const db = createDatabase()
  try {
    db.prepare(`
      INSERT INTO workspace_projects (
        id, path, name, created_at, last_opened_at, last_worked_at, last_provider, last_model
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('project_02', 'C:/workspace/project-02', 'Project 02', NOW, NOW, NOW, 'openai-account', 'gpt-5.6-sol')
    db.prepare(`
      INSERT INTO chat_threads (id, project_id, title, created_at, updated_at, last_viewed_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('thread_02', 'project_02', 'Other project', NOW, NOW, NOW)
    seedRun(db)
    const repository = createAgentConversationRepository(db)

    assert.throws(
      () => repository.createConversation(
        conversation({ projectId: 'project_02', rootThreadId: 'thread_02' }),
        { nodeId: 'agent_root' },
      ),
      /node scope/i,
    )

    repository.createConversation(conversation(), { nodeId: 'agent_root' })
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM agent_node_conversation_bindings').get().count, 1)
    db.prepare('DELETE FROM agent_conversations WHERE id = ?').run('conversation_01')
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM agent_node_conversation_bindings').get().count, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM agent_nodes WHERE id = ?').get('agent_root').count, 1)
  } finally {
    db.close()
  }
})

test('idempotency keys reject conflicting message and mailbox payloads', () => {
  const db = createDatabase()
  try {
    seedRun(db)
    const repository = createAgentConversationRepository(db)
    repository.createConversation(conversation(), { nodeId: 'agent_root' })
    repository.createTurn(turn())
    repository.appendMessage(message())
    repository.enqueueMailbox(mailbox())

    assert.throws(
      () => repository.appendMessage(message({
        id: 'agent_message_conflict',
        contentParts: [{ kind: 'markdown', text: 'Different payload.' }],
      })),
      /idempotency key.*different payload/i,
    )
    assert.throws(
      () => repository.enqueueMailbox(mailbox({
        id: 'mailbox_conflict',
        targetTurnId: 'agent_turn_01',
      })),
      /idempotency key.*different payload/i,
    )
  } finally {
    db.close()
  }
})
