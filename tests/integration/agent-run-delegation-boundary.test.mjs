import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { validateAgentRun } from '../../src/common/agents/agent-run-contract.mjs'
import { validateAgentEvent } from '../../src/common/agents/agent-event-contract.mjs'
import { resolveDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'
import { createAgentEventStore } from '../../src/main/agents/agent-event-store.mjs'
import { createAgentRunRepository } from '../../src/main/agents/agent-run-repository.mjs'
import { projectAgentEvent, rebuildAgentRunProjection } from '../../src/main/agents/agent-event-projector.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { makeAgentRun, makeAgentNode, makeAgentEventDraft, seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'

const grant = resolveDelegationPolicy({ tasks: [{ task_id: 'branch', reasoning_effort: 'low', effective_effort: 'low' }] })
const created = (delegationPolicy = grant) => makeAgentEventDraft('agent_run_created', {
  policyProfileId: 'high', run: makeAgentRun({ delegationPolicy }), rootNode: makeAgentNode(),
}, { attemptId: null })
function fixture(delegationPolicy = grant) {
  const db = new Database(':memory:')
  runMigrations(db)
  seedAgentWorkspace(db)
  const events = createAgentEventStore(db)
  events.append(created(delegationPolicy))
  return { db, events, repository: createAgentRunRepository(db) }
}

test('legacy runs have null delegation authority; malformed stored limits fail at run and event boundaries', () => {
  assert.equal(validateAgentRun(makeAgentRun()).delegationPolicy, null)
  const bad = { ...grant, extraAgentLimit: 16 }
  assert.throws(() => validateAgentRun(makeAgentRun({ delegationPolicy: bad })), /extraAgentLimit/)
  assert.throws(() => validateAgentEvent({ ...created(bad), eventId: 'bad', runSequence: 1, nodeSequence: 1, schemaVersion: 1 }), /extraAgentLimit/)
})

test('a newer grant cannot move initial copies between branches and mint additional initial admissions', () => {
  const previous = resolveDelegationPolicy({ tasks: [{ task_id: 'a', count: 1 }, { task_id: 'b', count: 2 }] })
  const { db, events, repository } = fixture(previous)
  try {
    const next = { ...resolveDelegationPolicy({ tasks: [{ task_id: 'a', count: 2 }, { task_id: 'b', count: 1 }],
      requestedStep: 'plus_1', settingStep: 'plus_1' }), authorityRevision: 2 }
    assert.throws(() => events.append(makeAgentEventDraft('agent_run_delegation_updated', { delegationPolicy: next },
      { attemptId: null, idempotencyKey: 'swapped-copies' })), /initial participant/)
    assert.deepEqual(repository.getRunGraph('run_01').run.delegationPolicy, previous)
  } finally { db.close() }
})

test('projection refuses malformed authority even when called without the event validator', () => {
  const { db, repository } = fixture()
  try {
    const bad = { ...grant, extraAgentLimit: 16 }
    assert.throws(() => projectAgentEvent(db, { kind: 'agent_run_started', runId: 'run_01', nodeId: 'agent_root',
      runSequence: 2, nodeSequence: 2, createdAt: Date.now(), payload: { run: makeAgentRun({ delegationPolicy: bad }) } }), /extraAgentLimit/)
    assert.equal(repository.getRunGraph('run_01').run.delegationPolicy.extraAgentLimit, 0)
  } finally { db.close() }
})

test('revisioned delegation updates persist and replay; stale updates and later stale status snapshots cannot restore old authority', () => {
  const { db, events, repository } = fixture()
  try {
    const next = { ...resolveDelegationPolicy({ tasks: [{ task_id: 'branch', reasoning_effort: 'low', effective_effort: 'low' }],
      requestedStep: 'plus_1', settingStep: 'plus_1' }), authorityRevision: 2 }
    const update = makeAgentEventDraft('agent_run_delegation_updated', { delegationPolicy: next }, { attemptId: null, idempotencyKey: 'raise-2' })
    events.append(update)
    assert.equal(repository.getRunGraph('run_01').run.delegationPolicy.authorityRevision, 2)
    assert.throws(() => events.append({ ...update, eventId: 'stale-update', idempotencyKey: 'stale', payload: { delegationPolicy: grant } }), /authorityRevision/)
    events.append(makeAgentEventDraft('agent_run_started', { run: makeAgentRun({ status: 'running', delegationPolicy: grant }) },
      { attemptId: null, idempotencyKey: 'old-status' }))
    assert.equal(repository.getRunGraph('run_01').run.delegationPolicy.authorityRevision, 2)
    rebuildAgentRunProjection(db, 'run_01')
    assert.equal(repository.getRunGraph('run_01').run.delegationPolicy.authorityRevision, 2)
  } finally { db.close() }
})
