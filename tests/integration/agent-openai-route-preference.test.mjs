import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'
import { createAgentChildRouteResolver } from '../../src/main/moa/agent-child-route-resolver.mjs'
import { buildAgentRouteCatalog } from '../../src/main/moa/agent-route-catalog.mjs'


const direct = { provider_id: 'openai', model_id: 'gpt-6-luna', status: 'ready', auth_method: 'account' }
const routed = { provider_id: 'openrouter', model_id: 'openai/gpt-6-luna', status: 'ready' }
const task = { task_id: 'review', provider_id: 'openrouter', model_id: routed.model_id, agent_instructions: 'Inspect evidence.' }

test('explicit OpenRouter tool choices are honored alongside account or API alternatives', () => {
  for (const auth_method of ['account', 'api_key']) {
    const result = resolveAgentDefinition({ task, routes: [routed, { ...direct, auth_method }] })
    assert.equal(result.error, null)
    assert.equal(result.role.providerId, 'openrouter')
  }
})

test('OpenRouter remains valid when no direct equivalent is ready, explicitly requested by the user, or pinned in a preset', () => {
  for (const options of [{ routes: [routed, { ...direct, status: 'unavailable' }] },
    { routes: [routed, direct] },
    { routes: [routed, direct], userPinnedRole: { id: 'preset', name: 'Pinned', providerId: 'openrouter', model: routed.model_id } }]) {
    assert.equal(resolveAgentDefinition({ task, ...options }).role.providerId, 'openrouter')
  }
})

test('catalog reports the preferred equivalent and selected authentication without credentials', () => {
  const routes = buildAgentRouteCatalog({ providerManifest: [{ id: 'openrouter', models: [{ id: routed.model_id }] }],
    resolveReadiness: role => ({ ready: ['openai', 'openrouter'].includes(role.providerId),
      authMethod: role.providerId === 'openai' ? 'account' : 'api_key', apiKey: 'SECRET' }) })
  const match = routes.find(row => row.model_id === routed.model_id)
  assert.deepEqual(match.preferred_route, { provider_id: 'openai', model_id: direct.model_id, auth_method: 'account' })
  assert.equal(JSON.stringify(routes).includes('SECRET'), false)
})

test('the direct-provider guard also resolves exact equivalents for DeepSeek, Anthropic and provider aliases', () => {
  for (const [provider, model, name, openrouter] of [
    ['deepseek', 'deepseek-flash', 'DeepSeek V4.1 Flash', 'deepseek/deepseek-v4.1-flash'],
    ['anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 'anthropic/claude-sonnet-5.5'],
    ['gemini', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', 'google/gemini-4-hydrogen'],
    ['grok', 'grok-4.6', 'Grok 4.6', 'x-ai/grok-4.6'],
  ]) {
    const direct = { provider_id: provider, model_id: model, name, status: 'ready' }
    const routed = { provider_id: 'openrouter', model_id: openrouter, status: 'ready' }
    const task = { provider_id: 'openrouter', model_id: openrouter, agent_instructions: 'Inspect.' }
    assert.equal(resolveAgentDefinition({ task, routes: [direct, routed] }).role.providerId, 'openrouter')
    assert.equal(resolveAgentDefinition({ task, routes: [{ ...direct, status: 'unavailable' }, routed] }).role.providerId, 'openrouter')
    assert.equal(resolveAgentDefinition({ task, routes: [direct, routed] }).role.providerId, 'openrouter')
  }
})

test('a different version or free variant is not mistaken for the direct model', () => {
  for (const model of ['deepseek/deepseek-v4-pro', 'openai/gpt-6-luna:free']) {
    const routed = { provider_id: 'openrouter', model_id: model, status: 'ready' }
    const result = resolveAgentDefinition({ task: { ...task, model_id: model }, routes: [direct,
      { provider_id: 'deepseek', model_id: 'deepseek-flash', name: 'DeepSeek V4.1 Flash', status: 'ready' }, routed] })
    assert.equal(result.role.providerId, 'openrouter')
  }
})

test('nested agents retain the parent route and accept an explicit different ready route', async () => {
  const parentRole = resolveAgentDefinition({ task, routes: [direct, routed] }).role
  const resolver = createAgentChildRouteResolver({ moaRoles: [], routes: [direct, routed,
    { ...direct, model_id: 'gpt-6-sol' }, { ...routed, model_id: 'openai/gpt-6-sol' }],
    policy: {}, projectFolder: '/workspace/project', getApiKey: () => 'fixture-key', agentRuntime: {} })
  assert.equal((await resolver({ parentRole, task: 'Continue on the same route.' })).role.providerId, 'openrouter')
  assert.equal((await resolver({ parentRole, providerId: 'openrouter', modelId: 'openai/gpt-6-sol', task: 'Review.' })).role.model, 'openai/gpt-6-sol')
})

test('known provider-and-model display names in the execution brief resolve without guessing other models', () => {
  const route = { provider_id: 'ollama', provider_name: 'Ollama (local)', model_id: 'gemma4:26b', name: 'gemma4:26b', status: 'ready' }
  assert.equal(resolveAgentDefinition({ task: { model_id: 'Ollama (local): gemma4:26b' }, routes: [route] }).role.model, 'gemma4:26b')
  assert.equal(resolveAgentDefinition({ task: { model_id: 'Ollama (local): gemma4:4b' }, routes: [route] }).error.code, 'unknown_agent_route')
})
