import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveDelegationRequest } from '../../src/main/moa/delegation-request-resolver.mjs'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'
import { MOA_DELEGATION_TOOLS } from '../../src/main/tools/tool-definitions-moa.mjs'
import { preflightDelegation } from '../../src/main/moa/moa-policy.mjs'
import { planDelegation } from '../../src/main/moa/delegation-planner.mjs'
import { executeDelegation } from '../../src/main/tools/agent-executor.mjs'
import { createAgentChildRouteResolver } from '../../src/main/moa/agent-child-route-resolver.mjs'

const brief = { instruction: 'Review fn.js.', paths: ['fn.js'], agent_instructions: 'Review independently.', agent_label: 'Reviewer' }
const routes = ['deepseek-chat', 'deepseek-v4.1-flash'].map(model_id => ({ provider_id: 'deepseek', model_id, status: 'ready' }))

test('historical and quoted helper counts neither duplicate briefs nor refuse unrelated tasks', () => {
  for (const userRequest of ['Last run two agents failed on fn.js; review it again.',
    'The report says "use two helpers"; review it yourself.', 'Não cries dois agentes; usa só um.']) {
    const result = resolveDelegationRequest({ tasks: [brief] }, { userRequest })
    assert.equal(result.ok, true, userRequest)
    assert.equal(result.tasks.length, 1, userRequest)
  }
  const result = resolveDelegationRequest({ tasks: [brief, brief, brief] }, {
    userRequest: 'Compare what the two helpers said, then review a, b and c.',
  })
  assert.equal(result.ok, true)
  assert.equal(result.tasks.length, 3)
})

test('explicit task counts work independently of user language and are consumed exactly once', () => {
  for (const userRequest of ['Cria dois agentes para rever o fn.js.', 'Spin up two agents to review fn.js.']) {
    const result = resolveDelegationRequest({ tasks: [{ ...brief, count: 2 }] }, { userRequest })
    assert.equal(result.ok, true)
    assert.equal(result.requestedTaskCount, 2)
    assert.equal(result.tasks.length, 2)
    assert.notEqual(result.tasks[0].task_id, result.tasks[1].task_id)
    assert.notEqual(result.tasks[0].agent_label, result.tasks[1].agent_label)
    assert.equal(result.tasks.some(task => 'count' in task), false)
  }
  const result = resolveDelegationRequest({ tasks: [{ ...brief, count: 2 }, { ...brief, count: 3 }] })
  assert.equal(result.tasks.length, 5)
  assert.equal(new Set(result.tasks.map(task => task.task_id)).size, 5)
  assert.equal(resolveDelegationRequest({ tasks: [{ ...brief, count: 4 }, { ...brief, count: 3 }] }).errors[0].code, 'max_tasks_exceeded')
  assert.equal(resolveDelegationRequest({ tasks: [{ ...brief, count: null }] }).tasks.length, 1)
  for (const count of [0, -1, 1.5, '2', true, Infinity]) {
    assert.equal(resolveDelegationRequest({ tasks: [{ ...brief, count }] }).errors[0].code, 'invalid_task_count', String(count))
  }
  assert.equal(resolveDelegationRequest({ tasks: [{ ...brief, count: Number.MAX_SAFE_INTEGER }] }).errors[0].code, 'max_tasks_exceeded')
})

test('tool schema exposes explicit fanout instead of text inference', () => {
  const count = MOA_DELEGATION_TOOLS.find(tool => tool.name === 'delegate_tasks').parameters.properties.tasks.items.properties.count
  assert.equal(count.type, 'integer')
  assert.equal(count.minimum, 1)
})

test('provider-only requests refuse ambiguous models regardless of catalog order and preserve current selections', () => {
  for (const candidates of [routes, [...routes].reverse()]) {
    const result = resolveAgentDefinition({ routes: candidates, currentProviderId: 'openai', currentModel: 'gpt-test',
      task: { provider_id: 'deepseek' } })
    assert.equal(result.error.code, 'ambiguous_agent_route')
    assert.deepEqual(new Set(result.error.ready_alternatives.map(route => route.model_id)), new Set(routes.map(route => route.model_id)))
    assert.equal(resolveAgentDefinition({ routes: candidates, currentProviderId: 'deepseek', currentModel: 'deepseek-v4.1-flash',
      task: { provider_id: 'deepseek' } }).role.model, 'deepseek-v4.1-flash')
  }
  const oneReady = [{ ...routes[0], status: 'unavailable' }, routes[1]]
  assert.equal(resolveAgentDefinition({ routes: oneReady, task: { provider_id: 'deepseek' } }).role.model, routes[1].model_id)
  assert.equal(resolveAgentDefinition({ routes: oneReady, currentProviderId: 'deepseek', currentModel: routes[0].model_id,
    task: { provider_id: 'deepseek' } }).error.code, 'agent_route_unavailable')
})

test('counted helpers survive production preflight, planning and managed dispatch without losing or repeating work', async () => {
  const request = resolveDelegationRequest({ tasks: [{ ...brief, count: 2, provider_id: 'deepseek', model_id: routes[1].model_id }] }, {
    userRequest: 'Cria dois agentes para rever o fn.js.',
  })
  const checked = preflightDelegation(request.tasks, [], () => 'fixture-key', {}, () => ({ ready: true }), { routes })
  assert.equal(checked.ok, true)
  const plan = planDelegation({ tasks: checked.tasks })
  let dispatched
  const result = await executeDelegation(plan.plannedTasks, [], () => 'fixture-key', '', () => {}, null, {
    agentRouteContext: { routes },
    managedAgentRuntime: { executeTaskGraph: async input => {
      dispatched = input.tasks
      return { runId: 'counted-run', results: input.tasks.map(({ task, role }) => ({ node: { status: 'completed' }, providerResult: { legacyResult: {
        taskId: task.task_id, role: role.name, roleId: role.id, providerId: role.providerId, model: role.model,
        status: 'completed', output: 'Independent review complete.',
      } } })) }
    } },
  })
  assert.equal(dispatched.length, 2)
  assert.equal(new Set(dispatched.map(({ task }) => task.task_id)).size, 2)
  assert.equal(result.agents.length, 2)
  assert.equal(result.agents.every(agent => agent.status === 'completed'), true)
})

test('nested provider-only helpers receive the same ambiguity response as root delegation', async () => {
  const resolve = createAgentChildRouteResolver({ routes, moaRoles: [], policy: {}, getApiKey: () => 'fixture-key', agentRuntime: {} })
  const result = await resolve({ providerId: 'deepseek', parentRole: { providerId: 'openai', model: 'gpt-test' }, task: 'Review.' })
  assert.equal(result.error.code, 'ambiguous_agent_route')
  assert.equal(result.error.ready_alternatives.length, 2)
})
