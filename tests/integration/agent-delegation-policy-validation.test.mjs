import test from 'node:test'
import assert from 'node:assert/strict'

import {
  assertNewerDelegationPolicy,
  checkDelegationAdmission,
  resolveDelegationPolicy,
  routeEffortWithin,
  routesWithinCeiling,
  SUBAGENT_STEPS,
  validateDelegationPolicy,
} from '../../src/common/agents/agent-delegation-grant.mjs'
import { admitManagedSpawn, spawnRouteRefusal } from '../../src/main/agents/agent-managed-spawn-grant.mjs'
import { createAgentChildRouteResolver } from '../../src/main/moa/agent-child-route-resolver.mjs'
import { delegationRunLimits } from '../../src/main/agents/agent-managed-run-lifecycle.mjs'
import { resolveAgentPolicyProfile } from '../../src/common/agents/agent-policy-profile.mjs'

function grant(overrides = {}) {
  return resolveDelegationPolicy({
    tasks: [{ task_id: 'task_a', count: 2, reasoning_effort: 'low', effective_effort: 'medium' }, { task_id: 'task_b' }],
    requestedStep: 'plus_4', settingStep: 'plus_2', ...overrides,
  })
}

test('Capacity cannot veto the granted total; follow-up execution nodes use only the hard descendant ceiling', () => {
  const delegation = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }, { task_id: 'b' }], requestedStep: 'plus_16', settingStep: 'plus_16' })
  const profile = resolveAgentPolicyProfile('conservative')
  const limits = delegationRunLimits(profile, delegation)
  assert.ok(limits.maxDescendants >= delegation.totalAgentLimit + delegation.requestedCount)
  assert.equal(limits.maxLiveAgents, profile.effectiveLimits.maxLiveAgents)
  assert.equal(delegationRunLimits(profile, null).maxDescendants, profile.effectiveLimits.maxDescendants)
})

test('every grant the resolver builds passes validation unchanged', () => {
  for (const step of SUBAGENT_STEPS) {
    const policy = grant({ requestedStep: step, settingStep: step })
    assert.deepEqual(validateDelegationPolicy(JSON.parse(JSON.stringify(policy))), policy)
  }
  const fallback = grant()
  assert.deepEqual(validateDelegationPolicy(fallback), fallback)
  assert.equal(fallback.adjustments[0].reason, 'above_setting')
})

test('an effort outside the known tiers is stored as provider default', () => {
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'task_a', reasoning_effort: 'turbo', effective_effort: 'HIGH' }] })
  assert.equal(policy.branches[0].requestedEffort, '')
  assert.equal(policy.branches[0].effectiveEffort, 'high')
  assert.equal(policy.branches[0].effortCeiling, 'provider_default')
  assert.deepEqual(validateDelegationPolicy(policy), policy)
})

test('validation refuses a grant larger than its step, count or request', () => {
  const policy = grant()
  const refusals = [
    [{ ...policy, extraAgentLimit: policy.extraAgentLimit + 1 }, /extraAgentLimit does not match/],
    [{ ...policy, totalAgentLimit: 64 }, /totalAgentLimit does not match/],
    [{ ...policy, maxSubagentLevels: 3 }, /maxSubagentLevels does not match/],
    [{ ...policy, maxLiveAgents: 8 }, /maxLiveAgents does not match/],
    [{ ...policy, requestedCount: 2 }, /requestedCount does not match/],
    [{ ...policy, effectiveStep: 'very_high' }, /above its requested step/],
    [{ ...policy, effectiveStep: 'plus_3' }, /effectiveStep is invalid/],
    [{ ...policy, branches: [{ ...policy.branches[0], effortCeiling: 'medium' }, policy.branches[1]] }, /effort ceiling above its request/],
    [{ ...policy, branches: [{ ...policy.branches[0], requestedEffort: 'turbo' }, policy.branches[1]] }, /not a known effort/],
    [{ ...policy, branches: [{ ...policy.branches[0], copies: 1.5 }, policy.branches[1]] }, /copies must be an integer/],
    [{ ...policy, branches: [policy.branches[0], { ...policy.branches[1], taskId: 'task_a' }], initialTaskIds: ['task_a', 'task_a'] }, /must not repeat/],
    [{ ...policy, initialTaskIds: ['task_b', 'task_a'] }, /initialTaskIds must match/],
    [{ ...policy, branches: [], initialTaskIds: [] }, /must list 1-64 tasks/],
    [{ ...policy, authorityRevision: 0 }, /authorityRevision must be an integer/],
    [{ ...policy, schemaVersion: 2 }, /schemaVersion must be 1/],
    [{ ...policy, adjustments: Array.from({ length: 17 }, () => policy.adjustments[0]) }, /at most 16 entries/],
    [null, /must be an object/],
  ]
  for (const [input, pattern] of refusals) assert.throws(() => validateDelegationPolicy(input), pattern)
})

test('validation keeps only the known fields and freezes the result', () => {
  const validated = validateDelegationPolicy({ ...grant(), spawnedAgents: 99, extra: 'x' })
  assert.equal('spawnedAgents' in validated, false)
  assert.equal('extra' in validated, false)
  assert.equal(Object.isFrozen(validated.branches[0]), true)
})

test('a grant update must raise the authority revision', () => {
  const current = grant()
  assert.throws(() => assertNewerDelegationPolicy(current, current), /must raise authorityRevision/)
  assert.doesNotThrow(() => assertNewerDelegationPolicy(current, { ...current, authorityRevision: 2 }))
  assert.doesNotThrow(() => assertNewerDelegationPolicy(null, current))
})

test('the admission predicate counts only extra agents, against the consumed count it is given', () => {
  const delegationPolicy = grant({ requestedStep: 'plus_2', settingStep: 'plus_2' })
  const base = { delegationPolicy, depth: 1, parentTask: { task_id: 'task_b' }, parentEffort: 'medium' }
  assert.equal(checkDelegationAdmission({ ...base, admissionKind: 'extra', consumedExtraAgents: 1 }).ok, true)
  assert.equal(checkDelegationAdmission({ ...base, admissionKind: 'extra', consumedExtraAgents: 2 }).reason, 'total_limit')
  for (const admissionKind of ['initial', 'followup', 'retry']) {
    const admitted = checkDelegationAdmission({ ...base, admissionKind, consumedExtraAgents: 2, requestedEffort: 'high' })
    assert.equal(admitted.ok, true)
    assert.equal(admitted.branchTaskId, 'task_b')
  }
  assert.equal(checkDelegationAdmission({ ...base, consumedExtraAgents: 0 }).reason, 'admission_unclassified')
  assert.equal(checkDelegationAdmission({ ...base, admissionKind: 'spawn' }).reason, 'admission_unclassified')
})

test('an extra agent stays at the lower of its parent and its branch request', () => {
  const delegationPolicy = grant({ requestedStep: 'plus_2', settingStep: 'plus_2' })
  const lowBranch = { delegationPolicy, depth: 1, admissionKind: 'extra', parentTask: { task_id: 'task_x', branch_task_id: 'task_a' } }
  const clamped = checkDelegationAdmission({ ...lowBranch, parentEffort: 'high', requestedEffort: 'high' })
  assert.equal(clamped.effort, 'low')
  assert.equal(clamped.branchTaskId, 'task_a')
  assert.deepEqual(clamped.adjustment, { reason: 'above_parent_effort', requested: 'high', effective: 'low' })
  const defaultBranch = checkDelegationAdmission({ ...lowBranch, parentTask: { task_id: 'task_b' }, parentEffort: 'xhigh', requestedEffort: 'high' })
  assert.equal(defaultBranch.effort, 'medium')
  assert.equal(checkDelegationAdmission({ ...lowBranch, parentTask: { task_id: 'task_missing' } }).reason, 'branch_unknown')
  assert.equal(checkDelegationAdmission({ ...lowBranch, depth: 2 }).reason, 'max_levels')
  assert.equal(checkDelegationAdmission({ ...lowBranch, delegationPolicy: grant({ requestedStep: 'off' }) }).reason, 'subagents_off')
})

test('the predicate uses logical depth, the parent node effort and the resolved child route', () => {
  const delegationPolicy = grant({ requestedStep: 'plus_2', settingStep: 'plus_2' })
  const base = { delegationPolicy, admissionKind: 'extra', parentTask: { task_id: 'task_b' } }
  // A follow-up node sits deeper in the graph but at the same logical level.
  assert.equal(checkDelegationAdmission({ ...base, depth: 3, logicalDepth: 1 }).ok, true)
  assert.equal(checkDelegationAdmission({ ...base, depth: 1, logicalDepth: 2 }).reason, 'max_levels')
  const lowParent = { agentDefinition: { reasoningEffort: 'low' } }
  const underLow = checkDelegationAdmission({ ...base, depth: 1, node: lowParent, requestedEffort: 'high' })
  assert.equal(underLow.ceiling, 'low')
  assert.equal(underLow.effort, 'low')
  assert.equal(checkDelegationAdmission({ ...base, depth: 1, node: lowParent, effectiveEffort: '' }).reason, 'effort_above_parent')
  assert.equal(checkDelegationAdmission({ ...base, depth: 1, node: lowParent, effectiveEffort: 'none' }).ok, true)
  assert.equal(checkDelegationAdmission({ ...base, depth: 1, node: lowParent, effectiveEffort: 'low' }).ok, true)
})

test('a malformed or missing revision is never newer', () => {
  const current = grant()
  for (const authorityRevision of [undefined, '2', Number.NaN, 2.5, Number.MAX_SAFE_INTEGER + 1, 0]) {
    assert.throws(() => assertNewerDelegationPolicy(current, { ...current, authorityRevision }), /authorityRevision must be an integer/)
  }
  assert.throws(() => assertNewerDelegationPolicy({ ...current, authorityRevision: 'x' }, { ...current, authorityRevision: 2 }), /authorityRevision must be an integer/)
  assert.throws(() => assertNewerDelegationPolicy(null, {}), /authorityRevision must be an integer/)
})

test('stored task IDs, efforts and labels are checked as they are, never rewritten', () => {
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }, { task_id: 'b' }], requestedStep: 'plus_1', settingStep: 'plus_1' })
  const withBranches = (branches, initialTaskIds = branches.map((branch) => branch.taskId)) => ({ ...policy, branches, initialTaskIds })
  const [first] = policy.branches
  const refusals = [
    // One ID holding a NUL must not stand for the two IDs a and b.
    [{ ...withBranches([{ ...first, taskId: 'a\u0000b' }]), initialTaskIds: ['a', 'b'] }, /contains control characters/],
    [withBranches([{ ...first, taskId: 'a\u0000b' }]), /control characters/],
    [withBranches([{ ...first, taskId: ' a' }, policy.branches[1]]), /surrounding spaces/],
    [withBranches([{ ...first, taskId: 7 }, policy.branches[1]]), /non-empty string/],
    [{ ...policy, initialTaskIds: ['a'] }, /initialTaskIds must match/],
    [{ ...policy, initialTaskIds: ['a', 'b', 'b'] }, /initialTaskIds must match/],
    [withBranches([{ ...first, requestedEffort: ['high'] }, policy.branches[1]]), /not a known effort/],
    [withBranches([{ ...first, requestedEffort: 'HIGH' }, policy.branches[1]]), /not a known effort/],
    [withBranches([{ ...first, effortCeiling: '' }, policy.branches[1]]), /effort ceiling above its request/],
    [{ ...policy, adjustments: [{ reason: ['above_setting'], requested: 'plus_2', effective: 'plus_1' }] }, /reason must be a one-line string/],
    [{ ...policy, adjustments: [{ reason: 'above_setting', requested: 'plus_2\n', effective: 'plus_1' }] }, /requested must be a one-line string/],
    [{ ...policy, responseLanguage: ['Portuguese'] }, /responseLanguage must be a one-line string/],
    [{ ...policy, responseLanguage: ' Portuguese' }, /responseLanguage must be one line/],
  ]
  for (const [input, pattern] of refusals) assert.throws(() => validateDelegationPolicy(input), pattern)
})

test('a refused route lists the ready routes that fit the ceiling, with the effort to ask', async () => {
  const routes = [
    { provider_id: 'ollama', model_id: 'qwen3', status: 'ready', reasoning_levels: [] },
    { provider_id: 'ollama', model_id: 'llama3', status: 'ready', reasoning_supported: false, reasoning_levels: [] },
    { provider_id: 'openai', model_id: 'gpt-6-luna', status: 'ready', reasoning_levels: ['minimal', 'low', 'high'] },
    { provider_id: 'openai', model_id: 'gpt-5.6-pro', status: 'ready', reasoning_levels: ['high', 'xhigh'] },
    { provider_id: 'cursor', model_id: 'auto', status: 'unavailable', reasoning_supported: false },
  ]
  assert.deepEqual(routesWithinCeiling(routes, 'low'), [
    { provider_id: 'ollama', model_id: 'llama3', reasoning_effort: 'none' },
    { provider_id: 'openai', model_id: 'gpt-6-luna', reasoning_effort: 'low' },
  ])
  assert.equal(routeEffortWithin(routes[2], ''), 'low')
  assert.equal(routeEffortWithin(routes[0], 'xhigh'), '')
  const resolver = createAgentChildRouteResolver({ moaRoles: [], routes, policy: {}, getApiKey: () => 'key', agentRuntime: {} })
  const route = await resolver({ providerId: 'ollama', modelId: 'qwen3', task: 'Check.', parentRole: { reasoningEffort: 'low' }, ceiling: 'low' })
  assert.equal((await resolver({ providerId: 'ollama', modelId: 'qwen3', task: 'Check.' })).routesWithinCeiling, undefined)
  const policy = { delegation: grant({ requestedStep: 'plus_2', settingStep: 'plus_2' }), effectiveLimits: { maxDepth: 4 } }
  const runAuthority = { getForRun: () => ({ delegationPolicy: policy.delegation, consumedExtraAgents: 0 }),
    getParticipantForNode: () => ({ logicalDepth: 1, branchTaskId: 'task_b' }) }
  const admitted = admitManagedSpawn({ policy, runAuthority, node: { depth: 1 }, parentRole: { reasoningEffort: 'low' }, parentTask: { task_id: 'task_b' } })
  const refused = spawnRouteRefusal(route, admitted)
  assert.equal(refused.reason, 'effort_above_parent')
  assert.equal(refused.ceiling, 'low')
  assert.deepEqual(refused.ready_alternatives.map((alt) => alt.model_id), ['llama3', 'gpt-6-luna'])
  assert.match(refused.message, /would run at its provider default reasoning, above this agent's low ceiling/)
  assert.match(refused.message, /ollama\/llama3 at none; openai\/gpt-6-luna at low\./)
  const none = spawnRouteRefusal({ ...route, routesWithinCeiling: [] }, admitManagedSpawn({ policy, runAuthority, node: { depth: 1 },
    parentRole: { reasoningEffort: 'low' }, parentTask: { task_id: 'task_b' } }))
  assert.match(none.message, /No ready route fits the ceiling; finish the task yourself\./)
})

test('the Capacity profile no longer lowers the depth Extra subagents allows', () => {
  const conservative = resolveAgentPolicyProfile('conservative')
  const balanced = resolveAgentPolicyProfile('balanced')
  const deep = (step, policy = balanced) => delegationRunLimits(policy,
    resolveDelegationPolicy({ tasks: [{ task_id: 'task_a' }], requestedStep: step, settingStep: step })).maxDepth
  // Very high allows three subagent levels below the requested agents (depth 4), whatever the profile.
  assert.equal(conservative.effectiveLimits.maxDepth < 4, true)
  assert.equal(deep('very_high', conservative), 4)
  // The tree keeps room for follow-up turns; the grant, not this cap, refuses subagents at Off.
  assert.equal(deep('off'), balanced.effectiveLimits.maxDepth)
  assert.equal(checkDelegationAdmission({ delegationPolicy: resolveDelegationPolicy({ tasks: [{ task_id: 'task_a' }] }),
    consumedExtraAgents: 0, depth: 1, parentTask: { branch_task_id: 'task_a' }, admissionKind: 'extra' }).reason, 'subagents_off')
  // Capacity still sets how many run at once, and a provider hint can still narrow depth.
  assert.equal(delegationRunLimits(conservative, grant()).maxLiveAgents, conservative.effectiveLimits.maxLiveAgents)
  const hinted = resolveAgentPolicyProfile('balanced', { providerHints: { maxDepthHint: 2 } })
  assert.equal(deep('very_high', hinted), 2)
  // A run without a grant keeps the profile limits.
  assert.equal(delegationRunLimits(conservative, null), conservative.effectiveLimits)
})
