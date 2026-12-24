import assert from 'node:assert/strict'
import test from 'node:test'

import Database from 'better-sqlite3'

import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunQueryService } from '../../src/main/agents/agent-run-query-service.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { createAgentRuntimeDiagnostics } from '../../src/main/agents/agent-runtime-diagnostics.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import {
  AGENT_TEST_TIMESTAMP,
  makeAgentEventDraft,
  makeAgentNode,
  makeAgentRun,
  seedAgentWorkspace,
} from '../helpers/agent-runtime-fixtures.mjs'
import { createPreloadHarness } from './preload-bridge-test-helpers.mjs'

const SCOPE = Object.freeze({ projectId: 'project_01', threadId: 'thread_01' })

function seededDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const store = createAgentEventStore(db)
  for (const [index, runId] of ['run_01', 'run_02'].entries()) {
    store.append(makeAgentEventDraft('agent_run_created', {
      policyProfileId: 'high',
      run: makeAgentRun({ id: runId, createdAt: AGENT_TEST_TIMESTAMP + index }),
      rootNode: makeAgentNode({ runId }),
    }, { runId, attemptId: null, eventId: `event_${runId}_created`, idempotencyKey: `${runId}:created` }))
  }
  return db
}

test('opening a thread reads every run snapshot in one call and writes no diagnostic rows', () => {
  const db = seededDatabase()
  try {
    const diagnostics = createAgentRuntimeDiagnostics(db)
    const query = createAgentRunQueryService({ db, repository: createAgentRunRepository(db), diagnostics })
    const count = () => db.prepare('SELECT COUNT(*) AS n FROM agent_runtime_diagnostics').get().n
    const changes = () => db.prepare('SELECT total_changes() AS n').get().n
    const before = { rows: count(), changes: changes() }

    const listed = query.listRuns(SCOPE).runs.map((run) => run.id)
    const one = Object.fromEntries(listed.map((runId) => [runId, query.getRun({ ...SCOPE, runId })]))
    const batch = query.listRunSnapshots(SCOPE)

    assert.deepEqual(batch.runs.map((snapshot) => snapshot.run.id), listed)
    assert.deepEqual(batch.runs, listed.map((runId) => one[runId]))
    assert.equal(batch.hasMore, false)
    assert.deepEqual({ rows: count(), changes: changes() }, before)
    const first = query.listRunSnapshots({ ...SCOPE, limit: 1 })
    const second = query.listRunSnapshots({ ...SCOPE, limit: 1, cursor: first.nextCursor })
    assert.deepEqual([first.hasMore, second.hasMore, second.nextCursor], [true, false, null])
    assert.deepEqual([...first.runs, ...second.runs], batch.runs)

    query.getRun({ ...SCOPE, runId: 'run_01', reconciliationReason: 'sequence_gap' })
    assert.deepEqual(db.prepare('SELECT kind FROM agent_runtime_diagnostics').all().map((row) => row.kind), ['sequence_gap'])
    assert.throws(() => query.listRunSnapshots({ projectId: 'project_01', threadId: 'thread_other' }), /scope/)
  } finally {
    db.close()
  }
})

test('preload sends the thread scope, cursor and limit for the snapshot batch', async () => {
  const harness = await createPreloadHarness()
  await harness.addom.agentRuns.listSnapshotsForThread({ projectId: ' project_01 ', threadId: ' thread_01 ', limit: 20.4, cursor: 40, runId: 'x' })
  assert.deepEqual(harness.invokeCalls.at(-1), {
    channel: 'v1:agent-runs:list-snapshots-for-thread',
    payload: { projectId: 'project_01', threadId: 'thread_01', cursor: 40, limit: 20 },
  })
})
