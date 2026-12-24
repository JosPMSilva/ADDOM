import test from 'node:test'
import assert from 'node:assert/strict'
import { updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

const first = {
  threadId: 'thread',
  turnId: 'one',
  providerId: 'openai',
  modelId: 'gpt-5.4',
  round: 1,
  usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
  providerCachedReadTokens: 40,
  costUsd: 0.001,
  costAvailable: true,
  costBasis: 'reported_tokens',
}

test('thread spend replaces repeated round snapshots, sums later rounds, and keeps unavailable costs unknown', () => {
  let spend = updateThreadSpend(null, first)
  spend = updateThreadSpend(spend, { ...first, usage: { inputTokens: 110, outputTokens: 20, totalTokens: 130 } })
  spend = updateThreadSpend(spend, { ...first, round: 2 })
  assert.equal(spend.totalTokens, 250)
  assert.equal(spend.costUsd, 0.002)
  spend = updateThreadSpend(spend, { ...first, turnId: 'two', costUsd: null, costAvailable: false })
  assert.equal(spend.totalTokens, 370)
  assert.equal(spend.partialCost, true)
  assert.equal(spend.costUsd, 0.002)
})

test('local and legacy local usage has zero provider charge until a paid route is added', () => {
  let spend = updateThreadSpend(null, { ...first, providerId: 'ollama', modelId: 'fixture/local', costUsd: null, costAvailable: false, costBasis: 'unavailable' })
  assert.equal(spend.costUsd, 0)
  assert.equal(spend.localNoCharge, true)
  assert.equal(spend.partialCost, false)
  spend = updateThreadSpend(spend, { ...first, turnId: 'paid' })
  assert.equal(spend.localNoCharge, false)
  assert.equal(spend.costUsd, first.costUsd)
})

test('a positive recorded cost on a legacy local route survives spend hydration', () => {
  const spend = updateThreadSpend(null, { ...first, providerId: 'lmstudio', modelId: 'fixture/local' })
  assert.equal(spend.costUsd, first.costUsd)
  assert.equal(spend.localNoCharge, false)
  assert.equal(spend.partialCost, false)
})

test('reported spend and cache breakdown survive canonical reload with account plan semantics', () => {
  const { contextUsage } = mapTimelineFromPersistedEvents([
    { eventId: 1, createdAt: 1, kind: 'chat_usage', turnId: 'one', meta: first },
    {
      eventId: 2,
      createdAt: 2,
      kind: 'chat_usage',
      turnId: 'two',
      meta: {
        ...first,
        turnId: 'two',
        authMethod: 'account',
        costUsd: null,
        costAvailable: false,
        costBasis: 'included_in_plan',
      },
    },
  ])
  assert.equal(contextUsage.threadSpend.totalTokens, 240)
  assert.equal(contextUsage.threadSpend.cachedReadTokens, 80)
  assert.equal(contextUsage.threadSpend.includedInPlan, true)
  assert.equal(contextUsage.threadSpend.costUsd, 0.001)
  assert.equal(contextUsage.threadSpend.partialCost, false)
})

test('delegated spending contributes to totals without replacing the main context meter telemetry', () => {
  const { contextUsage } = mapTimelineFromPersistedEvents([
    { eventId: 1, createdAt: 1, kind: 'chat_usage', turnId: 'one', meta: { ...first, modelLimit: 200000 } },
    {
      eventId: 2,
      createdAt: 2,
      kind: 'chat_usage',
      turnId: 'one',
      meta: { ...first, providerId: 'delegation', modelId: 'delegation_one', spendOnly: true },
    },
  ])
  assert.equal(contextUsage.modelLimit, 200000)
  assert.equal(contextUsage.providerId, 'openai')
  assert.equal(contextUsage.threadSpend.totalTokens, 240)
  assert.equal(contextUsage.threadSpend.costUsd, 0.002)
})

test('separate compaction requests add to a generation round and replay idempotently', () => {
  let spend = updateThreadSpend(null, first)
  const compact = { ...first, spendOnly: true, usageKind: 'compaction', usageId: 'compact-one' }
  spend = updateThreadSpend(spend, compact)
  assert.equal(spend.totalTokens, 240)
  spend = updateThreadSpend(spend, { ...compact, round: 2 })
  assert.equal(spend.totalTokens, 240)
  spend = updateThreadSpend(spend, compact)
  assert.equal(spend.totalTokens, 240)
  spend = updateThreadSpend(spend, { ...compact, usageId: 'compact-two' })
  assert.equal(spend.totalTokens, 360)
  assert.equal(spend.costUsd, 0.003)
  spend = updateThreadSpend(spend, { ...first, usage: { ...first.usage, totalTokens: 130 } })
  assert.equal(spend.totalTokens, 370)
  assert.equal(Object.keys(spend.steps).length, 3)
})

test('spend preserves cache details when provider aliases are the only breakdown', () => {
  const spend = updateThreadSpend(null, { ...first, providerCachedReadTokens: undefined,
    usage: { ...first.usage, inputTokenDetails: { cacheReadTokens: 40, cacheWriteTokens: 20 } } })
  assert.equal(spend.cachedReadTokens, 40)
  assert.equal(spend.cachedWriteTokens, 20)
})
