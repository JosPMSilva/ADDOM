import test from 'node:test'
import assert from 'node:assert/strict'

import Database from 'better-sqlite3'

import {
  checkSpawnAdmission,
  clampChildEffort,
  isEffortRaise,
  isSpawnOffered,
  lowerEffort,
  normalizeResponseLanguage,
  resolveDelegationPolicy,
  SUBAGENT_STEPS,
  withResponseLanguage,
} from '../../src/common/agents/agent-delegation-grant.mjs'
import { normalizeAgentSettings } from '../../src/common/agents/agent-settings.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import {
  admitManagedSpawn,
  assertHelperEffortWithinRequest,
  requestedHelperEffort,
  spawnRouteRefusal,
} from '../../src/main/agents/agent-managed-spawn-grant.mjs'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { buildAgentMessages } from '../../src/main/moa/agent-runtime-helpers.mjs'
import { MOA_DELEGATION_TOOLS } from '../../src/main/tools/tool-definitions-moa.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'

const two = [{ task_id: 'a', reasoning_effort: 'low' }, { task_id: 'b', reasoning_effort: 'medium' }]

test('each step bounds the extra agents, levels and live agents of a two-helper delegation', () => {
  const expected = {
    off: [0, 2, 0, 2],
    plus_1: [1, 3, 1, 3],
    plus_2: [2, 4, 1, 4],
    plus_4: [4, 6, 1, 4],
    plus_8: [8, 10, 2, 6],
    plus_16: [16, 18, 2, 8],
    very_high: [62, 64, 3, 8],
  }
  assert.deepEqual(Object.keys(expected), SUBAGENT_STEPS)
  for (const [step, [extra, total, levels, live]] of Object.entries(expected)) {
    const policy = resolveDelegationPolicy({ tasks: two, requestedStep: step, settingStep: 'very_high' })
    assert.deepEqual(
      [policy.extraAgentLimit, policy.totalAgentLimit, policy.maxSubagentLevels, policy.maxLiveAgents],
      [extra, total, levels, live], step)
    assert.equal(policy.effectiveStep, step)
  }
})

test('the requested count is the sum of task copies, and the default setting is off', () => {
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'a', count: 3 }, { task_id: 'b' }] })
  assert.equal(policy.requestedCount, 4)
  assert.equal(policy.totalAgentLimit, 4)
  assert.equal(policy.effectiveStep, 'off')
  assert.deepEqual(policy.initialTaskIds, ['a', 'b'])
  assert.equal(resolveDelegationPolicy({ tasks: two, requestedStep: 'unknown', settingStep: 'plus_4' }).effectiveStep, 'off')
})

test('an omitted step inherits the setting, explicit choices narrow, and the durable tree enforces two extras', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }], settingStep: 'plus_2' })
  assert.equal(delegationPolicy.effectiveStep, 'plus_2')
  assert.equal(resolveDelegationPolicy({ tasks: two, settingStep: 'plus_2', requestedStep: 'off' }).effectiveStep, 'off')
  assert.equal(resolveDelegationPolicy({ tasks: two, settingStep: 'plus_2', requestedStep: 'plus_1' }).extraAgentLimit, 1)
  assert.equal(resolveDelegationPolicy({ tasks: two, settingStep: 'off' }).effectiveStep, 'off')
  const { spawnResults, nodes } = await runTree({ delegationPolicy, spawnsPerHelper: 3 })
  assert.equal(spawnResults.filter(result => result.status !== 'rejected').length, 2)
  assert.equal(nodes.length, 4)
  for (const result of spawnResults.filter(result => result.status === 'rejected')) assert.equal(result.reason, 'total_limit')
})

test('a step above the user setting falls back to the setting unless that step was approved', () => {
  const above = resolveDelegationPolicy({ tasks: two, requestedStep: 'plus_4', settingStep: 'plus_1' })
  assert.equal(above.effectiveStep, 'plus_1')
  assert.deepEqual(above.adjustments, [{ reason: 'above_setting', requested: 'plus_4', effective: 'plus_1' }])
  const approved = resolveDelegationPolicy({ tasks: two, requestedStep: 'plus_4', settingStep: 'plus_1', approvedStep: 'plus_4' })
  assert.equal(approved.effectiveStep, 'plus_4')
  assert.deepEqual(approved.adjustments, [])
  assert.equal(resolveDelegationPolicy({ tasks: two, requestedStep: 'plus_4', settingStep: 'off', approvedStep: 'plus_8' }).effectiveStep, 'off')
})

test('a branch keeps the root request for effort, and its ceiling is the lower of request and route', () => {
  const policy = resolveDelegationPolicy({ tasks: [
    { task_id: 'a', reasoning_effort: 'medium', effective_effort: 'low' },
    { task_id: 'b', reasoning_effort: 'low', effective_effort: 'high' },
    { task_id: 'c' },
  ] })
  assert.deepEqual(policy.branches.map(({ requestedEffort, effectiveEffort, effortCeiling }) => [requestedEffort, effectiveEffort, effortCeiling]),
    [['medium', 'low', 'low'], ['low', 'high', 'low'], ['', '', 'provider_default']])
})

test('saved agent settings start with sub-agents off, whatever profile was saved', () => {
  assert.equal(normalizeAgentSettings({}).subagentStep, 'off')
  assert.equal(normalizeAgentSettings({ defaultProfile: 'ultra' }).subagentStep, 'off')
  assert.equal(normalizeAgentSettings({ subagentStep: 'plus_2' }).subagentStep, 'plus_2')
  assert.equal(normalizeAgentSettings({ subagentStep: 'lots' }).subagentStep, 'off')
})

test('spawning is offered only within the granted levels and admitted only within the extra agents', () => {
  const off = resolveDelegationPolicy({ tasks: two })
  const small = resolveDelegationPolicy({ tasks: two, requestedStep: 'plus_2', settingStep: 'plus_2' })
  assert.equal(isSpawnOffered({ delegationPolicy: off, depth: 1 }), false)
  assert.equal(isSpawnOffered({ delegationPolicy: null, depth: 1 }), false)
  assert.equal(isSpawnOffered({ delegationPolicy: small, depth: 0 }), false)
  assert.equal(isSpawnOffered({ delegationPolicy: small, depth: 1 }), true)
  assert.equal(isSpawnOffered({ delegationPolicy: small, depth: 2 }), false)
  assert.equal(checkSpawnAdmission({ delegationPolicy: off, depth: 1 }).reason, 'subagents_off')
  assert.equal(checkSpawnAdmission({ delegationPolicy: small, depth: 2 }).reason, 'max_levels')
  assert.equal(checkSpawnAdmission({ delegationPolicy: small, depth: 1, spawnedAgents: 1 }).ok, true)
  assert.equal(checkSpawnAdmission({ delegationPolicy: small, depth: 1, spawnedAgents: 2 }).reason, 'total_limit')
})

test('a child never runs above its parent effort and inherits it when it asks for none', () => {
  assert.deepEqual(clampChildEffort({ requested: '', parent: 'medium' }), { effort: 'medium', adjustment: null })
  assert.deepEqual(clampChildEffort({ requested: 'low', parent: 'medium' }), { effort: 'low', adjustment: null })
  assert.deepEqual(clampChildEffort({ requested: 'high', parent: 'medium' }),
    { effort: 'medium', adjustment: { reason: 'above_parent_effort', requested: 'high', effective: 'medium' } })
  // Provider default compares as medium, and a lowered request runs at medium.
  assert.equal(clampChildEffort({ requested: 'high', parent: '' }).effort, 'medium')
  assert.equal(clampChildEffort({ requested: 'xhigh', parent: 'provider_default' }).effort, 'medium')
  assert.equal(clampChildEffort({ requested: 'low', parent: '' }).effort, 'low')
  assert.equal(clampChildEffort({ requested: 'medium', parent: 'provider_default' }).effort, 'medium')
})

test('delegate_tasks states the sub-agent step as one top-level structural field', () => {
  const schema = MOA_DELEGATION_TOOLS.find((tool) => tool.name === 'delegate_tasks').parameters
  assert.deepEqual(schema.properties.subagent_step.enum, SUBAGENT_STEPS)
  assert.deepEqual(schema.required, ['tasks'])
  assert.equal('subagent_step' in schema.properties.tasks.items.properties, false)
})

test('delegate_tasks states the user language once, and every task carries it into the helper prompt', () => {
  const schema = MOA_DELEGATION_TOOLS.find((tool) => tool.name === 'delegate_tasks').parameters
  assert.equal(schema.properties.response_language.type, 'string')
  assert.equal('response_language' in schema.properties.tasks.items.properties, false)
  assert.equal(normalizeResponseLanguage('  Portuguese\n(Portugal) '), 'Portuguese (Portugal)')
  assert.equal(normalizeResponseLanguage('x'.repeat(90)).length, 64)
  const tasks = [{ task_id: 'a', instruction: 'Compare prices.' }]
  assert.equal(withResponseLanguage(tasks, ''), tasks)
  const [stated] = withResponseLanguage(tasks, 'Portuguese (Portugal)')
  assert.equal(stated.response_language, 'Portuguese (Portugal)')
  const prompt = (task) => buildAgentMessages(task, { name: 'scout' })[1].content
  assert.match(prompt(stated), /Write your final answer in Portuguese \(Portugal\), the language the user writes in/)
  assert.match(prompt(tasks[0]), /same language as the task instruction/)
})

function role(id, reasoningEffort) {
  return { id, name: id, providerId: 'openrouter', model: `model-${id}`, canWriteFiles: false, reasoningEffort }
}

function task(taskId) {
  return { task_id: taskId, instruction: `Do ${taskId}.`, injected_context: 'Test context', expected_output_format: 'Concise result' }
}

function authorityFor(delegationPolicy, branchTaskId = 'a') {
  return { getForRun: () => ({ delegationPolicy, consumedExtraAgents: 0 }),
    getParticipantForNode: () => ({ logicalDepth: 1, branchTaskId }) }
}

async function runTree({
  delegationPolicy, spawnsPerHelper = 1, childEffort = '', routeEffort = null, failFirstRoute = false, responseLanguage = '',
  helperEffort = 'medium',
}) {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const spawnResults = []
  const childTasks = []
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({
    runSingleAgentFn: async (currentTask, _role, _key, _folder, _legacy, _signal, runtime) => {
      if (!currentTask.task_id.startsWith('helper_')) childTasks.push(currentTask)
      if (currentTask.task_id.startsWith('helper_')) {
        for (let index = 0; index < spawnsPerHelper; index += 1) {
          spawnResults.push(await runtime.managedAgentRuntime.spawnAgent({
            owner: runtime.agentCollaborationContext, task: 'Search one more retailer.',
            role: 'scout', reasoningEffort: childEffort,
          }).catch((error) => ({ status: 'thrown', message: error.message })))
        }
      }
      return { status: 'completed', output: `${currentTask.task_id} done.`, usage: null, stagedChanges: [] }
    },
  }))
  const runtime = createManagedAgentRuntime({
    db, adapterRegistry: registry,
    resolveChildRoute: ({ reasoningEffort, role: label }) => {
      if (failFirstRoute) {
        failFirstRoute = false
        throw new Error('route lookup failed')
      }
      return { role: role(label || 'child', routeEffort ?? reasoningEffort), apiKey: '', projectFolder: 'C:/workspace/project-01' }
    },
  })
  try {
    const result = await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_d95', rootTaskSummary: 'Compare prices.',
      ...(delegationPolicy ? { delegationPolicy } : {}),
      tasks: ['helper_a', 'helper_b'].map((id) => ({
        task: { ...task(id), ...(responseLanguage ? { response_language: responseLanguage } : {}) }, role: role(id, helperEffort), apiKey: '', projectFolder: 'C:/workspace/project-01',
      })),
    })
    const graph = runtime.repository.getRunGraph(result.runId)
    return { spawnResults, childTasks, run: graph.run, nodes: graph.nodes.filter((node) => node.id !== graph.run.rootNodeId) }
  } finally {
    await runtime.shutdown()
    db.close()
  }
}

test('a two-helper delegation with no grant stays at two agents', async () => {
  const { spawnResults, nodes } = await runTree({ delegationPolicy: null, spawnsPerHelper: 3 })
  assert.equal(spawnResults.length, 6)
  for (const spawned of spawnResults) {
    assert.equal(spawned.status, 'rejected')
    assert.equal(spawned.code, 'spawn_not_granted')
    assert.equal(spawned.reason, 'subagents_off')
  }
  assert.equal(nodes.length, 2)
})

test('a granted step admits exactly its extra agents across the whole tree', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }],
    requestedStep: 'plus_1', settingStep: 'plus_1' })
  const { spawnResults, nodes } = await runTree({ delegationPolicy, spawnsPerHelper: 2 })
  assert.equal(spawnResults.filter((spawned) => spawned.status !== 'rejected').length, 1)
  assert.deepEqual(spawnResults.filter((spawned) => spawned.status === 'rejected').map((spawned) => spawned.reason),
    ['total_limit', 'total_limit', 'total_limit'])
  assert.equal(nodes.length, 3)
})

test('a child asking for high effort under a medium parent runs at medium, and a route above it is refused', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }],
    requestedStep: 'plus_2', settingStep: 'plus_2' })
  const clamped = await runTree({ delegationPolicy, childEffort: 'high' })
  const admitted = clamped.spawnResults.filter((spawned) => spawned.status !== 'rejected')
  assert.equal(admitted.length, 2)
  for (const spawned of admitted) {
    assert.equal(spawned.reasoningEffort, 'medium')
    assert.deepEqual(spawned.adjustments[0], { reason: 'above_parent_effort', requested: 'high', effective: 'medium' })
  }
  const forced = await runTree({ delegationPolicy, routeEffort: 'xhigh' })
  assert.deepEqual(forced.spawnResults.map((spawned) => spawned.reason), ['effort_above_parent', 'effort_above_parent'])
  assert.equal(forced.nodes.length, 2)
})

test('a spawn whose route throws uses no slot of the grant', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }],
    requestedStep: 'plus_1', settingStep: 'plus_1' })
  const { spawnResults, nodes } = await runTree({ delegationPolicy, spawnsPerHelper: 2, failFirstRoute: true })
  // Helpers run in parallel; the ledger only counts a spawn once it is queued.
  assert.equal(spawnResults.filter((spawned) => spawned.status === 'thrown').length, 1)
  assert.equal(spawnResults.filter((spawned) => !['rejected', 'thrown'].includes(spawned.status)).length, 1)
  assert.equal(nodes.length, 3)
})

test('an agent a helper starts answers in the language the root stated', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }],
    requestedStep: 'plus_2', settingStep: 'plus_2' })
  const { childTasks } = await runTree({ delegationPolicy, responseLanguage: 'Portuguese (Portugal)' })
  assert.equal(childTasks.length, 2)
  for (const child of childTasks) assert.equal(child.response_language, 'Portuguese (Portugal)')
  const plain = await runTree({ delegationPolicy })
  for (const child of plain.childTasks) assert.equal('response_language' in child, false)
})

test('a child stays at the effort the root asked for its branch, even when it asks for more', async () => {
  // The helpers run at the low the root asked: a helper route above the request
  // is refused at initial admission (budget ledger) until the approval card exists.
  const delegationPolicy = resolveDelegationPolicy({ tasks: [
    { task_id: 'helper_a', reasoning_effort: 'low', effective_effort: 'low' },
    { task_id: 'helper_b', reasoning_effort: 'low', effective_effort: 'low' },
  ], requestedStep: 'plus_2', settingStep: 'plus_2' })
  const { spawnResults, childTasks } = await runTree({ delegationPolicy, childEffort: 'medium', helperEffort: 'low' })
  assert.deepEqual(spawnResults.map((spawned) => spawned.reasoningEffort), ['low', 'low'])
  for (const spawned of spawnResults) {
    assert.deepEqual(spawned.adjustments[0], { reason: 'above_parent_effort', requested: 'medium', effective: 'low' })
  }
  assert.deepEqual(childTasks.map((child) => child.branch_task_id).sort(), ['helper_a', 'helper_b'])
})

test('the spawn pre-check counts from the admitted helpers, holds nothing, and fails closed', () => {
  const delegation = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], requestedStep: 'plus_1', settingStep: 'plus_1' })
  const node = { depth: 1 }
  const parentTask = { task_id: 'a' }
  const policy = { delegation, effectiveLimits: { maxDepth: 4 } }
  let consumed = 0
  const runAuthority = { getForRun: ({ runId }) => {
    assert.equal(runId, 'run_01')
    return { consumedExtraAgents: consumed, delegationPolicy: delegation }
  }, getParticipantForNode: () => ({ logicalDepth: 1, branchTaskId: 'a' }) }
  assert.equal(admitManagedSpawn({ policy, runAuthority, runId: 'run_01', node, parentTask }).refusal, undefined)
  // Nothing is held: a second pre-check before the ledger admits still passes.
  assert.equal(admitManagedSpawn({ policy, runAuthority, runId: 'run_01', node, parentTask }).refusal, undefined)
  assert.equal('spawnedAgents' in policy, false)
  consumed = 1
  assert.equal(admitManagedSpawn({ policy, runAuthority, runId: 'run_01', node, parentTask }).refusal.reason, 'total_limit')
  const unreadable = { getForRun: () => { throw new TypeError('run budget is not initialized') } }
  const refused = admitManagedSpawn({ policy, runAuthority: unreadable, runId: 'run_01', node, parentTask }).refusal
  assert.equal(refused.reason, 'grant_unavailable')
  assert.match(refused.message, /cannot read this delegation's grant/)
})

test('provider default compares as medium and never raises the lower effort', () => {
  assert.equal(lowerEffort('', 'high'), '')
  assert.equal(lowerEffort('provider_default', 'high'), '')
  assert.equal(lowerEffort('high', ''), '')
  assert.equal(lowerEffort('medium', ''), 'medium')
  assert.equal(lowerEffort('low', 'provider_default'), 'low')
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'a', effective_effort: 'high' }] })
  assert.equal(policy.branches[0].effortCeiling, 'provider_default')
  assert.equal(isEffortRaise({ requested: '', effective: 'high' }), true)
  assert.equal(isEffortRaise({ requested: 'high', effective: 'low' }), false)
  // A provider-default route counts as medium, so it is above a low request.
  assert.equal(isEffortRaise({ requested: 'low', effective: '' }), true)
  assert.equal(isEffortRaise({ requested: '', effective: '' }), false)
  assert.equal(isEffortRaise({ requested: 'low', effective: 'none' }), false)
})

test('a child under a provider-default branch stays at medium or below', () => {
  const delegation = resolveDelegationPolicy({ tasks: [{ task_id: 'a', effective_effort: 'high' }], requestedStep: 'plus_1', settingStep: 'plus_1' })
  const policy = { delegation, effectiveLimits: { maxDepth: 4 } }
  const grant = admitManagedSpawn({ policy, runAuthority: authorityFor(delegation), node: { depth: 1 }, parentRole: { reasoningEffort: 'high' }, parentTask: { task_id: 'a' }, reasoningEffort: 'high' })
  assert.equal(grant.ceiling, '')
  assert.equal(grant.reasoningEffort, 'medium')
  assert.equal(spawnRouteRefusal({ role: { reasoningEffort: 'high' } }, grant).reason, 'effort_above_parent')
})

test('a spawn from an agent whose branch is unknown is refused', () => {
  const delegation = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], requestedStep: 'plus_1', settingStep: 'plus_1' })
  const policy = { delegation, effectiveLimits: { maxDepth: 4 } }
  assert.equal(admitManagedSpawn({ policy, runAuthority: authorityFor(delegation, 'other'), node: { depth: 1 }, parentTask: { task_id: 'other' } }).refusal.reason, 'branch_unknown')
})

test('an initial helper whose route only runs above the request does not start', () => {
  const adapted = { reasoningEffort: 'high', agentDefinition: { requestedReasoningEffort: 'low' } }
  assert.equal(requestedHelperEffort({ reasoning_effort: 'medium' }, adapted), 'low')
  assert.throws(() => assertHelperEffortWithinRequest({}, adapted), { code: 'effort_above_request' })
  assert.doesNotThrow(() => assertHelperEffortWithinRequest({}, { reasoningEffort: 'low', agentDefinition: { requestedReasoningEffort: 'high' } }))
  // A configured role with no definition record: the task's request, then the role's own level.
  assert.equal(requestedHelperEffort({ reasoning_effort: 'low' }, { reasoningEffort: 'medium' }), 'low')
  assert.throws(() => assertHelperEffortWithinRequest({ reasoning_effort: 'low' }, { reasoningEffort: 'medium' }), /runs at medium reasoning, above the low that was asked/)
  const { role: resolved } = resolveAgentDefinition({
    task: { task_id: 't', provider_id: 'openrouter', model_id: 'm1', reasoning_effort: 'low' },
    routes: [{ status: 'ready', provider_id: 'openrouter', model_id: 'm1', name: 'M1', reasoning_levels: ['high'] }],
  })
  assert.equal(resolved.reasoningEffort, 'high')
  assert.equal(resolved.agentDefinition.requestedReasoningEffort, 'low')
})

test('a follow-up keeps its branch, so its own children stay at the branch effort', async () => {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const grandchildren = []
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({
    runSingleAgentFn: async (currentTask, _role, _key, _folder, _legacy, _signal, runtime) => {
      const managed = runtime.managedAgentRuntime
      const owner = runtime.agentCollaborationContext
      if (currentTask.task_id === 'helper_a') {
        const child = await managed.spawnAgent({ owner, task: 'Check one shop.', role: 'scout' })
        await managed.waitAgent({ owner, targetNodeId: child.nodeId })
        const followed = await managed.followupAgent({ owner, targetNodeId: child.nodeId, text: 'Check one more shop.' })
        await managed.waitAgent({ owner, targetNodeId: followed.nodeId })
      } else if (currentTask.instruction === 'Check one more shop.') {
        grandchildren.push(await managed.spawnAgent({ owner, task: 'Open the listing.', role: 'reader', reasoningEffort: 'medium' }))
      }
      return { status: 'completed', output: `${currentTask.task_id} done.`, usage: null, stagedChanges: [] }
    },
  }))
  const runtime = createManagedAgentRuntime({
    db, adapterRegistry: registry,
    resolveChildRoute: ({ reasoningEffort, role: label }) => ({
      role: role(label || 'child', reasoningEffort || 'medium'), apiKey: '', projectFolder: 'C:/workspace/project-01',
    }),
  })
  try {
    await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_p2_01', rootTaskSummary: 'Compare prices.',
      delegationPolicy: resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a', reasoning_effort: 'low', effective_effort: 'low' }],
        requestedStep: 'plus_8', settingStep: 'plus_8' }),
      tasks: [{ task: task('helper_a'), role: role('helper_a', 'low'), apiKey: '', projectFolder: 'C:/workspace/project-01' }],
    })
  } finally {
    await runtime.shutdown()
    db.close()
  }
  assert.equal(grandchildren.length, 1)
  assert.equal(grandchildren[0].status, undefined)
  assert.equal(grandchildren[0].reasoningEffort, 'low')
})

test('the run stores its delegation grant, and a run without one stores an Off grant', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }],
    requestedStep: 'plus_2', settingStep: 'plus_1' })
  const granted = await runTree({ delegationPolicy, spawnsPerHelper: 0 })
  assert.deepEqual(granted.run.delegationPolicy, delegationPolicy)
  assert.equal(granted.run.delegationPolicy.effectiveStep, 'plus_1')
  const none = await runTree({ delegationPolicy: null, spawnsPerHelper: 0 })
  assert.equal(none.run.delegationPolicy.effectiveStep, 'off')
  assert.equal(none.run.delegationPolicy.extraAgentLimit, 0)
  assert.equal(none.run.delegationPolicy.maxSubagentLevels, 0)
})

test('a run refuses a grant whose limits are larger than its step gives', async () => {
  const delegationPolicy = { ...resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }, { task_id: 'helper_b' }],
    requestedStep: 'plus_1', settingStep: 'plus_1' }), extraAgentLimit: 8 }
  await assert.rejects(runTree({ delegationPolicy, spawnsPerHelper: 0 }), /extraAgentLimit does not match/)
})

async function continuedTasks(delegationPolicy) {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const seen = []
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({
    runSingleAgentFn: async (currentTask) => {
      seen.push(currentTask)
      return { status: 'completed', output: `${currentTask.task_id} done.`, usage: null, stagedChanges: [] }
    },
  }))
  const route = { role: role('helper_a', 'medium'), apiKey: '', projectFolder: 'C:/workspace/project-01' }
  let runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
  try {
    const first = await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_a19', rootTaskSummary: 'Compare prices.',
      ...(delegationPolicy ? { delegationPolicy } : {}), tasks: [{ task: task('helper_a'), ...route }],
    })
    const conversationId = `conversation:${first.results[0].node.id}`
    await runtime.continueConversation({ conversationId, text: 'And the delivery times?', ...route })
    await runtime.shutdown()
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    await runtime.continueConversation({ conversationId, text: 'And the return policy?', ...route })
    return seen.slice(1)
  } finally {
    await runtime.shutdown()
    db.close()
  }
}

test('a continued conversation answers in the language its delegation stated, after a reload too', async () => {
  const delegationPolicy = resolveDelegationPolicy({ tasks: [{ task_id: 'helper_a' }], responseLanguage: 'Portuguese (Portugal)' })
  const continued = await continuedTasks(delegationPolicy)
  assert.equal(continued.length, 2)
  assert.deepEqual(continued.map((current) => current.response_language), ['Portuguese (Portugal)', 'Portuguese (Portugal)'])
  const legacy = await continuedTasks(null)
  assert.deepEqual(legacy.map((current) => 'response_language' in current), [false, false])
})

test('the grant keeps the stated language as one bounded line', () => {
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], responseLanguage: '  Portuguese\n (Portugal) ' })
  assert.equal(policy.responseLanguage, 'Portuguese (Portugal)')
  assert.equal(resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], responseLanguage: 'x'.repeat(100) }).responseLanguage.length, 64)
})

test('an orchestration failure after the run exists names that run', async () => {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({
    runSingleAgentFn: async () => ({ status: 'completed', output: 'done', usage: null, stagedChanges: [] }),
  }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
  try {
    const error = await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_r3', rootTaskSummary: 'Compare prices.',
      onTaskSpawned: () => { throw new Error('spawn hook failed') },
      tasks: ['helper_a', 'helper_b'].map((id) => ({ task: task(id), role: role(id, 'medium'), apiKey: '', projectFolder: 'C:/workspace/project-01' })),
    }).catch((caught) => caught)
    assert.equal(error.message, 'spawn hook failed')
    assert.equal(runtime.repository.getRunGraph(error.managedRunId).run.turnId, 'turn_r3')
  } finally {
    await runtime.shutdown()
    db.close()
  }
})

test('a helper cannot message a sibling by its ID, and nothing is stored for it', async () => {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  const outcomes = []
  let runtimeRef = null
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({
    runSingleAgentFn: async (currentTask, _role, _key, _folder, _legacy, _signal, runtime) => {
      if (currentTask.task_id === 'helper_a') {
        const owner = runtime.agentCollaborationContext
        const graph = runtimeRef.repository.getRunGraph(owner.runId)
        const sibling = graph.nodes.find((candidate) => candidate.taskId === 'helper_b')
        const parent = graph.run.rootNodeId
        for (const targetNodeId of [sibling.id, parent]) {
          outcomes.push(await runtime.managedAgentRuntime.sendMessage({ owner, targetNodeId, text: 'Prices found.' })
            .then((sent) => ({ targetNodeId, persisted: sent.persisted }), (error) => ({ targetNodeId, error: error.message })))
        }
      }
      return { status: 'completed', output: `${currentTask.task_id} done.`, usage: null, stagedChanges: [] }
    },
  }))
  runtimeRef = createManagedAgentRuntime({ db, adapterRegistry: registry })
  try {
    const result = await runtimeRef.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_p302', rootTaskSummary: 'Compare prices.',
      tasks: ['helper_b', 'helper_a'].map((id) => ({ task: task(id), role: role(id, 'medium'), apiKey: '', projectFolder: 'C:/workspace/project-01' })),
    })
    assert.match(outcomes[0].error, /is not your parent or one of your own agents, so you cannot message it/)
    assert.equal(outcomes[1].persisted, true)
    const sent = runtimeRef.repository.listEvents(result.runId).filter((event) => event.kind === 'agent_message_sent')
    assert.deepEqual(sent.map((event) => event.payload.peerNodeId), [outcomes[1].targetNodeId])
  } finally {
    await runtimeRef.shutdown()
    db.close()
  }
})

test('a route with no selectable reasoning counts as provider default unless the catalog says it does not reason', () => {
  const resolve = (route) => resolveAgentDefinition({
    task: { task_id: 't', provider_id: 'ollama', model_id: route.model_id, reasoning_effort: 'low' },
    routes: [{ status: 'ready', provider_id: 'ollama', name: route.model_id, reasoning_levels: [], ...route }],
  }).role
  const unknown = resolve({ model_id: 'unknown-reasoning', reasoning_supported: null })
  assert.equal(unknown.reasoningEffort, null)
  assert.equal(unknown.agentDefinition.limitEffort, '')
  assert.throws(() => assertHelperEffortWithinRequest({}, unknown), /runs at its provider default reasoning, above the low that was asked/)
  const plain = resolve({ model_id: 'no-reasoning', reasoning_supported: false })
  assert.equal(plain.agentDefinition.limitEffort, 'none')
  assert.doesNotThrow(() => assertHelperEffortWithinRequest({}, plain))
})

test('a child under a low ceiling is refused on a provider-default route and admitted on a non-reasoning one', () => {
  const delegation = resolveDelegationPolicy({ tasks: [{ task_id: 'a', reasoning_effort: 'low', effective_effort: 'low' }], requestedStep: 'plus_2', settingStep: 'plus_2' })
  const policy = { delegation, effectiveLimits: { maxDepth: 4 } }
  const spawn = () => admitManagedSpawn({ policy, runAuthority: authorityFor(delegation), node: { depth: 1 }, parentRole: { reasoningEffort: 'low' }, parentTask: { task_id: 'a' } })
  const first = spawn()
  assert.equal(first.ceiling, 'low')
  assert.equal(spawnRouteRefusal({ role: { reasoningEffort: null, agentDefinition: { limitEffort: '' } } }, first).reason, 'effort_above_parent')
  assert.equal(spawnRouteRefusal({ role: { reasoningEffort: null } }, spawn()).reason, 'effort_above_parent')
  assert.equal(spawnRouteRefusal({ role: { reasoningEffort: null, agentDefinition: { limitEffort: 'none' } } }, spawn()), null)
})
