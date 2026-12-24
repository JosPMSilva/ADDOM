import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalManagedUsage } from '../../src/main/agents/agent-managed-runtime-values.mjs'
import { calculateAgentUsageRollups } from '../../src/main/agents/agent-usage-accounting.mjs'
import { normalizeUsage, addUsage, createUsage } from '../../src/main/moa/usage-math.mjs'
import { updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'
import { makeAgentNode, makeAgentAttempt, makeAgentUsage } from '../helpers/agent-runtime-fixtures.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { projectAgentNode } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { usageBreakdown } from '../../src/common/chat/usage-breakdown.mjs'

test('mixed usage preserves agent, route and connection through rollups and turn replay', () => {
  const nodes = [makeAgentNode({ id: 'agent_root' }), ...['api', 'plan'].map(kind => makeAgentNode({
    id: `agent_${kind}`, parentNodeId: 'agent_root', providerId: 'openai', modelId: 'same-model',
    metadata: { agentDefinition: { label: `${kind} reader` } },
  }))]
  const attempts = ['api', 'plan'].map(kind => makeAgentAttempt(`agent_${kind}`, {
    usage: makeAgentUsage('exclusive', canonicalManagedUsage({ inputTokens: 100, outputTokens: 20,
      totalTokens: 120, authMethod: kind === 'api' ? 'api_key' : 'chatgpt_plan',
      costAvailable: kind === 'api', costUsd: kind === 'api' ? 0.02 : 0,
      costBasis: kind === 'api' ? 'reported_tokens' : 'included_in_plan' })),
  }))
  const rollups = calculateAgentUsageRollups({ nodes, attempts, rootNodeId: 'agent_root' })
  const usage = createUsage()
  addUsage(usage, normalizeUsage(rollups.run.inclusive))
  assert.equal(usage.breakdown.length, 2)
  assert.deepEqual(usage.breakdown.map(row => row.authMethod), ['api_key', 'chatgpt_plan'])
  assert.deepEqual(usage.breakdown.map(row => row.agentLabel), ['api reader', 'plan reader'])
  const event = { turnId: 'turn', providerId: 'delegation', modelId: 'del_1', spendOnly: true,
    providerUsageAvailable: true, usage, ...Object.fromEntries(['authMethod', 'costAvailable', 'costBasis', 'costUsd'].map(key => [key, usage[key]])) }
  const spend = updateThreadSpend(null, event)
  const replay = updateThreadSpend(spend, JSON.parse(JSON.stringify(event)))
  assert.equal(replay.totalTokens, 240)
  assert.equal(replay.costUsd, 0.02)
  assert.equal(replay.byConnection.api_key.totalTokens, 120)
  assert.equal(replay.byConnection.plan.totalTokens, 120)
  assert.equal(replay.breakdown.length, 2)
  const restored = mapTimelineFromPersistedEvents([{ eventId: 1, createdAt: 1, kind: 'chat_usage',
    turnId: 'turn', meta: JSON.parse(JSON.stringify(event)) }]).contextUsage.threadSpend
  assert.deepEqual(restored, spend)
  assert.deepEqual(projectAgentNode({ ...nodes[1], exclusiveUsage: rollups.byNode.agent_api.exclusive }).exclusiveUsage.breakdown,
    rollups.byNode.agent_api.exclusive.breakdown)
})

test('same model and round on different connections are distinct usage records', () => {
  const base = { turnId: 'turn', providerId: 'openai', modelId: 'model', round: 1,
    usage: { inputTokens: 100, outputTokens: 20 }, costAvailable: true, costUsd: 0.01 }
  const api = updateThreadSpend(null, { ...base, authMethod: 'api_key' })
  const mixed = updateThreadSpend(api, { ...base, authMethod: 'chatgpt_plan' })
  assert.equal(mixed.totalTokens, 240)
  assert.equal(mixed.byConnection.api_key.totalTokens, 120)
  assert.equal(mixed.byConnection.plan.totalTokens, 120)
  assert.equal(mixed.costUsd, 0.01)
})

test('provider-inclusive billing excludes descendants from the displayed split too', () => {
  const nodes = [makeAgentNode({ id: 'agent_root' }), makeAgentNode({ id: 'agent_child', parentNodeId: 'agent_root' })]
  const attempts = nodes.map((node, index) => makeAgentAttempt(node.id, {
    usage: makeAgentUsage(index === 0 ? 'inclusive' : 'exclusive', { inputTokens: 100, outputTokens: 20,
      totalTokens: 120, costAvailable: true, costUsd: 0.01, authMethod: 'api_key' }),
  }))
  const usage = calculateAgentUsageRollups({ nodes, attempts, rootNodeId: 'agent_root' }).run.inclusive
  assert.equal(usage.totalTokens, 120)
  assert.equal(usage.breakdown.length, 1)
  assert.equal(usage.breakdown[0].agentId, 'agent_root')
})

test('incomplete attribution stays unknown rather than assigning all tokens to a guessed connection', () => {
  const rows = usageBreakdown({ inputTokens: 100, outputTokens: 20, totalTokens: 120,
    breakdown: [{ inputTokens: 10, outputTokens: 1, totalTokens: 11, authMethod: 'chatgpt_plan' }] })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].connection, 'unknown')
  assert.equal(rows[0].totalTokens, 120)
  assert.equal(rows[0].costUsd, null)
  assert.equal(usageBreakdown({ inputTokens: 100, outputTokens: 20, breakdown: [null] })[0].connection, 'unknown')
})

