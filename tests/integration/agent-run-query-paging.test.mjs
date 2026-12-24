import test from 'node:test'
import assert from 'node:assert/strict'

import Database from 'better-sqlite3'

import { createAgentConversationRepository } from '../../src/main/agents/agent-conversation-repository.mjs'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { createAgentRunQueryService } from '../../src/main/agents/agent-run-query-service.mjs'
import { projectAgentEvent } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import {
  AGENT_TEST_TIMESTAMP,
  makeAgentAttempt,
  makeAgentEventDraft,
  makeAgentNode,
  makeAgentRun,
  seedAgentWorkspace,
} from '../helpers/agent-runtime-fixtures.mjs'

const SCOPE = Object.freeze({ projectId: 'project_01', threadId: 'thread_01', runId: 'run_01' })
function createDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  return db
}

function observeReads(db) {
  const reads = []
  const observed = {
    prepare(sql) {
      const statement = db.prepare(sql)
      const record = { sql, rows: 0 }
      reads.push(record)
      return {
        all(...args) {
          const rows = statement.all(...args)
          record.rows += rows.length
          return rows
        },
        get: (...args) => statement.get(...args),
        run: (...args) => statement.run(...args),
      }
    },
  }
  return { reads, db: observed }
}

function queryServiceOver(db) {
  const repository = createAgentRunRepository(db)
  return { repository, query: createAgentRunQueryService({ db, repository }) }
}

function startRun(store) {
  store.append(makeAgentEventDraft('agent_run_created', {
    policyProfileId: 'high',
    run: makeAgentRun(),
    rootNode: makeAgentNode(),
  }, { attemptId: null, eventId: 'event_run_created', idempotencyKey: 'run_01:created' }))
  store.append(makeAgentEventDraft('agent_run_started', {
    run: makeAgentRun({ status: 'running', startedAt: AGENT_TEST_TIMESTAMP + 1, queuedNodeCount: 0 }),
  }, { attemptId: null, eventId: 'event_run_started', idempotencyKey: 'run_01:started' }))
  store.append(makeAgentEventDraft('agent_started', {
    attemptId: 'attempt_agent_root_1',
    node: makeAgentNode({ status: 'running' }),
    attempt: makeAgentAttempt(),
  }, { eventId: 'event_agent_started', idempotencyKey: 'run_01:agent-started' }))
}

function appendDeltas(store, {
  nodeId = 'agent_root',
  count = 1,
  createdAt = AGENT_TEST_TIMESTAMP,
  prefix = 'delta',
} = {}) {
  for (let index = 0; index < count; index += 1) {
    store.append(makeAgentEventDraft('agent_commentary_delta', {
      delta: `${prefix} ${index}`,
    }, {
      nodeId,
      eventId: `event_${prefix}_${nodeId}_${index}`,
      idempotencyKey: `run_01:${prefix}:${nodeId}:${index}`,
      createdAt,
    }))
  }
}

test('getRun() does not read the transcript, usage, or diagnostic tables its projection discards', () => {
  const db = createDatabase()
  try {
    const store = createAgentEventStore(db)
    startRun(store)
    appendDeltas(store, { count: 50 })

    const observed = observeReads(db)
    const { query } = queryServiceOver(observed.db)
    const run = query.getRun(SCOPE)
    assert.equal(run.run.id, 'run_01')

    const executed = observed.reads.map((entry) => entry.sql).join('\n')
    assert.ok(
      !executed.includes('agent_transcript_segments'),
      'getRun must not read agent_transcript_segments',
    )
    assert.ok(
      !executed.includes('agent_usage_projections'),
      'getRun must not read agent_usage_projections',
    )
    assert.ok(
      !executed.includes('agent_provider_diagnostics'),
      'getRun must not read agent_provider_diagnostics',
    )
  } finally {
    db.close()
  }
})

test('getRun() projects the durable conversation identity for each bound execution node', () => {
  const db = createDatabase()
  try {
    const store = createAgentEventStore(db)
    startRun(store)
    const conversations = createAgentConversationRepository(db)
    conversations.createConversation({
      schemaVersion: 1,
      id: 'conversation_root',
      projectId: SCOPE.projectId,
      rootThreadId: SCOPE.threadId,
      parentConversationId: null,
      creatorTurnId: 'turn_01',
      ownerKind: 'agent',
      ownerId: 'agent_root',
      createdByKind: 'orchestrator',
      createdById: 'agent_root',
      roleId: 'reviewer',
      providerRoute: { providerId: 'openrouter', modelId: 'test-model' },
      scope: 'nested_agent',
      status: 'active',
      createdAt: AGENT_TEST_TIMESTAMP,
      updatedAt: AGENT_TEST_TIMESTAMP,
    }, { nodeId: 'agent_root' })

    const { query } = queryServiceOver(db)
    const run = query.getRun(SCOPE)

    assert.equal(run.nodes.find((node) => node.id === 'agent_root')?.conversationId, 'conversation_root')
  } finally {
    db.close()
  }
})

test('getTranscriptPage() returns the canonical agent final message as rich text', () => {
  const db = createDatabase()
  try {
    const store = createAgentEventStore(db)
    startRun(store)
    const finalText = 'Completed the review.\n\n- Verified the regression test.'
    store.append(makeAgentEventDraft('agent_final_message', {
      text: finalText,
    }, {
      eventId: 'event_agent_final_message',
      idempotencyKey: 'run_01:agent-final-message',
    }))

    const { query } = queryServiceOver(db)
    const page = query.getTranscriptPage({
      ...SCOPE,
      nodeId: 'agent_root',
      limit: 10,
    })
    const final = page.items.find((item) => item.kind === 'agent_final_message')
    assert.equal(final?.content, finalText)
  } finally {
    db.close()
  }
})

test("getTranscriptPage() keeps what an agent's tool step acted on, so its conversation can name it", () => {
  const db = createDatabase()
  try {
    const store = createAgentEventStore(db)
    startRun(store)
    store.append(makeAgentEventDraft('agent_tool_started', {
      toolCallId: 'account:task:1:read_file:1',
      toolName: 'read_file',
      toolClass: 'read',
      toolInput: { path: 'package.json', content: 'SYNTHETIC_PRIVATE_BODY', text: 'SYNTHETIC_PRIVATE_MESSAGE' },
    }, {
      eventId: 'event_agent_tool_started',
      idempotencyKey: 'run_01:agent-tool-started',
    }))

    const { repository, query } = queryServiceOver(db)
    const page = query.getTranscriptPage({ ...SCOPE, nodeId: 'agent_root', limit: 10 })
    const started = page.items.find((item) => item.kind === 'agent_tool_started')
    assert.deepEqual(started?.toolInput, { path: 'package.json' })
    assert.equal(started?.toolName, 'read_file')
    const live = projectAgentEvent(repository.listEvents('run_01').find((event) => event.kind === 'agent_tool_started'))
    assert.deepEqual(live?.payload.toolInput, started.toolInput, 'live event projection and transcript use the same bounded input')
    const persisted = db.prepare("SELECT payload_json FROM agent_events WHERE kind = 'agent_tool_started'").get()
    assert.doesNotMatch(persisted.payload_json, /SYNTHETIC_PRIVATE/)
  } finally {
    db.close()
  }
})
