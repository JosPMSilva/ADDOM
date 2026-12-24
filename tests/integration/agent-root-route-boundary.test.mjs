import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'
import { createAgentChildRouteResolver } from '../../src/main/moa/agent-child-route-resolver.mjs'

const paid = { provider_id: 'anthropic', model_id: 'claude-fable-5-1', status: 'ready' }
const account = { provider_id: 'openai', model_id: 'gpt-6-luna', auth_method: 'account', status: 'ready' }
const task = { task_id: 'review', agent_instructions: 'Review independently.' }

test('unspecified helpers never silently fall back to another provider or model', () => {
  for (const options of [{}, { currentProviderId: 'openai', currentModel: 'missing' },
    { currentProviderId: 'openai', currentModel: account.model_id, routes: [paid, { ...account, status: 'unavailable' }] }]) {
    const result = resolveAgentDefinition({ task, routes: [paid, account], ...options })
    assert.equal(result.role, null)
    assert.ok(result.error)
  }
  const explicit = resolveAgentDefinition({ task: { ...task, provider_id: paid.provider_id, model_id: paid.model_id }, routes: [paid, account] })
  assert.equal(explicit.role.providerId, 'anthropic')
})

test('nested helpers retain account parent and reject missing or unavailable parent routes', async () => {
  const resolve = createAgentChildRouteResolver({ moaRoles: [], routes: [paid, account], policy: {},
    getApiKey: () => '', agentRuntime: {} })
  assert.equal((await resolve({ parentRole: { providerId: 'openai', model: account.model_id }, task: 'Inspect.' })).role.providerId, 'openai')
  assert.ok((await resolve({ parentRole: { providerId: 'openai', model: 'missing' }, task: 'Inspect.' })).error)
  assert.ok((await resolve({ task: 'Inspect.' })).error)
})

