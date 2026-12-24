import test from 'node:test'
import assert from 'node:assert/strict'
import * as budget from '../../src/main/moa/agent-round-budget.mjs'

// What a follow-up replays from a helper's recorded conversation: its user, assistant and tool
// rows with their words, and none of ADDOM's own system rows.
const replayed = history => history.filter(row => row.role !== 'system').map(row => ({ role: row.role, content: row.content }))

test('the round budget is stated once in the task and the final call once at the end; earlier rows never move', () => {
  const history = [{ role: 'system', content: 'Worker role' }, { role: 'user', content: 'Task' }]
  const sent = []
  for (let round = 1; round <= 30; round++) {
    budget.appendAgentRoundBudgetMessage(history, round, 30)
    sent.push(history.map(row => ({ ...row })))
    history.push({ role: 'assistant', content: `round ${round}` })
  }
  // Each request starts with every row of the one before it, in place.
  for (let n = 1; n < sent.length; n++) assert.deepEqual(sent[n].slice(0, sent[n - 1].length), sent[n - 1])
  assert.match(history[1].content, /^Task\n\nThis task has 30 calls\./)
  const rows = history.filter(m => m.addomRuntime?.kind === 'agent_round_budget')
  assert.equal(rows.length, 1)
  assert.match(rows[0].content, /^Final call \(30\/30\)/)
  assert.equal(sent.at(-1).at(-1).content, rows[0].content)
  assert.equal(history[0].content, 'Worker role')
})

test('a history that lost the budget note (a compaction) gets it again; a one-call budget states only the final call', () => {
  const history = [{ role: 'assistant', content: 'Summary so far' }]
  budget.appendAgentRoundBudgetMessage(history, 4, 10)
  assert.match(history.at(-1).content, /^This task has 10 calls/)
  budget.appendAgentRoundBudgetMessage(history, 5, 10)
  assert.equal(history.length, 2)
  const single = [{ role: 'user', content: 'Task' }]
  budget.appendAgentRoundBudgetMessage(single, 1, 1)
  assert.deepEqual(single.slice(1).map(m => m.content.slice(0, 15)), ['Final call (1/1'])
  assert.equal(single[0].content, 'Task')
})

test('a note goes into the task only while the task is this run\'s own unrecorded row', () => {
  const recorded = [{ role: 'user', content: 'Earlier task', addomHistory: { sourceEventId: 7 } }]
  budget.appendAgentRoundBudgetMessage(recorded, 1, 10)
  assert.equal(recorded[0].content, 'Earlier task')
  assert.match(recorded[1].content, /^This task has 10 calls/)
  const context = [{ role: 'user', content: 'Agent note', addomContext: { kind: 'agent_midturn_context' } }]
  budget.appendAgentRoundBudgetMessage(context, 1, 10)
  assert.equal(context[0].content, 'Agent note')
  assert.equal(context.length, 2)
})

test('time and cost budget notes: disclosed once in the task, warned at most once at 75%, rows never move', () => {
  const unconfigured = [{ role: 'system', content: 'Worker' }, { role: 'user', content: 'Task' }]
  budget.appendAgentTimeBudgetMessage(unconfigured, { enabled: false, limit: 0 }, null)
  assert.equal(unconfigured.length, 2)
  assert.equal(unconfigured[1].content, 'Task')

  let elapsed = 10_000
  let spent = 0.1
  const timeLimit = { enabled: true, limit: 120_000, elapsedMs: () => elapsed, remainingMs: () => Math.max(0, 120_000 - elapsed) }
  const costBudget = { maxCostUsd: 0.5, spentCostUsd: () => spent }
  const history = [{ role: 'system', content: 'Worker' }, { role: 'user', content: 'Task' }]
  const snapshots = []
  const round = () => {
    budget.appendAgentTimeBudgetMessage(history, timeLimit, costBudget)
    snapshots.push(history.map(row => ({ ...row })))
    history.push({ role: 'assistant', content: `r${snapshots.length}` })
  }

  round() // initial disclosure, in the task
  elapsed = 60_000; spent = 0.25; round() // below 75%: nothing new
  elapsed = 95_000; spent = 0.4; round() // both warnings once
  elapsed = 110_000; spent = 0.45; round() // no duplicates

  for (let n = 1; n < snapshots.length; n++) {
    assert.deepEqual(snapshots[n].slice(0, snapshots[n - 1].length), snapshots[n - 1])
  }
  assert.match(history[1].content, /^Task\n\nTime budget: 120s total .* Turn helper cost budget: \$0\.50\./)
  const warnings = history.filter(m => m.addomRuntime?.kind === 'agent_time_budget')
  assert.equal(warnings.length, 2)
  assert.match(warnings[0].content, /Time budget warning: ~25s remaining of 120s/)
  assert.match(warnings[1].content, /Cost budget warning: ~\$0\.40 spent of \$0\.50/)
})

test('a follow-up replays the first run\'s requests row for row up to its first warning', () => {
  const timeLimit = { enabled: true, limit: 600_000, elapsedMs: () => 1000, remainingMs: () => 599_000 }
  const costBudget = { maxCostUsd: 75 }
  const first = [{ role: 'system', content: 'Worker' }, { role: 'user', content: 'Review events.ts' }]
  budget.appendAgentRoundBudgetMessage(first, 1, 30)
  budget.appendAgentTimeBudgetMessage(first, timeLimit, costBudget)
  first.push({ role: 'assistant', content: 'Done: 22 event types.' })
  const lastRequest = replayed(first)

  // The follow-up: the same instructions, the replayed conversation, then its own task.
  const followUp = [{ role: 'system', content: 'Worker' }, ...replayed(first), { role: 'user', content: 'Which end a run?' }]
  budget.appendAgentRoundBudgetMessage(followUp, 1, 30)
  budget.appendAgentTimeBudgetMessage(followUp, timeLimit, costBudget)
  assert.deepEqual(replayed(followUp).slice(0, lastRequest.length), lastRequest)
  assert.match(followUp.at(-1).content, /^Which end a run\?\n\nThis task has 30 calls[\s\S]*Turn helper cost budget: \$75\.00/)
})
