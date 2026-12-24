import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { createManagedEventDrafts } from '../../src/main/agents/agent-managed-event-drafts.mjs'
import { createManagedProviderEventAppender } from '../../src/main/agents/agent-managed-provider-event-appender.mjs'
import { makeAgentEventDraft, makeAgentRun, makeAgentNode, makeAgentAttempt, seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'

test('provider deltas use current scoped ownership without reading growing history', () => {
  const db = new Database(':memory:')
  try {
    runMigrations(db); seedAgentWorkspace(db)
    const store = createAgentEventStore(db)
    store.append(makeAgentEventDraft('agent_run_created', { policyProfileId: 'high', run: makeAgentRun(), rootNode: makeAgentNode() }, { attemptId: null }))
    store.append(makeAgentEventDraft('agent_started', { attemptId: 'attempt_agent_root_1', node: makeAgentNode({ status: 'running' }), attempt: makeAgentAttempt() }))
    const original = createAgentRunRepository(db)
    const repository = { ...original, getRunGraph: () => { throw new Error('Do not load the complete history for one delta') } }
    const { draft } = createManagedEventDrafts({ now: Date.now })
    const append = createManagedProviderEventAppender({ collaborationProjection: {}, draft, eventStore: store, repository })
    const entry = { runId: 'run_01', nodeId: 'agent_root', attemptId: 'attempt_agent_root_1' }
    const event = { kind: 'reasoning', providerEventId: 'delta-one', payload: { delta: 'evidence' } }
    append(entry, event)
    assert.equal(original.getRunGraph('run_01').transcript.at(-1).payload.delta, 'evidence')
    assert.throws(() => append({ ...entry, attemptId: 'another-attempt' }, { ...event, providerEventId: 'wrong-attempt' }), /scope/)
    assert.throws(() => append({ ...entry, runId: 'another-run' }, { ...event, providerEventId: 'wrong-run' }), /scope/)
  } finally { db.close() }
})
