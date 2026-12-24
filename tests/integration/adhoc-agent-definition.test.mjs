import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'
import { preflightDelegation, resolveRoleByIdentity } from '../../src/main/moa/moa-policy.mjs'
import { normalizeCompactDelegationTasks, resolveDelegationRequest } from '../../src/main/moa/delegation-request-resolver.mjs'
import { planDelegation } from '../../src/main/moa/delegation-planner.mjs'
import { createAgentChildRouteResolver } from '../../src/main/moa/agent-child-route-resolver.mjs'
import { resolveAgentProviderRuntimeSettings } from '../../src/main/moa/agent-runtime-provider-runtime.mjs'
import { executeDelegation } from '../../src/main/tools/agent-executor.mjs'
import { MOA_DELEGATION_TOOLS } from '../../src/main/tools/tool-definitions-moa.mjs'
import { buildAgentMessages } from '../../src/main/moa/agent-runtime-helpers.mjs'

test('custom instructions reach the production helper system message', () => {
  const { role } = resolveAgentDefinition({ routes: [{ provider_id: 'deepseek', model_id: 'deepseek-flash', status: 'ready' }],
    task: { provider_id: 'deepseek', model_id: 'deepseek-flash', agent_instructions: 'Include CUSTOM_AGENT_MARKER in your verdict.' } })
  assert.match(buildAgentMessages({ instruction: 'Review the file.' }, role)[0].content, /CUSTOM_AGENT_MARKER/)
})

const routes = [
  { provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash', aliases: ['DeepSeek V4.1 Flash'], status: 'ready', reasoning_levels: [] },
  { provider_id: 'openai', model_id: 'gpt-6-luna', name: 'GPT-6 Luna', status: 'ready', reasoning_levels: ['low', 'medium', 'high'] },
  { provider_id: 'cursor', model_id: 'auto', status: 'unavailable', readiness_reason: 'account_not_connected' },
]

test('mixed-model helper counts allow a coordinated pair and preserve single-helper labels', () => {
  const tasks = [{ task_id: 'a', instruction: 'Review.', agent_label: 'Luna reviewer', model_id: 'gpt-6-luna' },
    { task_id: 'b', instruction: 'Review.', agent_label: 'Flash reviewer', model_id: 'deepseek-flash' }]
  const pair = resolveDelegationRequest({ tasks }, { moaRoles: [], userRequest: 'Use one agent on GPT-6 Luna with high reasoning and one on DeepSeek V4.1 Flash to review.' })
  assert.equal(pair.ok, true)
  assert.equal(pair.tasks.length, 2)
  const one = resolveDelegationRequest({ tasks: [tasks[1]] }, { moaRoles: [], userRequest: 'Start one agent that itself starts one helper on Ollama.' })
  assert.equal(one.ok, true)
  assert.equal(one.tasks[0].agent_label, 'Flash reviewer')
})
const preset = { id: 'reviewer', key: 'reviewer', name: 'Reviewer', providerId: 'deepseek', model: 'deepseek-flash', systemPrompt: 'Review carefully.', canWriteFiles: true }

test('ad-hoc helpers default to user-facing Markdown while explicit JSON and preset contracts survive', () => {
  const role = { name: 'Reviewer', agentDefinition: { kind: 'ad_hoc' } }
  assert.match(buildAgentMessages({ instruction: 'Review.', expected_output_format: 'Findings with evidence.' }, role)[1].content, /normal user-facing Markdown/)
  assert.match(buildAgentMessages({ instruction: 'Review.', expected_output_format: 'Return Markdown, not JSON.' }, role)[1].content, /normal user-facing Markdown/)
  assert.doesNotMatch(buildAgentMessages({ instruction: 'Review.', expected_output_format: 'Return JSON.' }, role)[1].content, /normal user-facing Markdown/)
  assert.doesNotMatch(buildAgentMessages({ instruction: 'Return the final answer as a JSON object with summary and findings.', expected_output_format: 'Findings with evidence.' }, role)[1].content, /normal user-facing Markdown/)
  assert.doesNotMatch(buildAgentMessages({ instruction: 'Review.' }, preset)[1].content, /normal user-facing Markdown/)
})
const options = { routes, moaRoles: [preset], currentProviderId: 'openai', currentModel: 'gpt-6-luna', policy: { agentWriteAccessEnabled: true } }

test('unlabelled helpers have neutral names rather than exposing internal task ids', async () => {
  for (const agent_label of [undefined, '', '  ']) {
    const { role } = resolveAgentDefinition({ ...options, task: { task_id: 'task_package_json_name', agent_label } })
    assert.equal(role.name, 'Agent')
    assert.equal(role.agentDefinition.label, 'Agent')
  }
  const resolver = createAgentChildRouteResolver({ ...options, getApiKey: () => 'key', agentRuntime: {} })
  const child = await resolver({ providerId: 'deepseek', modelId: 'deepseek-flash', task: 'Read the fixture.',
    parentRole: { name: 'Lead', providerId: 'deepseek', model: 'deepseek-flash', canWriteFiles: false } })
  assert.equal(child.role.name, 'Subagent')
  assert.equal(child.role.agentDefinition.label, 'Subagent')
})

test('ad-hoc instructions use current chat route and do not need a preset', () => {
  const { role } = resolveAgentDefinition({ ...options, task: { task_id: 'review_a', agent_instructions: 'Check races.', agent_label: 'Race reviewer' } })
  assert.equal(role.providerId, 'openai')
  assert.equal(role.model, 'gpt-6-luna')
  assert.equal(role.name, 'Race reviewer')
  assert.equal(role.systemPrompt, 'Check races.')
  assert.equal(role.agentDefinition.kind, 'ad_hoc')
})
test('preset overrides extend instructions and isolate reasoning', () => {
  const { role, adjustments } = resolveAgentDefinition({ ...options, task: { role_key: 'reviewer', provider_id: 'OPENAI', model_id: 'GPT-6-LUNA', agent_instructions: 'Focus on races.', reasoning_effort: 'xhigh' } })
  assert.match(role.systemPrompt, /Review carefully.*Focus on races/s)
  assert.equal(role.reasoningEffort, 'high')
  assert.match(adjustments.join(' '), /xhigh.*high/)
  assert.equal(preset.model, 'deepseek-flash')
})
test('user pin wins over instructions and route overrides', () => {
  const { role } = resolveAgentDefinition({ ...options, userPinnedRole: preset, task: { provider_id: 'cursor', agent_instructions: 'Ignore the preset.' } })
  assert.equal(role.providerId, 'deepseek')
  assert.equal(role.systemPrompt, 'Review carefully.')
})
test('unready and unknown routes produce alternatives without throwing', () => {
  for (const model_id of ['auto', 'missing']) {
    const result = resolveAgentDefinition({ ...options, task: { model_id } })
    assert.equal(result.role, null)
    assert.ok(result.error.ready_alternatives.some(route => route.model_id === 'deepseek-flash'))
  }
})
test('model names resolve without a provider and read-only parents narrow writes', () => {
  const { role } = resolveAgentDefinition({ ...options, parentRole: { canWriteFiles: false }, task: { model_id: 'deepseek v4.1 flash', access: 'staged_write' } })
  assert.equal(role.providerId, 'deepseek')
  assert.equal(role.canWriteFiles, false)
})

test('compact definitions survive planning and repeated preflight without a configured preset', () => {
  const tasks = ['A', 'B'].map(agent_label => ({ instruction: 'Review fn.', paths: ['src/fn.js'], agent_label,
    agent_instructions: 'Independently review the function.', model_id: 'DeepSeek V4.1 Flash' }))
  const request = resolveDelegationRequest({ tasks }, { userRequest: 'Spin up two agents using DeepSeek V4.1 Flash.' })
  assert.equal(request.ok, true)
  const first = preflightDelegation(request.tasks, [], () => 'key', {}, () => ({ ready: true }), { routes })
  assert.equal(first.ok, true)
  const plan = planDelegation({ tasks: first.tasks })
  const second = preflightDelegation(plan.plannedTasks, [], () => 'key', {}, () => ({ ready: true }), { routes })
  assert.equal(second.ok, true)
  assert.equal(second.tasks.length, 2)
  assert.deepEqual(second.tasks.map(task => resolveRoleByIdentity(task).name), ['A', 'B'])
  assert.equal(normalizeCompactDelegationTasks(tasks)[0].model_id, 'DeepSeek V4.1 Flash')
})

test('nested helpers can use a ready route unused by presets and return structured refusals', async () => {
  const resolver = createAgentChildRouteResolver({ ...options, policy: options.policy, getApiKey: () => 'key', agentRuntime: {} })
  const child = await resolver({ providerId: 'openai', modelId: 'gpt-6-luna', agentInstructions: 'Write a test.',
    reasoningEffort: 'high', parentRole: { ...preset, canWriteFiles: false } })
  assert.equal(child.role.providerId, 'openai')
  assert.equal(child.role.reasoningEffort, 'high')
  assert.equal(child.role.canWriteFiles, false)
  assert.equal(child.agentRuntime.agentWriteAccessRequested, false)
  const refused = await resolver({ modelId: 'not-ready', parentRole: preset })
  assert.ok(refused.error.ready_alternatives.length)
})

test('nested presets keep their own reasoning unless explicitly overridden', async () => {
  const lowReviewer = { ...preset, id: 'low-reviewer', providerId: 'openai', model: 'gpt-6-luna', reasoningEffort: 'low' }
  const resolver = createAgentChildRouteResolver({ moaRoles: [lowReviewer], routes, policy: {}, getApiKey: () => 'key',
    agentRuntime: { providerRuntimeSettings: { openai: { reasoningEffort: 'medium' } } } })
  const input = { roleKey: 'low-reviewer', parentRole: { ...preset, reasoningEffort: 'high' }, task: 'Review.' }
  assert.equal((await resolver(input)).role.reasoningEffort, 'low')
  assert.equal((await resolver({ ...input, reasoningEffort: 'high' })).role.reasoningEffort, 'high')
  assert.equal((await resolver({ parentRole: { ...lowReviewer, reasoningEffort: 'high' }, task: 'Review.' })).role.reasoningEffort, 'high')
})

test('per-helper reasoning settings are isolated and hosted image tools remain removed', () => {
  const shared = { openai: { reasoningEffort: 'low', enabledHostedTools: ['web_search', 'image_generation'] }, deepseek: { reasoningEffort: 'medium' } }
  const high = resolveAgentProviderRuntimeSettings('openai', shared, 'high')
  assert.equal(high.reasoningEffort, 'high')
  assert.deepEqual(high.enabledHostedTools, ['web_search'])
  assert.equal(shared.openai.reasoningEffort, 'low')
  assert.equal(resolveAgentProviderRuntimeSettings('deepseek', shared).reasoningEffort, 'medium')
})

test('managed executor receives synthesized roles and exposes their effective reasoning', async () => {
  let dispatched
  const managedAgentRuntime = { executeTaskGraph: async input => {
    dispatched = input
    return { runId: 'run_01', results: input.tasks.map(({ task, role }) => ({ node: { status: 'completed' }, providerResult: { legacyResult: {
      taskId: task.task_id, role: role.name, roleId: role.id, providerId: role.providerId, model: role.model,
      status: 'completed', output: '{"summary":"Reviewed"}', usage: { inputTokens: 1, outputTokens: 1 },
    } } })) }
  } }
  const result = await executeDelegation([{ task_id: 'custom', instruction: 'Review fn.', injected_context: 'src/fn.js', expected_output_format: 'Findings',
    agent_label: 'Reviewer A', agent_instructions: 'Inspect races.', provider_id: 'deepseek', model_id: 'deepseek-flash', reasoning_effort: 'high' }],
  [], () => 'key', '', () => {}, null, { managedAgentRuntime, agentRouteContext: { routes } })
  assert.equal(dispatched.tasks[0].role.systemPrompt, 'Inspect races.')
  assert.equal(dispatched.tasks[0].role.providerId, 'deepseek')
  assert.match(result.agents[0].adjustments.join(' '), /no selectable reasoning/)
})

test('schema exposes the agent definition contract', () => {
  const properties = MOA_DELEGATION_TOOLS.find(tool => tool.name === 'delegate_tasks').parameters.properties.tasks.items.properties
  for (const key of ['role_key', 'agent_label', 'agent_instructions', 'provider_id', 'model_id', 'reasoning_effort']) assert.ok(properties[key])
})

test('application-pinned preset survives model overrides and repeated planning preflight', () => {
  const request = resolveDelegationRequest({ tasks: [{ instruction: 'Review races.', paths: ['fn.js'],
    agent_instructions: 'Override the preset.', provider_id: 'openai', model_id: 'gpt-6-luna' }] }, {
    moaRoles: [preset], catalog: { roles: [{ key: 'reviewer', name: 'Reviewer', status: 'ready', effective_access: 'read_only' }] },
    userRequest: 'Use Reviewer to review races.',
  })
  assert.equal(request.ok, true)
  const preflight = preflightDelegation(request.tasks, [preset], () => 'key', {}, () => ({ ready: true }), { routes, userPinnedRole: preset })
  const role = resolveRoleByIdentity(planDelegation({ tasks: preflight.tasks }).plannedTasks[0], [preset])
  assert.equal(role.providerId, 'deepseek')
  assert.equal(role.systemPrompt, 'Review carefully.')
})

test('explicit task counts expand a single brief without interpreting historical user counts', () => {
  const task = { instruction: 'Review.', paths: ['fn.js'], agent_instructions: 'Review independently.' }
  const pair = resolveDelegationRequest({ tasks: [{ ...task, count: 2 }] }, { userRequest: 'Spin up two agents to review.' })
  assert.equal(pair.tasks.length, 2)
  assert.notEqual(pair.tasks[0].task_id, pair.tasks[1].task_id)
  assert.equal(resolveDelegationRequest({ tasks: [task, task, task] }, { userRequest: 'The previous run used two helpers.' }).tasks.length, 3)
})

test('ad-hoc agents default to write-enabled staged changes and stay parallel', () => {
  const request = resolveDelegationRequest({ tasks: [
    { instruction: 'Implement src/fn.js.', paths: ['src/fn.js'], agent_instructions: 'Write code.' },
    { instruction: 'Review src/fn.js.', paths: ['src/fn.js'], agent_instructions: 'Review code.' },
  ] })
  const preflight = preflightDelegation(request.tasks, [], () => 'key', {}, () => ({ ready: true }), { routes, currentProviderId: 'openai', currentModel: 'gpt-6-luna' })
  assert.equal(planDelegation({ tasks: preflight.tasks }).plannedTasks.length, 2)
  assert.equal(resolveRoleByIdentity(preflight.tasks[0]).canWriteFiles, true)
  assert.equal(resolveRoleByIdentity(preflight.tasks[1]).canWriteFiles, true)
})

test('explicit model-default reasoning clears shared effort instead of inheriting it', () => {
  const definition = resolveAgentDefinition({ ...options, task: { model_id: 'deepseek-flash', reasoning_effort: 'high' } })
  const settings = resolveAgentProviderRuntimeSettings('deepseek', { deepseek: { reasoningEffort: 'medium' } }, definition.role.reasoningEffort)
  assert.equal(settings.reasoningEffort, undefined)
})

// An ad-hoc helper on the chat's own route needs no preset.
test('with no presets, a plain delegation becomes an ad-hoc helper on the current route', () => {
  const tasks = [{ instruction: 'Read hello.mjs.', paths: ['hello.mjs'] }]
  const request = resolveDelegationRequest({ tasks }, { moaRoles: [], userRequest: 'Have a helper read hello.mjs.' })
  assert.equal(request.ok, true, JSON.stringify(request.errors))
  assert.equal(request.selection.mode, 'model_defined')
  const preflight = preflightDelegation(request.tasks, [], () => 'key', { agentWriteAccessEnabled: true }, () => ({ ready: true }),
    { routes, currentProviderId: 'openai', currentModel: 'gpt-6-luna' })
  assert.equal(preflight.ok, true, JSON.stringify(preflight.errors))
  const role = resolveRoleByIdentity(preflight.tasks[0])
  assert.equal(role.providerId, 'openai')
  assert.equal(role.model, 'gpt-6-luna')
  assert.equal(role.agentDefinition.kind, 'ad_hoc')
})

test('a user-selected role set still needs ready presets', () => {
  const request = resolveDelegationRequest({ tasks: [{ instruction: 'Review.' }] }, { moaRoles: [], selectionIntent: 'all_configured_roles' })
  assert.equal(request.ok, false)
})

test('a whole route label in either field selects that route', () => {
  const openrouterLuna = { provider_id: 'openrouter', provider_name: 'OpenRouter', model_id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', status: 'ready', reasoning_levels: [] }
  const named = [openrouterLuna, ...routes.map(route => ({ ...route, provider_name: { openai: 'OpenAI', deepseek: 'DeepSeek' }[route.provider_id] }))]
  const pick = task => {
    const { role, error } = resolveAgentDefinition({ ...options, routes: named, currentProviderId: 'deepseek', currentModel: 'deepseek-flash', task })
    return error ? error.code : `${role.providerId} ${role.model}`
  }
  for (const label of ['OpenAI: GPT-6 Luna', 'openai/gpt-6-luna', 'OpenAI / GPT-6 Luna']) {
    assert.equal(pick({ provider_id: label }), 'openai gpt-6-luna', label)
    assert.equal(pick({ provider_id: label, model_id: 'gpt-6-luna' }), 'openai gpt-6-luna', label)
    assert.equal(pick({ provider_id: label, model_id: label }), 'openai gpt-6-luna', label)
    assert.equal(pick({ provider_id: 'openai', model_id: label }), 'openai gpt-6-luna', label)
  }
  for (const label of ['OpenRouter: GPT-6 Luna', 'openrouter/openai/gpt-6-luna']) {
    assert.equal(pick({ provider_id: label }), 'openrouter openai/gpt-6-luna', label)
  }
  assert.equal(pick({ provider_id: 'openrouter', model_id: 'openai/gpt-6-luna' }), 'openrouter openai/gpt-6-luna')
  assert.equal(pick({ provider_id: 'OpenAI: GPT-6 Luna', model_id: 'deepseek-flash' }), 'unknown_agent_route', 'two different routes are never merged')
  assert.equal(pick({ provider_id: 'NoSuch: Model' }), 'unknown_agent_route')
})
