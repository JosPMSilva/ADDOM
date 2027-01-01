import { canonicalManagedUsage } from './agent-managed-runtime-values.mjs'
import { boundLocalQueueClock } from './local-model-activity.mjs'

export function createManagedCostBudgetHooks({ repository, runService, runId, attemptId, now = Date.now }) {
  const graph = repository.getRunGraph(runId)
  const localQueueClock = boundLocalQueueClock(runId)
  return {
    localQueueClock,
    ...(graph?.run.budgetSnapshot?.maxDurationMs > 0 ? {
      agentTimeBudget: { maxDurationMs: graph.run.budgetSnapshot.maxDurationMs,
        elapsedMs: Math.max(0, now() - graph.run.createdAt - (localQueueClock?.waitedMs() || 0)) },
    } : {}),
    ...(Number(graph?.run.budgetSnapshot?.maxCostUsd) > 0 ? {
      agentCostBudget: {
        maxCostUsd: Number(graph.run.budgetSnapshot.maxCostUsd),
        spentCostUsd: () => Number(repository.getTurnHelperSpendUsd(runId) || 0),
      },
    } : {}),
    onUsageUpdate: (usage, request) => runService.recordAttemptUsage({ attemptId, usage: canonicalManagedUsage(usage), request }),
    assertCostBudget: () => {
      const limit = Number(repository.getRunGraph(runId)?.run?.budgetSnapshot?.maxCostUsd)
      if (!(limit > 0)) return
      if (repository.getTurnHelperSpendUsd(runId) >= limit) throw Object.assign(new Error('This turn reached its cost limit.'), { code: 'agent_cost_limit', costLimit: limit })
    },
  }
}
