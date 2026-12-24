import test from 'node:test'
import assert from 'node:assert/strict'
import { createManagedCostBudgetHooks } from '../../src/main/agents/agent-managed-cost-budget.mjs'

function hooksFor(graph, spend) {
  const repository = { getRunGraph: () => graph, getTurnHelperSpendUsd: () => spend.value }
  return createManagedCostBudgetHooks({ repository, runService: {}, runId: 'run' })
}

test('a zero, absent or unavailable cost limit does not stop agent rounds', () => {
  for (const graph of [null, { run: {} }, { run: { budgetSnapshot: { maxCostUsd: 0 } } }]) {
    const hooks = hooksFor(graph, { value: 5 })
    assert.doesNotThrow(hooks.assertCostBudget)
    assert.equal(hooks.agentTimeBudget, undefined, 'no invented duration when no run limit was recorded')
  }
})

test('a positive cost limit stops agent rounds once the turn helper spend reaches it', () => {
  const spend = { value: 0.99 }
  const hooks = hooksFor({ run: { budgetSnapshot: { maxCostUsd: 1 } } }, spend)
  assert.doesNotThrow(hooks.assertCostBudget)
  spend.value = 1
  assert.throws(hooks.assertCostBudget, { code: 'agent_cost_limit', costLimit: 1, message: 'This turn reached its cost limit.' })
})
