import test from 'node:test'
import assert from 'node:assert/strict'
import { preflightDelegation, resolveRoleByIdentity } from '../../src/main/moa/moa-policy.mjs'
import { executeDelegation } from '../../src/main/tools/agent-executor.mjs'

const reviewer = { id: 'reviewer', name: 'Code Reviewer', providerId: 'anthropic', model: 'claude-fable-5-1',
  specialty: 'code review', systemPrompt: 'Review code and report concrete findings.', canWriteFiles: true }
const paid = { provider_id: reviewer.providerId, model_id: reviewer.model, status: 'ready' }
const root = { provider_id: 'openai', model_id: 'gpt-6-luna', status: 'ready' }
const task = { task_id: 'review', specialty: 'code review', instruction: 'Review code.',
  injected_context: 'Fixture source.', expected_output_format: 'Markdown' }
const readiness = () => ({ ready: true, authMethod: 'fixture' })
const policy = { requireConfiguredApiKey: false }
const preflight = (input, context, overrides = {}) => preflightDelegation([input], [reviewer], () => '',
  { ...policy, ...overrides }, readiness, context)

test('semantic role hints cannot substitute a paid route for a missing root route', () => {
  for (const context of [{ routes: [paid, root] },
    { routes: [paid, root], currentProviderId: 'openai', currentModel: 'missing' },
    { routes: [paid, { ...root, status: 'unavailable' }], currentProviderId: root.provider_id, currentModel: root.model_id },
  ]) {
    const result = preflight(task, context)
    assert.equal(result.ok, false)
    assert.ok(result.errors.some(error => /agent_route/.test(error.code)))
    assert.equal(resolveRoleByIdentity(result.tasks[0], []), null, 'failed preflight must not bind a dispatch role')
  }
})

test('semantic helpers inherit root routing while retaining role instructions and policy-limited access', () => {
  const context = { routes: [paid, root], currentProviderId: root.provider_id, currentModel: root.model_id }
  for (const agentWriteAccessEnabled of [true, false]) {
    const result = preflight(task, context, { agentWriteAccessEnabled })
    assert.equal(result.ok, true)
    const selected = resolveRoleByIdentity(result.tasks[0], [])
    assert.equal(selected.providerId, root.provider_id)
    assert.equal(selected.model, root.model_id)
    assert.equal(selected.name, reviewer.name)
    assert.equal(selected.systemPrompt, reviewer.systemPrompt)
    assert.equal(selected.canWriteFiles, agentWriteAccessEnabled)
    assert.equal(result.tasks[0].role_resolution_strategy, 'semantic')
    const repeated = preflight(JSON.parse(JSON.stringify(result.tasks[0])), context, { agentWriteAccessEnabled })
    assert.equal(repeated.ok, true)
    const restored = resolveRoleByIdentity(repeated.tasks[0], [])
    assert.equal(restored.providerId, root.provider_id)
    assert.equal(restored.model, root.model_id)
    assert.equal(restored.systemPrompt, reviewer.systemPrompt)
    assert.equal(restored.canWriteFiles, agentWriteAccessEnabled)
  }
})

test('explicit legacy role pins and explicit provider routes remain honored without root context', () => {
  for (const input of [{ ...task, agent_role_id: reviewer.id },
    { ...task, provider_id: paid.provider_id, model_id: paid.model_id }]) {
    const result = preflight(input, { routes: [paid, root] })
    assert.equal(result.ok, true)
    assert.equal(resolveRoleByIdentity(result.tasks[0], []).providerId, paid.provider_id)
  }
})

test('missing root routing stops semantic helpers before executor dispatch', async () => {
  let dispatches = 0
  const result = await executeDelegation([task], [reviewer], () => '', process.cwd(), () => {}, null,
    { policy, agentRouteContext: { routes: [paid, root] },
      managedAgentRuntime: { async executeTaskGraph() { dispatches += 1; throw new Error('must not dispatch') } } })
  assert.equal(result.status, 'preflight_failed')
  assert.equal(dispatches, 0)
  assert.ok(result.errors.some(error => error.code === 'missing_agent_route'))
})
