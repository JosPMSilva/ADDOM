import test from 'node:test'
import assert from 'node:assert/strict'

import { assertNewerDelegationPolicy, checkSpawnAdmission, resolveDelegationPolicy, validateDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'
import { buildRaisedDelegationPolicy, describeDelegationRaise } from '../../src/common/agents/delegation-step-raise.mjs'

const tasks = [{ task_id: 'a', count: 2, reasoning_effort: 'high' }, { task_id: 'b' }]
const at = (step, extra = {}) => resolveDelegationPolicy({ tasks, requestedStep: step, settingStep: step, responseLanguage: 'Portuguese', ...extra })

test('an initial step Deny survives validation and prevents another raise for this request', () => {
  const policy = resolveDelegationPolicy({ tasks, requestedStep: 'plus_4', settingStep: 'plus_2', stepRaiseDenied: true })
  assert.equal(policy.effectiveStep, 'plus_2')
  assert.equal(policy.stepRaiseDenied, true)
  const restored = validateDelegationPolicy(JSON.parse(JSON.stringify(policy)))
  assert.equal(restored.stepRaiseDenied, true)
  assert.equal(buildRaisedDelegationPolicy(restored), null)
  assert.equal(buildRaisedDelegationPolicy(at('plus_2')).effectiveStep, 'plus_4', 'a new request can still ask')
  assert.throws(() => validateDelegationPolicy({ ...policy, stepRaiseDenied: 'false' }), /stepRaiseDenied/)
})

test('a used-up grant moves to the next step as a newer, valid revision', () => {
  const current = at('plus_2')
  const next = buildRaisedDelegationPolicy(current, 'total_limit')
  assert.equal(next.effectiveStep, 'plus_4')
  assert.equal(next.extraAgentLimit, 4)
  assert.equal(next.authorityRevision, 2)
  assert.equal(next.responseLanguage, 'Portuguese')
  assert.deepEqual(next.branches, current.branches)
  assert.deepEqual(validateDelegationPolicy(next), next)
  assert.doesNotThrow(() => assertNewerDelegationPolicy(current, next))
  // The spawn that was refused fits under the raised grant.
  assert.equal(checkSpawnAdmission({ delegationPolicy: current, depth: 1, spawnedAgents: 2 }).reason, 'total_limit')
  assert.equal(checkSpawnAdmission({ delegationPolicy: next, depth: 1, spawnedAgents: 2 }).ok, true)
  assert.deepEqual(describeDelegationRaise(current, next), { fromStep: 'plus_2', toStep: 'plus_4', usedExtraAgents: 2, nextExtraAgents: 4 })
})

test('each raise asks for one step only, up to Very high, and never past it', () => {
  let policy = at('plus_1')
  const steps = []
  for (let next = buildRaisedDelegationPolicy(policy); next; next = buildRaisedDelegationPolicy(policy)) {
    steps.push(next.effectiveStep)
    assert.equal(next.authorityRevision, policy.authorityRevision + 1)
    policy = next
  }
  assert.deepEqual(steps, ['plus_2', 'plus_4', 'plus_8', 'plus_16', 'very_high'])
  assert.equal(buildRaisedDelegationPolicy(at('very_high')), null)
})

test('a depth limit is never raised, since that would climb more than one step', () => {
  assert.equal(buildRaisedDelegationPolicy(at('plus_2'), 'max_levels'), null)
  assert.equal(buildRaisedDelegationPolicy(at('plus_4'), 'max_levels'), null)
})

test('no raise when the next step would give fewer extra agents', () => {
  // Very high has a fixed total, so a large request gets fewer extra agents there than at +16.
  const large = (step) => resolveDelegationPolicy({ tasks: [{ task_id: 'a', count: 60 }], requestedStep: step, settingStep: step })
  assert.ok(large('very_high').extraAgentLimit < large('plus_16').extraAgentLimit)
  assert.equal(buildRaisedDelegationPolicy(large('plus_16')), null)
  assert.equal(buildRaisedDelegationPolicy(at('plus_16')).effectiveStep, 'very_high')
})

test('Sub-agents off and other refusals are never raised', () => {
  assert.equal(buildRaisedDelegationPolicy(at('off'), 'total_limit'), null)
  assert.equal(buildRaisedDelegationPolicy(at('plus_2'), 'subagents_off'), null)
  assert.equal(buildRaisedDelegationPolicy(at('plus_2'), 'effort_above_parent'), null)
  assert.equal(buildRaisedDelegationPolicy(at('plus_2'), 'budget_unavailable'), null)
})

test('the step the root first asked for stays on record above the raised step', () => {
  const limited = resolveDelegationPolicy({ tasks, requestedStep: 'plus_8', settingStep: 'plus_1' })
  assert.equal(limited.effectiveStep, 'plus_1')
  const next = buildRaisedDelegationPolicy(limited)
  assert.equal(next.effectiveStep, 'plus_2')
  assert.equal(next.requestedStep, 'plus_8')
  assert.deepEqual(next.adjustments, [{ reason: 'above_setting', requested: 'plus_8', effective: 'plus_2' }])
  assert.deepEqual(validateDelegationPolicy(next), next)
})

test('a malformed grant is refused rather than raised', () => {
  assert.throws(() => buildRaisedDelegationPolicy({ ...at('plus_2'), extraAgentLimit: 40 }), /does not match its step/)
})

test('a raise keeps earlier adjustment records and replaces only the setting row', () => {
  const route = { reason: 'route_adjustment', requested: 'high', effective: 'low' }
  const withRoute = (policy, extra = []) => validateDelegationPolicy({ ...policy, adjustments: [route, ...extra, ...policy.adjustments] })
  assert.deepEqual(buildRaisedDelegationPolicy(withRoute(at('plus_1'))).adjustments, [route])
  const asked = withRoute(at('plus_8', { settingStep: 'plus_1' }))
  assert.deepEqual(buildRaisedDelegationPolicy(asked).adjustments, [route, { reason: 'above_setting', requested: 'plus_8', effective: 'plus_2' }])
  // At the cap the oldest records give way, never the setting row.
  const many = Array.from({ length: 16 }, (_, index) => ({ reason: 'route_adjustment', requested: 'high', effective: String(index) }))
  const full = buildRaisedDelegationPolicy(validateDelegationPolicy({ ...asked, adjustments: many })).adjustments
  assert.equal(full.length, 16)
  assert.deepEqual(full.at(-1), { reason: 'above_setting', requested: 'plus_8', effective: 'plus_2' })
  assert.equal(full[0].effective, '1', 'the oldest record was dropped to stay within the cap')
})
