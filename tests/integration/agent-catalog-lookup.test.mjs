import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAgentCatalogSnapshot } from '../../src/main/moa/agent-catalog-service.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'

const resolveReadiness = role => ({ ready: role.providerId === 'openrouter' })
const lookup = filters => buildAgentCatalogSnapshot({ resolveReadiness, ...filters })
const overflowManifest = [{ id: 'openrouter', models: [
  ...Array.from({ length: 100 }, (_, index) => ({
    id: `a-first/review-${String(index).padStart(3, '0')}`, label: `Review ${index}`, supportsTools: true,
  })),
  { id: '~deepseek/deepseek-v4-flash-latest', label: 'DeepSeek V4 Flash latest', supportsTools: true },
] }]

test('structured lookup finds the requested registry model beyond the default catalog cap', () => {
  const options = { providerManifest: overflowManifest }
  assert.equal(lookup(options).routes.some(route => route.model_id === 'deepseek/deepseek-v4.1-flash'), false)
  const catalog = lookup({ ...options, providerId: ' OpenROUTER ', query: ' DeepSeek V4.1 Flash ' })
  assert.ok(catalog.routes.some(route => route.model_id === 'deepseek/deepseek-v4.1-flash'))
  assert.ok(catalog.routes.every(route => route.provider_id === 'openrouter'
    && [route.model_id, route.name, ...route.aliases].some(value => value.toLowerCase().includes('deepseek v4.1 flash'))))
  assert.equal(catalog.matched_route_count, catalog.routes.length)
  assert.equal(catalog.routes_truncated, false)
  assert.ok(catalog.route_count > catalog.matched_route_count)
  assert.ok(catalog.full_routes.some(route => route.provider_id === 'openai'))
  assert.equal(JSON.stringify(catalog).includes('full_routes'), false)
})

test('concrete model IDs precede latest aliases in a capped provider catalog', () => {
  const options = { providerId: 'openrouter', providerManifest: overflowManifest }
  const catalog = lookup(options)
  assert.equal(catalog.routes.length, 80)
  assert.ok(catalog.routes.every(route => !route.model_id.startsWith('~')))
  assert.ok(catalog.routes_truncated)
  assert.equal(catalog.omitted_route_count, catalog.matched_route_count - 80)
  const all = lookup({ ...options, maxRoutes: 10000 }).routes
  const aliasIndex = all.findIndex(route => route.model_id.startsWith('~'))
  assert.ok(aliasIndex > 0)
  assert.ok(all.slice(aliasIndex).every(route => route.model_id.startsWith('~')))
})

test('lookup accepts provider aliases and searches literal model IDs, names and aliases', () => {
  const options = { resolveReadiness: () => ({ ready: true }), providerManifest: [{
    id: 'example', name: 'Example Provider', aliases: ['ep'], models: [{
      id: 'models/review', label: 'Review Model', aliases: ['revision-one', 'pattern.*'], supportsTools: true,
      openrouterLive: { name: 'Review Model', canonicalSlug: 'review-canonical-v1' },
    }],
  }] }
  for (const query of ['MODELS/REVIEW', 'Review Model', 'revision-one', 'review-canonical-v1', '.*']) {
    const catalog = buildAgentCatalogSnapshot({ ...options, providerId: ' EP ', query })
    assert.deepEqual(catalog.routes.map(route => route.model_id), ['models/review'])
  }
})

test('unmatched filters return an empty result rather than falling back to unrelated routes', () => {
  for (const filters of [{ providerId: 'unknown' }, { query: 'nonexistent-model' }, { query: '^.*$' }]) {
    const catalog = lookup(filters)
    assert.deepEqual(catalog.routes, [])
    assert.deepEqual(catalog.routes_by_provider, [])
    assert.equal(catalog.matched_route_count, 0)
    assert.equal(catalog.omitted_route_count, 0)
    assert.equal(catalog.routes_truncated, false)
  }
})

test('lookup preserves readiness gates and can explicitly inspect unavailable matches', () => {
  const options = { providerId: 'openai', query: 'gpt-6-luna' }
  assert.deepEqual(lookup(options).routes, [])
  const catalog = lookup({ ...options, includeUnavailable: true })
  assert.ok(catalog.routes.length > 0)
  assert.ok(catalog.routes.every(route => route.status === 'unavailable'))
})

test('blank nullable filters leave the complete snapshot and preset facts unchanged', () => {
  const options = { moaRoles: [{ roleKey: 'reviewer', name: 'Reviewer', providerId: 'openai', model: 'gpt-6-luna' }] }
  const catalog = lookup(options)
  assert.deepEqual(lookup({ ...options, providerId: null, query: ' ' }), catalog)
  const filtered = lookup({ ...options, providerId: 'openrouter', query: 'deepseek' })
  assert.equal(filtered.hash, catalog.hash)
  assert.deepEqual(filtered.roles, catalog.roles)
  assert.deepEqual(filtered.full_routes, catalog.full_routes)
})

test('current routes stay visible even when the selected route is a latest alias', () => {
  const currentModel = '~deepseek/deepseek-v4-flash-latest'
  const catalog = lookup({ providerId: 'openrouter', maxRoutes: 2, currentProviderId: 'openrouter', currentModel })
  assert.equal(catalog.routes[0].model_id, currentModel)
  assert.equal(catalog.routes[0].is_current, true)
  assert.equal(catalog.routes[1].model_id.startsWith('~'), false)
})

test('agent_catalog tool forwards structured filters without involving a provider request', async () => {
  const outcome = await executeApprovedToolStep({
    tc: { id: 'catalog_lookup', name: 'agent_catalog' },
    toolInput: { provider_id: 'openrouter', query: 'DeepSeek V4.1 Flash' },
    providerId: 'openai', mode: 'execute',
    loop: { abortController: new AbortController(), agentRouteContext: { resolveReadiness } },
    helpers: { isAbortError: () => false },
  })
  assert.equal(outcome.isError, false)
  const catalog = JSON.parse(outcome.result)
  assert.ok(catalog.routes.some(route => route.model_id === 'deepseek/deepseek-v4.1-flash'))
  assert.ok(catalog.routes.every(route => route.provider_id === 'openrouter'))
  assert.equal(catalog.routes_truncated, false)
})

test('provider-neutral tool schema exposes optional structured string filters', () => {
  const schema = toAISDKTools('ask', true).agent_catalog.inputSchema.jsonSchema
  assert.deepEqual(schema.properties.provider_id.type, ['string', 'null'])
  assert.deepEqual(schema.properties.query.type, ['string', 'null'])
  assert.equal(schema.additionalProperties, false)
})
