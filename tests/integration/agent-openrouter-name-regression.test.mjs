import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAgentRouteCatalog, resolveAgentCatalogRoute } from '../../src/main/moa/agent-route-catalog.mjs'
import { resolveAgentDefinition } from '../../src/main/moa/agent-definition-resolver.mjs'

const catalog = () => buildAgentRouteCatalog({ resolveReadiness: () => ({ ready: true }) })

test('static OpenRouter names resolve through reviewed equivalents without requiring live discovery', () => {
  const routes = catalog()
  for (const [name, slug] of [['DeepSeek V4.1 Flash', 'deepseek/deepseek-v4.1-flash'],
    ['GPT-6 Luna', 'openai/gpt-6-luna'], ['Claude Haiku 5.5', 'anthropic/claude-haiku-5.5']]) {
    const task = { provider_id: 'OpenRouter', model_id: name }
    const result = resolveAgentDefinition({ task, routes })
    assert.equal(result.error, null, name)
    assert.equal(result.role.model, slug)
    assert.equal(resolveAgentCatalogRoute(routes, task).route.model_id, slug)
    assert.equal(resolveAgentDefinition({ task, routes }).role.model, slug)
    assert.notEqual(resolveAgentDefinition({ task: { model_id: name }, routes }).role.providerId, 'openrouter')
    assert.notEqual(resolveAgentCatalogRoute(routes, { model_id: name }).route.provider_id, 'openrouter')
  }
})

test('OpenRouter friendly names remain available when direct credentials are unavailable', () => {
  const routes = buildAgentRouteCatalog({ resolveReadiness: role => ({ ready: role.providerId === 'openrouter' }) })
  assert.equal(resolveAgentDefinition({ routes, task: { provider_id: 'OpenRouter', model_id: 'DeepSeek V4.1 Flash' } }).role.model,
    'deepseek/deepseek-v4.1-flash')
})

test('unknown explicit routes prioritize alternatives from the requested provider within the existing cap', () => {
  const routes = catalog()
  assert.ok(routes.filter(route => route.status === 'ready' && route.provider_id !== 'openrouter').length > 20)
  const result = resolveAgentDefinition({ routes, task: { provider_id: 'OpenRouter', model_id: 'missing-model' } })
  assert.equal(result.error.code, 'unknown_agent_route')
  assert.ok(result.error.ready_alternatives.length <= 20)
  assert.ok(result.error.ready_alternatives.some(route => route.provider_id === 'openrouter'))
  assert.equal(result.error.ready_alternatives[0].provider_id, 'openrouter')
})

test('reviewed normal-route aliases do not turn free variants into the same model', () => {
  const routes = buildAgentRouteCatalog({ resolveReadiness: () => ({ ready: true }), providerManifest: [{ id: 'openrouter',
    models: [{ id: 'deepseek/deepseek-v4.1-flash:free' }] }] })
  const free = routes.find(route => route.model_id === 'deepseek/deepseek-v4.1-flash:free')
  assert.equal(free.aliases.includes('DeepSeek V4.1 Flash'), false)
  const result = resolveAgentDefinition({ routes, task: { provider_id: 'openrouter', model_id: 'DeepSeek V4.1 Flash' } })
  assert.equal(result.role.model, 'deepseek/deepseek-v4.1-flash')
})
