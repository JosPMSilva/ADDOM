import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { buildOpenAICompatibleModel } from '../../src/main/api-clients/ai-provider-openai-compatible-core.mjs'
import { probeOllamaModelCapabilities } from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import { normalizeCapabilities } from '../../src/main/api-clients/ai-provider-capability-probes-support.mjs'
import { createAgentChildRouteResolver } from '../../src/main/moa/agent-child-route-resolver.mjs'
import { __resetDynamicModelCache } from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import { executeDelegation } from '../../src/main/tools/agent-executor.mjs'

const module = await import('../../src/main/moa/agent-route-reasoning.mjs').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') return {}
  throw error
})
const route = (overrides = {}) => ({ provider_id: 'ollama', model_id: 'custom:latest', status: 'ready',
  reasoning_supported: null, reasoning_levels: [], ...overrides })
const role = { providerId: 'ollama', model: 'custom:latest', reasoningEffort: null,
  agentDefinition: { requestedReasoningEffort: 'low', limitEffort: '' } }

test('unknown local reasoning is probed before admission and an advertised off control is enforced', async () => {
  assert.equal(typeof module.prepareAgentRoleReasoning, 'function')
  let probes = 0
  const resolved = await module.prepareAgentRoleReasoning({ role, ceiling: 'low', routes: [route()], getCachedCapabilities: () => null,
    resolveCapabilities: async () => { probes++; return { source: 'provider_probe', supportsReasoning: true,
      reasoningEvidence: 'provider_thinking_values', reasoningEffortLevels: ['none'], reasoningProbeAttempted: true } } })
  assert.equal(probes, 1)
  assert.equal(resolved.role.reasoningEffort, 'none')
  assert.equal(resolved.role.agentDefinition.limitEffort, 'none')
  assert.equal(resolved.role.agentDefinition.requestedReasoningEffort, 'low')
  assert.deepEqual(resolved.routes[0].reasoning_levels, ['none'])
})

test('cached structured non-reasoning evidence avoids a probe; missing evidence cannot masquerade as none', async () => {
  assert.equal(typeof module.prepareAgentRoleReasoning, 'function')
  const resolveCapabilities = async () => { throw new Error('must use cached evidence') }
  const resolved = await module.prepareAgentRoleReasoning({ role, ceiling: 'low', routes: [route()], resolveCapabilities,
    getCachedCapabilities: () => ({ source: 'provider_probe', supportsReasoning: false, reasoningEvidence: 'provider_capabilities' }) })
  assert.equal(resolved.role.agentDefinition.limitEffort, 'none')
  const unknown = await module.prepareAgentRoleReasoning({ role, ceiling: 'low', routes: [route()],
    getCachedCapabilities: () => null, resolveCapabilities: async () => ({ source: 'unknown', supportsReasoning: false }) })
  assert.equal(unknown.role.agentDefinition.limitEffort, '')
  const unsupportedPin = await module.prepareAgentRoleReasoning({ role: { ...role, reasoningEffort: 'low', agentDefinition: undefined },
    ceiling: 'low', routes: [route()], getCachedCapabilities: () => null,
    resolveCapabilities: async () => ({ source: 'unknown', supportsReasoning: false }) })
  assert.equal(unsupportedPin.role.agentDefinition.limitEffort, '')
  assert.equal(unsupportedPin.role.agentDefinition.requestedReasoningEffort, 'low')
})

test('listed levels are lowered within a ceiling, and a high-only route remains refused by the grant', async () => {
  assert.equal(typeof module.prepareAgentRoleReasoning, 'function')
  const selected = { ...role, providerId: 'deepseek', model: 'model', reasoningEffort: 'high',
    agentDefinition: { requestedReasoningEffort: 'low', limitEffort: 'high' } }
  const resolved = await module.prepareAgentRoleReasoning({ role: selected, ceiling: 'low',
    routes: [route({ provider_id: 'deepseek', model_id: 'model', reasoning_levels: ['low', 'high'] })] })
  assert.equal(resolved.role.reasoningEffort, 'low')
  assert.equal(resolved.role.agentDefinition.limitEffort, 'low')
  const highOnly = await module.prepareAgentRoleReasoning({ role: selected, ceiling: 'low',
    routes: [route({ provider_id: 'deepseek', model_id: 'model', reasoning_levels: ['high'] })] })
  assert.equal(highOnly.role.agentDefinition.limitEffort, 'high')
})

test('Ollama show thinking values survive normalization without inventing controls for old or unknown responses', async () => {
  const previousFetch = globalThis.fetch
  try {
    let show = { capabilities: ['tools', 'thinking'], thinking: { values: [true, false], default: true } }
    globalThis.fetch = async url => Response.json(String(url).endsWith('/api/show') ? show : { models: [] })
    const probed = await probeOllamaModelCapabilities('custom:latest')
    assert.deepEqual(probed.reasoningEffortLevels, ['on', 'none'])
    assert.equal(normalizeCapabilities(probed).reasoningEvidence, 'provider_thinking_values')
    assert.deepEqual(normalizeCapabilities(probed).reasoningEffortLevels, ['on', 'none'])
    show = { capabilities: ['tools', 'thinking'], thinking: { values: ['low', 'medium', 'high'], default: 'medium' } }
    assert.deepEqual((await probeOllamaModelCapabilities('levels:latest')).reasoningEffortLevels, ['low', 'medium', 'high'])
    show = { parameters: { num_ctx: 4096 } }
    const old = await probeOllamaModelCapabilities('old:latest')
    assert.equal(old.reasoningEvidence, 'unknown')
    assert.deepEqual(old.reasoningEffortLevels, [])
  } finally { globalThis.fetch = previousFetch }
})

test('the actual child resolver probes before returning a held effort and ceiling-aware alternatives', async () => {
  const previousFetch = globalThis.fetch
  __resetDynamicModelCache()
  try {
    globalThis.fetch = async url => Response.json(String(url).endsWith('/api/show')
      ? { capabilities: ['tools', 'thinking'], thinking: { values: [true, false], default: true } } : { models: [] })
    const resolve = createAgentChildRouteResolver({ moaRoles: [], routes: [route()], policy: {}, projectFolder: 'project',
      getApiKey: () => '', agentRuntime: {} })
    const result = await resolve({ providerId: 'ollama', modelId: 'custom:latest', reasoningEffort: 'low', ceiling: 'low',
      parentRole: { providerId: 'ollama', model: 'custom:latest', reasoningEffort: 'low' }, task: 'Inspect the files.' })
    assert.equal(result.role.reasoningEffort, 'none')
    assert.equal(result.role.agentDefinition.limitEffort, 'none')
    assert.deepEqual(result.routesWithinCeiling, [{ provider_id: 'ollama', model_id: 'custom:latest', reasoning_effort: 'none' }])
  } finally { globalThis.fetch = previousFetch; __resetDynamicModelCache() }
})

test('initial helper dispatch keeps the original request while recording the enforced route effort', async () => {
  const previousFetch = globalThis.fetch
  __resetDynamicModelCache()
  try {
    globalThis.fetch = async url => Response.json(String(url).endsWith('/api/show')
      ? { capabilities: ['tools', 'thinking'], thinking: { values: [true, false], default: true } } : { models: [] })
    let dispatched
    const result = await executeDelegation([{ task_id: 'inspect', agent_role_id: 'reviewer', instruction: 'Inspect.',
      injected_context: 'src/main', expected_output_format: 'Report.' }], [{ id: 'reviewer', name: 'Reviewer',
      providerId: 'ollama', model: 'custom:latest', reasoningEffort: 'low', systemPrompt: 'Inspect the code.' }],
    () => '', process.cwd(), () => {}, null, { projectId: 'project_01', threadId: 'thread_01', policy: { requireConfiguredApiKey: false },
      managedAgentRuntime: { async executeTaskGraph(input) { dispatched = input; return { runId: 'fixture-run', results: [{
        node: { status: 'completed' }, providerResult: { legacyResult: { taskId: 'inspect', status: 'completed', output: 'Done.' } },
      }] } } } })
    assert.ok(dispatched)
    assert.equal(dispatched.tasks[0].role.reasoningEffort, 'none')
    assert.equal(dispatched.tasks[0].role.agentDefinition.requestedReasoningEffort, 'low')
    assert.equal(dispatched.delegationPolicy.branches[0].requestedEffort, 'low')
    assert.equal(dispatched.delegationPolicy.branches[0].effectiveEffort, 'none')
    assert.equal(result.agents[0].reasoningEffort, 'none')
  } finally { globalThis.fetch = previousFetch; __resetDynamicModelCache() }
})

test('the installed SDK sends an enforced Ollama none control in the actual chat request', async () => {
  const previousFetch = globalThis.fetch
  try {
    let body
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), 'http://localhost:11434/v1/chat/completions')
      body = JSON.parse(init.body)
      return Response.json({ id: 'test', created: 1, model: 'custom:latest', choices: [{ index: 0, finish_reason: 'stop',
        message: { role: 'assistant', content: 'Done' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } })
    }
    const providerOptions = resolveProviderModelTransform({ providerId: 'ollama', modelId: 'custom:latest',
      registryModelOverride: { reasoningEvidence: 'provider_thinking_values', reasoningEffortLevels: ['none'] } })
      .buildProviderOptions({ runtimeSettings: { reasoningEffort: 'none' } })
    const model = buildOpenAICompatibleModel({ providerName: 'ollama', modelId: 'custom:latest', apiKey: 'ollama', baseURL: 'http://localhost:11434/v1' })
    await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }], providerOptions })
    assert.equal(body.reasoning_effort, 'none')
    assert.equal(body.think, undefined)
  } finally { globalThis.fetch = previousFetch }
})
