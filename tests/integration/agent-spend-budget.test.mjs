import test from 'node:test'
import assert from 'node:assert/strict'
import { createUsage, recordAgentRoundUsage } from '../../src/main/moa/usage-math.mjs'
import { canonicalManagedUsage } from '../../src/main/agents/agent-managed-runtime-values.mjs'
import { createAgentScheduler } from '../../src/main/agents/agent-scheduler.mjs'
import { readTurnHelperSpendUsd } from '../../src/main/agents/agent-turn-spend.mjs'
import {
  createSchedulerDatabase,
  insertSchedulerOwnership,
  makeSchedulerEntry,
} from '../helpers/agent-scheduler-fixtures.mjs'

test('agent measured cost persists in the canonical usage', () => {
  const usage = createUsage()
  const options = { providerId: 'openai', model: 'gpt-5.4', authMethod: 'api_key' }
  recordAgentRoundUsage(usage, { inputTokens: 1000, outputTokens: 100, totalTokens: 1100 }, options)
  assert.ok(usage.costUsd > 0)
  assert.equal(canonicalManagedUsage(usage).costUsd, usage.costUsd)
  assert.equal(canonicalManagedUsage(usage).costAvailable, true)
  const account = createUsage()
  recordAgentRoundUsage(account, { inputTokens: 1000, outputTokens: 100 }, { ...options, authMethod: 'chatgpt_plan' })
  assert.equal(account.costUsd, 0)
  assert.equal(account.costAvailable, false)
  assert.equal(account.costBasis, 'included_in_plan')
})

for (const status of ['failed', 'running']) test(`scheduler admission refuses once measured spend reaches the cost limit (${status} helper)`, () => {
  const db = createSchedulerDatabase()
  try {
    const prior = makeSchedulerEntry({ nodeId: 'prior', attemptId: 'prior-attempt' })
    insertSchedulerOwnership(db, prior)
    db.prepare('UPDATE agent_attempts SET status = ? WHERE id = ?').run(status, prior.attemptId)
    db.prepare(
      `INSERT INTO agent_usage_projections (run_id, owner_type, owner_id, exclusive_usage_json, updated_sequence)
      VALUES (?, 'attempt', ?, ?, 1)`,
    ).run(prior.runId, prior.attemptId, JSON.stringify({ costUsd: 25 }))
    const next = makeSchedulerEntry({ nodeId: 'next' })
    insertSchedulerOwnership(db, next)
    const scheduler = createAgentScheduler(db, { now: () => 2000, warn: () => {} })
    assert.equal(scheduler.enqueueWithOwnership(next, () => {}).reason, 'cost_budget')
  } finally {
    db.close()
  }
})

test('runs started by one chat turn share its cost limit; another turn starts fresh', () => {
  const db = createSchedulerDatabase()
  try {
    const spend = (runId, attemptId, costUsd) => db.prepare(
      `INSERT INTO agent_usage_projections (run_id, owner_type, owner_id, exclusive_usage_json, updated_sequence)
      VALUES (?, 'attempt', ?, ?, 1)`,
    ).run(runId, attemptId, JSON.stringify({ costUsd }))
    const first = makeSchedulerEntry({ runId: 'run_first', nodeId: 'a', attemptId: 'first-attempt' })
    const second = makeSchedulerEntry({ runId: 'run_second', nodeId: 'b', attemptId: 'second-attempt' })
    const later = makeSchedulerEntry({ runId: 'run_later', nodeId: 'c', attemptId: 'later-attempt' })
    for (const entry of [first, second, later]) insertSchedulerOwnership(db, entry)
    db.prepare("UPDATE agent_runs SET turn_id = 'turn_one' WHERE id IN ('run_first', 'run_second')").run()
    spend(first.runId, first.attemptId, 15)
    spend(second.runId, second.attemptId, 10)
    spend(later.runId, later.attemptId, 1)
    assert.equal(readTurnHelperSpendUsd(db, second.runId), 25)
    assert.equal(readTurnHelperSpendUsd(db, later.runId), 1)

    const scheduler = createAgentScheduler(db, { now: () => 2000, warn: () => {} })
    const sameTurn = makeSchedulerEntry({ runId: 'run_second', nodeId: 'b2', parentNodeId: 'b', rootNodeId: 'b' })
    insertSchedulerOwnership(db, sameTurn)
    assert.equal(scheduler.enqueueWithOwnership(sameTurn, () => {}).reason, 'cost_budget')
    const otherTurn = makeSchedulerEntry({ runId: 'run_later', nodeId: 'c2', parentNodeId: 'c', rootNodeId: 'c' })
    insertSchedulerOwnership(db, otherTurn)
    const admitted = scheduler.enqueueWithOwnership(otherTurn, () => {})
    assert.equal(admitted.admitted, true, admitted.reason)
  } finally {
    db.close()
  }
})
