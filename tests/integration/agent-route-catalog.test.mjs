import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAgentRouteCatalog, resolveAgentCatalogRoute } from '../../src/main/moa/agent-route-catalog.mjs'
import { buildAgentCatalogSnapshot } from '../../src/main/moa/agent-catalog-service.mjs'

const providerManifest = [{ id: 'deepseek', name: 'DeepSeek', models: [{
  id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash', aliases: ['deepseek-v4-flash'], supportsTools: true,
}] }, { id: 'ollama', name: 'Ollama (local)', localAvailable: true, models: [{
  id: 'gemma4:latest', label: 'Gemma 4', contextWindowTokens: 32768, supportsTools: true,
}] }, { id: 'openrouter', name: 'OpenRouter', models: [{
  id: 'custom/reviewer', label: 'custom/reviewer', openrouterLive: { name: 'Custom Reviewer', canonicalSlug: 'custom/reviewer-v1' },
  supportsTools: true, vision: true, contextWindowTokens: 65536, pricing: { inputUsdPer1M: 0.2, outputUsdPer1M: 0.4 },
}] }]
const readiness = role => ({ ready: ['deepseek', 'ollama', 'openrouter'].includes(role.providerId), code: 'missing_api_key', apiKey: 'SECRET_KEY' })

test('catalog includes ready models unused by presets with facts and dynamic provider aliases', () => {
  const routes = buildAgentRouteCatalog({ providerManifest, resolveReadiness: readiness,
    currentProviderId: 'DeepSeek', currentModel: 'DeepSeek V4.1 Flash' })
  const flash = routes.find(route => route.provider_id === 'deepseek' && route.model_id === 'deepseek-flash')
  assert.equal(flash.name, 'DeepSeek V4.1 Flash')
  assert.equal(flash.is_current, true)
  assert.deepEqual(flash.reasoning_levels, ['none', 'low', 'high', 'max'])
  const local = routes.find(route => route.model_id === 'gemma4:latest')
  assert.equal(local.local, true)
  assert.equal(local.cost, 'local')
  assert.equal(local.context, 32768)
  const dynamic = routes.find(route => route.model_id === 'custom/reviewer')
  assert.equal(dynamic.vision, true)
  assert.equal(dynamic.tools, true)
  assert.equal(dynamic.context, 65536)
  assert.equal(dynamic.cost, 'low')
  assert.equal(resolveAgentCatalogRoute(routes, { providerId: 'openROUTER', modelId: 'CUSTOM REVIEWER' }).route, dynamic)
  assert.equal(resolveAgentCatalogRoute(routes, { providerId: 'OpenRouter', modelId: 'custom/reviewer-v1' }).route, dynamic)
  assert.equal(JSON.stringify(routes).includes('SECRET'), false)
})

test('display aliases resolve case-insensitively and unknown or ambiguous routes fail clearly', () => {
  const routes = buildAgentRouteCatalog({ providerManifest, resolveReadiness: readiness })
  assert.equal(resolveAgentCatalogRoute(routes, { model_id: 'DEEPSEEK V4.1 FLASH' }).route.model_id, 'deepseek-flash')
  assert.equal(resolveAgentCatalogRoute(routes, { provider_id: 'DEEPSEEK', model_id: 'deepseek-v4-flash' }).route.model_id, 'deepseek-flash')
  assert.equal(resolveAgentCatalogRoute(routes, { provider_id: 'missing', model_id: 'x' }).reason, 'unknown_route')
  assert.equal(resolveAgentCatalogRoute([{ ...routes[0], name: 'Same' }, { ...routes[1], name: 'Same' }], { modelId: 'same' }).reason, 'ambiguous_route')
})

test('catalog presentation is capped and hides unready routes without capping the internal snapshot', () => {
  const options = { providerManifest, resolveReadiness: readiness, maxRoutes: 2,
    currentProviderId: 'openrouter', currentModel: 'custom/reviewer',
    moaRoles: [{ roleKey: 'reviewer', name: 'Reviewer', providerId: 'deepseek', model: 'deepseek-flash', prompt: 'SECRET PROMPT' }] }
  const snapshot = buildAgentCatalogSnapshot(options)
  assert.equal(snapshot.routes.length, 2)
  assert.equal(snapshot.routes[0].is_current, true)
  assert.ok(snapshot.full_routes.length > 2)
  assert.ok(snapshot.routes.every(route => route.status === 'ready'))
  assert.ok(snapshot.routes_truncated)
  assert.equal(snapshot.omitted_route_count, snapshot.ready_route_count - 2)
  assert.equal(snapshot.roles[0].reasoning_levels.includes('high'), true)
  assert.equal(JSON.stringify(snapshot).includes('full_routes'), false)
  assert.equal(JSON.stringify(snapshot).includes('SECRET'), false)
  assert.ok(buildAgentCatalogSnapshot({ ...options, includeUnavailable: true, maxRoutes: 10000 }).routes.some(route => route.status === 'unavailable'))
})

test('explicit tool rejection and unavailable local servers override credential readiness', () => {
  const routes = buildAgentRouteCatalog({ hiddenProviderIds: [], providerManifest: [{ id: 'ollama', localAvailable: false,
    models: [{ id: 'gemma4:latest', supportsTools: true }] }], resolveReadiness: () => ({ ready: true }),
    getCachedCapabilities: (provider, model) => provider === 'deepseek' && model === 'deepseek-flash' ? { supportsTools: false } : null })
  assert.equal(routes.find(route => route.provider_id === 'ollama').status, 'unavailable')
  assert.equal(routes.find(route => route.provider_id === 'ollama').readiness_reason, 'local_provider_unavailable')
  assert.equal(routes.find(route => route.model_id === 'deepseek-flash').readiness_reason, 'delegated_model_tools_unavailable')
  assert.equal(routes.find(route => route.provider_id === 'perplexity').status, 'unavailable')
})

test('a replacement local discovery does not advertise absent preset models as ready', () => {
  const routes = buildAgentRouteCatalog({ providerManifest, resolveReadiness: readiness,
    moaRoles: [{ providerId: 'ollama', model: 'absent:latest', prompt: 'SECRET' }] })
  const absent = routes.find(route => route.model_id === 'absent:latest')
  assert.equal(absent.status, 'unavailable')
  assert.equal(absent.readiness_reason, 'local_model_unavailable')
})

test('current provider display names and provider aliases do not create phantom routes', () => {
  const routes = buildAgentRouteCatalog({ resolveReadiness: () => ({ ready: true }),
    currentProviderId: 'GOOGLE GEMINI', currentModel: 'Gemini 4 Hydrogen' })
  assert.equal(routes.filter(route => route.is_current).length, 1)
  assert.equal(routes.find(route => route.is_current).provider_id, 'gemini')
  assert.equal(routes.some(route => route.provider_id === 'google gemini'), false)
  const alias = buildAgentRouteCatalog({ resolveReadiness: () => ({ ready: true }),
    currentProviderId: 'XAI', currentModel: 'Grok 4.6' })
  assert.equal(alias.filter(route => route.is_current).length, 1)
  assert.equal(alias.find(route => route.is_current).provider_id, 'grok')
})

test('presets expose the same blocked model facts as their routes', () => {
  const snapshot = buildAgentCatalogSnapshot({ moaRoles: [{ roleKey: 'search', name: 'Search', providerId: 'perplexity', model: 'sonar-pro' }],
    resolveReadiness: () => ({ ready: true }), hiddenProviderIds: [] })
  assert.equal(snapshot.roles[0].status, 'unavailable')
  assert.equal(snapshot.roles[0].readiness_reason, 'delegated_model_tools_unavailable')
  const refused = resolveAgentCatalogRoute(snapshot.full_routes, { providerId: 'Perplexity' })
  assert.equal(refused.reason, 'route_unavailable')
  assert.equal(refused.route.readiness_reason, 'delegated_model_tools_unavailable')
})

test('a saved preset model alias resolves to its registry successor without selecting another family', () => {
  const options = { resolveReadiness: () => ({ ready: true }),
    moaRoles: [{ roleKey: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'claude-sonnet-4-6' }],
    currentProviderId: 'anthropic', currentModel: 'claude-sonnet-4-6' }
  const routes = buildAgentRouteCatalog(options)
  const selection = resolveAgentCatalogRoute(routes, { providerId: 'ANTHROPIC', modelId: 'CLAUDE-SONNET-4-6' })
  assert.equal(selection.reason, '')
  assert.equal(selection.route.model_id, 'claude-sonnet-5-5')
  assert.equal(selection.route.is_current, true)
  assert.equal(routes.some(route => route.model_id === 'claude-sonnet-4-6'), false)
  const preset = buildAgentCatalogSnapshot(options).roles[0]
  assert.equal(preset.model, 'claude-sonnet-4-6')
  assert.equal(preset.status, 'ready')
})

test('an exact model ID outranks another route alias even when the exact route is unavailable', () => {
  const routes = [{ provider_id: 'example', model_id: 'replacement', name: 'Replacement', aliases: ['selected'], status: 'ready' },
    { provider_id: 'example', model_id: 'selected', name: 'Selected', aliases: [], status: 'unavailable', readiness_reason: 'missing_api_key' }]
  const selection = resolveAgentCatalogRoute(routes, { providerId: 'EXAMPLE', modelId: 'SELECTED' })
  assert.equal(selection.route.model_id, 'selected')
  assert.equal(selection.reason, 'route_unavailable')
})

test('a model the provider listing left out (a ChatGPT plan that does not serve it) is not offered as ready', () => {
  const planManifest = [{ id: 'openai', name: 'OpenAI', models: [
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', supportsTools: true, selectable: true },
    { id: 'gpt-5.4', label: 'GPT-5.4', supportsTools: true, selectable: false,
      unavailableReason: 'GPT-5.4 is not available on your ChatGPT plan.' },
  ] }]
  const routes = buildAgentRouteCatalog({ providerManifest: planManifest, resolveReadiness: () => ({ ready: true }) })
  const listed = routes.find(route => route.provider_id === 'openai' && route.model_id === 'gpt-6-luna')
  const unlisted = routes.find(route => route.provider_id === 'openai' && route.model_id === 'gpt-5.4')
  assert.equal(listed.status, 'ready')
  assert.equal(unlisted.status, 'unavailable')
  assert.equal(unlisted.readiness_reason, 'model_not_listed')
  assert.deepEqual(resolveAgentCatalogRoute(routes, { provider_id: 'openai', model_id: 'gpt-5.4' }).reason, 'route_unavailable')
})
