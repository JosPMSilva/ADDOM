import test from 'node:test'
import assert from 'node:assert/strict'

import {
  FANOUT_CONFIRM_DECISIONS,
  buildFanoutConfirmViewModel,
} from '../../src/renderer/components/agents/agent-fanout-confirm-view-model.mjs'
import { buildDelegationBadges } from '../../src/renderer/components/chat/moa-delegation-badges.mjs'
import { buildMoaHydratedActivity } from '../../src/renderer/store/chat/timeline-hydration-utils.mjs'
import { createMoaEventEmitter } from '../../src/main/chat/moa-event-persistence.mjs'
import { buildDelegationMeta } from '../../src/main/moa/delegation-tool-result.mjs'

test('fanout confirm view-model exposes only count-based admission choices', () => {
  const viewModel = buildFanoutConfirmViewModel({
    requestId: 'req-1',
    requestedCount: 12,
    threshold: 5,
    agents: [{ label: ' Read the docs ', providerId: 'openai', model: 'gpt-6-luna', reasoningEffort: 'high', canWriteFiles: true }, {}],
  })
  assert.deepEqual(viewModel, {
    requestId: 'req-1',
    requestedCount: 12,
    threshold: 5,
    agents: [{ label: 'Read the docs', providerId: 'openai', modelId: 'gpt-6-luna', metadata: { agentDefinition: { reasoningEffort: 'high' } }, canWriteFiles: true },
      { label: '', providerId: '', modelId: '', metadata: { agentDefinition: { reasoningEffort: '' } }, canWriteFiles: false }],
  })
  assert.deepEqual(FANOUT_CONFIRM_DECISIONS, {
    launchAll: 'launch_all',
    limit: 'limit',
    withoutAgents: 'without_agents',
    stopTurn: 'stop_turn',
  })
  assert.equal(buildFanoutConfirmViewModel({
    requestId: 'req-2',
    requestedCount: 5,
    threshold: 5,
  }), null)
})

test('delegation badges include planned-vs-actual tokens and usd badges', () => {
  const badges = buildDelegationBadges({
    isDelegationTool: true,
    type: 'result',
    taskCount: 3,
    requestedTaskCount: 5,
    plannedTaskCount: 3,
    executedTaskCount: 2,
    skippedTaskCount: 1,
    completed: 2,
    failed: 1,
    staged: 1,
    estimatedTokens: 1500,
    actualTokens: 900,
    estimatedUsd: 0.1234,
    actualUsd: 0.0678,
    parsedOk: true,
    durationMs: 4200,
    status: 'completed',
  })

  assert.ok(badges.includes('tasks 3'))
  assert.ok(badges.includes('req 5'))
  assert.ok(badges.includes('ran 2'))
  assert.ok(badges.includes('skip 1'))
  assert.ok(badges.includes('ok 2'))
  assert.ok(badges.includes('fail 1'))
  assert.ok(badges.includes('staged 1'))
  assert.ok(badges.includes('est 1500'))
  assert.ok(badges.includes('act 900'))
  assert.ok(badges.includes('est $0.12'))
  assert.ok(badges.includes('Estimated cost: $0.07'))
  assert.ok(badges.includes('parsed ok'))
  assert.ok(badges.includes('4s'))
  assert.ok(badges.includes('completed'))
})

test('delegation badges include cost-confidence and bounded synthesis metadata when present', () => {
  const badges = buildDelegationBadges({
    isDelegationTool: true,
    type: 'result',
    estimateConfidence: 'partial_request_fee',
    route: 'direct_fanout',
    initiator: 'user_direct',
    synthesisPayload: {
      agentOutputMode: 'bounded_excerpts',
      agentOutputsTruncated: true,
      agentOutputsIncluded: 2,
      agentOutputsChars: 1800,
    },
  })

  assert.ok(badges.includes('cost partial'))
  assert.ok(badges.includes('route fanout'))
  assert.ok(badges.includes('by user'))
  assert.ok(badges.includes('synth bounded_excerpts'))
  assert.ok(badges.includes('synth trunc'))
})

test('delegation badges fall back to total token badge when actual token count is unavailable', () => {
  const badges = buildDelegationBadges({
    isDelegationTool: true,
    type: 'result',
    totalTokens: 321,
  })
  assert.ok(badges.includes('ok 0'))
  assert.ok(badges.includes('fail 0'))
  assert.ok(badges.includes('321 tok'))
  assert.deepEqual(buildDelegationBadges({ isDelegationTool: false, type: 'result' }), [])
})

test('the plan names its task count, and the row shows the effort the helpers ran at', () => {
  const persisted = []
  createMoaEventEmitter({
    send: () => {},
    persistTimelineEvent: (kind, options) => persisted.push({ kind, ...options }),
    activeThreadId: 'thread-1',
    activeTurnId: 'turn-1',
    stepId: 'step-1',
    stepSequence: 1,
  })('moa:delegation-planned', { plannedTaskCount: 3 })
  assert.equal(persisted[0]?.content, 'MoA delegation planned (3 tasks).')

  assert.equal(buildMoaHydratedActivity('moa_delegation_planned', { plannedTaskCount: 3 }).label,
    'MoA plan (3 tasks)')
  assert.equal(buildMoaHydratedActivity('moa_delegation_planned', { plannedTaskCount: 1 }).label,
    'MoA plan (1 task)')
  assert.equal(buildMoaHydratedActivity('moa_delegation_planned', {}).label, 'MoA plan')

  const agents = Array.from({ length: 6 }, (_, index) => ({ taskId: `luna-${index}`, reasoningEffort: 'low' }))
  const meta = buildDelegationMeta({ agents }, { trimText: (value) => value })
  assert.equal(meta.reasoningEffort, 'low')
  const badges = buildDelegationBadges({ isDelegationTool: true, type: 'result', ...meta })
  assert.ok(badges.includes('effort low'))
  assert.ok(!badges.includes('medium'))

  const done = buildMoaHydratedActivity('moa_delegation_done', { status: 'completed', results: agents })
  assert.match(done.detail, /^reasoning_effort: low$/m)

  // Mixed or unset efforts show none rather than a misleading single value.
  const mixed = buildDelegationMeta({ agents: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }] }, { trimText: (value) => value })
  assert.equal(mixed.reasoningEffort, '')
  assert.equal(buildDelegationMeta({ agents: [{ reasoningEffort: 'provider_default' }] }, { trimText: (value) => value }).reasoningEffort, '')
  for (const unknown of [{ reasoningEffort: 'provider_default' }, {}]) {
    const partlyKnown = buildDelegationMeta({ agents: [{ reasoningEffort: 'low' }, unknown] }, { trimText: (value) => value })
    assert.equal(partlyKnown.reasoningEffort, '', 'a partially known effort does not describe all helpers')
  }
})
