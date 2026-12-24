import test from 'node:test'
import assert from 'node:assert/strict'

const { applyOpenAIPlanRequestRules, createOpenAIPlanFetch } = await import('../../src/main/openai-plan/openai-plan-fetch.mjs')
const { resolveOpenAIExecutionAuth, resolvePreferredOpenAIAgentAuth } = await import('../../src/main/api-clients/openai-execution-auth.mjs')
const { resolveOpenAIModelRuntimeSupport } = await import('../../src/common/api-clients/openai-model-runtime-support.mjs')
const { resolveModelContextLimit } = await import('../../src/common/api-clients/model-context-limits.mjs')
const { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget } = await import('../../src/common/chat/provider-truncation-budget-policy.mjs')
const { resolveOpenAIBackgroundModeEligibility } = await import('../../src/main/api-clients/openai-background-runtime.mjs')

const planSettings = () => ({ providerAuthSettings: { openai: { authMethod: 'chatgpt_plan' } } })

test('the plan request keeps only what the plan route accepts', () => {
  const body = applyOpenAIPlanRequestRules({
    model: 'gpt-6-luna', input: [{ role: 'user', content: 'hi' }], stream: true, store: true,
    temperature: 0.2, top_p: 1, metadata: { a: 1 }, truncation: 'auto', user: 'u', safety_identifier: 's',
    previous_response_id: 'resp_1', conversation: 'conv_1', background: true, prompt_cache_options: {},
    prompt_cache_retention: '24h', context_management: [{ type: 'compaction' }], service_tier: 'flex',
    include: ['web_search_call.action.sources'], reasoning: { effort: 'low', mode: 'pro' }, prompt_cache_key: 'k',
  })
  assert.deepEqual(body, {
    model: 'gpt-6-luna', input: [{ role: 'user', content: 'hi' }], stream: true, store: false,
    include: ['web_search_call.action.sources', 'reasoning.encrypted_content'], reasoning: { effort: 'low' }, prompt_cache_key: 'k',
  })
  assert.equal(applyOpenAIPlanRequestRules({ model: 'm', input: [], service_tier: 'default' }).service_tier, 'default')
  assert.equal(applyOpenAIPlanRequestRules({ model: 'm', input: [], service_tier: 'priority' }).service_tier, 'priority')
  const marked = applyOpenAIPlanRequestRules({ model: 'm', input: [{ role: 'user', content: [
    { type: 'input_text', text: 'a', prompt_cache_breakpoint: { mode: 'explicit' } }, { type: 'input_text', text: 'b' }] }] })
  assert.deepEqual(marked.input[0].content, [{ type: 'input_text', text: 'a' }, { type: 'input_text', text: 'b' }])
})

test('the plan fetch renews the bearer, sets session-id and rewrites the body', async () => {
  const sent = []
  const fetchImpl = createOpenAIPlanFetch(async (url, init) => { sent.push({ url, init }); return new Response('{}') }, {
    getAccessToken: async () => ({ accountId: 'a', accessToken: 'fresh-token' }),
  })
  await fetchImpl('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer stale-token', 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-6-luna', input: [], temperature: 1, prompt_cache_key: 'thread-key' }),
  })
  const { init } = sent[0]
  assert.equal(init.headers.Authorization, 'Bearer fresh-token')
  assert.equal(Object.keys(init.headers).filter((name) => name.toLowerCase() === 'authorization').length, 1)
  assert.equal(init.headers['session-id'], 'thread-key')
  const body = JSON.parse(init.body)
  assert.equal(body.temperature, undefined)
  assert.equal(body.store, false)
})

test('chatgpt_plan resolves to the plan token, and never to a stored API key', () => {
  const ready = resolveOpenAIExecutionAuth({ getSettingsFn: planSettings, getKey: () => 'sk-stored',
    peekOpenAIPlanToken: () => 'plan-token', isOpenAIPlanToken: () => false })
  assert.equal(ready.ok, true)
  assert.equal(ready.authMethod, 'chatgpt_plan')
  assert.equal(ready.apiKey, 'plan-token')

  const signedOut = resolveOpenAIExecutionAuth({ getSettingsFn: planSettings, getKey: () => 'sk-stored',
    peekOpenAIPlanToken: () => '', isOpenAIPlanToken: () => false })
  assert.equal(signedOut.ok, false)
  assert.equal(signedOut.apiKey, '')
  assert.equal(signedOut.blockedReason, 'chatgpt_plan_sign_in_required')
  assert.match(signedOut.userFacingBlockedMessage, /Sign in with ChatGPT/)

  const passedToken = resolveOpenAIExecutionAuth({ apiKey: 'plan-token', isOpenAIPlanToken: (token) => token === 'plan-token' })
  assert.equal(passedToken.authMethod, 'chatgpt_plan')
})

test('the plan route runs without stored-response features', () => {
  const support = resolveOpenAIModelRuntimeSupport('gpt-6-luna', { authMethod: 'chatgpt_plan' })
  assert.equal(support.authMethod, 'chatgpt_plan')
  assert.equal(support.supportsBackgroundMode, false)
  assert.equal(support.preferredTransportMode, 'responses_stream')
  assert.equal(resolveOpenAIBackgroundModeEligibility({ modelId: 'gpt-6-luna', authMethod: 'chatgpt_plan',
    runtimeSettings: { enableBackgroundMode: true } }).eligible, false)
})

test('the plan route offers low to max, and Fast sends the priority tier', async () => {
  const { resolveProviderModelAdapter } = await import('../../src/common/api-clients/provider-model-adapters.mjs')
  const { buildOpenAIProviderOptions } = await import('../../src/main/api-clients/ai-provider-openai-runtime.mjs')
  const efforts = (modelId) => resolveOpenAIModelRuntimeSupport(modelId, { authMethod: 'chatgpt_plan' }).reasoningEffortOptions
  assert.deepEqual(efforts('gpt-6-luna'), ['low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(efforts('gpt-6.1-sol'), ['low', 'medium', 'high', 'xhigh', 'max'])
  // GPT-6.2 rejects effort none on both routes.
  for (const modelId of ['gpt-6.2-sol', 'gpt-6.2-astra']) {
    assert.deepEqual(resolveOpenAIModelRuntimeSupport(modelId).reasoningEffortOptions, ['low', 'medium', 'high', 'xhigh', 'max'], modelId)
  }
  const options = (authMethod, processingMode) => buildOpenAIProviderOptions({
    modelId: 'gpt-6-sol',
    runtimeSettings: { reasoningEffort: 'high', textVerbosity: 'low', reasoningSummary: 'auto' },
    requestContext: { processingMode },
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-6-sol', { authMethod }),
  }).openai
  const plan = options('chatgpt_plan', 'fast')
  assert.equal(plan.serviceTier, 'priority')
  assert.equal(plan.reasoningEffort, 'high')
  assert.equal(plan.textVerbosity, 'low')
  assert.equal(plan.reasoningSummary, 'auto')
  assert.equal(options('chatgpt_plan', 'standard').serviceTier, 'default')
  assert.equal(options('api_key', 'fast').serviceTier, 'priority')
  assert.equal(options('api_key', 'fast').reasoningEffort, 'high')
})

test('requests are prepared with the profile of the route their credential belongs to', async () => {
  const { resolveDispatchRoute } = await import('../../src/main/api-clients/provider-dispatch-preparation.mjs')
  const { default: openaiAdapter } = await import('../../src/main/api-clients/ai-provider-openai.mjs')
  assert.equal(openaiAdapter.resolveAuthMethod('sk-test'), 'api_key')
  const plan = resolveDispatchRoute('openai', 'gpt-6-sol', null, { authMethod: 'chatgpt_plan' }).adapterProfile.openaiRuntimeSupport
  const key = resolveDispatchRoute('openai', 'gpt-6-sol').adapterProfile.openaiRuntimeSupport
  assert.equal(plan.authMethod, 'chatgpt_plan')
  assert.ok(!plan.reasoningEffortOptions.includes('none'))
  assert.ok(key.reasoningEffortOptions.includes('none'))
})

test('the picker shows the capped window on both routes, and no per-token rates on the plan route', async () => {
  const { modelSelectorDetails } = await import('../../src/renderer/components/chat/model-selector-details.mjs')
  const t = (key, values = {}) => `${key} ${JSON.stringify(values)}`
  const option = { id: 'gpt-6-luna', contextWindowTokens: 1_050_000, pricing: { inputUsdPer1M: 0.1, outputUsdPer1M: 0.5 } }
  const plan = modelSelectorDetails(option, { id: 'openai', authMethod: 'chatgpt_plan' }, t)
  assert.match(plan, /"count":400000/)
  assert.match(plan, /planIncluded/)
  assert.doesNotMatch(plan, /catalogRates/)
  assert.match(modelSelectorDetails(option, { id: 'openai', authMethod: 'api_key' }, t), /"count":400000.*catalogRates/)
  const sol = { id: 'gpt-6.2-sol', contextWindowTokens: 1_050_000 }
  assert.match(modelSelectorDetails(sol, { id: 'openai', authMethod: 'chatgpt_plan' }, t), /"count":628000/)
  assert.match(modelSelectorDetails(sol, { id: 'openai', authMethod: 'api_key' }, t), /"count":400000/)
})

test('Fast is offered on the plan route, and plan usage is never priced in dollars', async () => {
  const { resolveProviderProcessingMode } = await import('../../src/common/api-clients/provider-processing-mode.mjs')
  const { priceReportedTokenUsage } = await import('../../src/main/chat/chat-cost-estimator.mjs')
  for (const modelId of ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-5.6-sol']) {
    const fast = resolveProviderProcessingMode({ providerId: 'openai', modelId, authMethod: 'chatgpt_plan', providerConfigured: true, requestedMode: 'fast' })
    assert.deepEqual(fast.availableModes, ['standard', 'fast'], modelId)
    assert.deepEqual(fast.request, { serviceTier: 'priority' }, modelId)
  }
  const priced = priceReportedTokenUsage({ providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan', serviceTier: 'priority',
    usage: { inputTokens: 1000, outputTokens: 100 } })
  assert.equal(priced.costBasis, 'included_in_plan')
  assert.equal(priced.costUsd, null)
})

// The API-key route caps every model at 272k of input; the plan route takes each model's listed
// context_window (500k for 6.1 Sol and Terra and 6.2 Sol, 272k for the rest).
test('an OpenAI window is the route input cap for the model plus its output', async () => {
  const { resolveRouteCompactionPoint } = await import('../../src/common/chat/compaction-thresholds.mjs')
  const cases = [
    ['gpt-6-luna', 'api_key', 272_000], ['gpt-6-luna', 'chatgpt_plan', 272_000],
    ['gpt-6.2-astra', 'chatgpt_plan', 272_000], ['gpt-6-astra', 'chatgpt_plan', 272_000],
    ['gpt-6.1-sol', 'api_key', 272_000], ['gpt-6.2-sol', 'api_key', 272_000],
    ['gpt-6.1-sol', 'chatgpt_plan', 500_000], ['gpt-6.1-terra', 'chatgpt_plan', 500_000], ['gpt-6.2-sol', 'chatgpt_plan', 500_000],
  ]
  for (const [modelId, authMethod, cap] of cases) {
    const label = `${modelId} ${authMethod}`
    const window = resolveModelContextLimit('openai', modelId, { authMethod })
    assert.equal(window.limitTokens, cap + window.maxOutputTokens, label)
    assert.equal(window.source, 'openai_input_cap')
    // The send gate is the cap itself, so a request never carries more input than the cap.
    const point = resolveRouteCompactionPoint({ providerId: 'openai', model: modelId, authMethod, windowTokens: window.limitTokens })
    assert.equal(point.inputLimitTokens, cap, label)
    assert.equal(point.triggerTokens, cap * 0.9, label)
    // The chat's send gate, built as the turn builds it from the model window.
    const gate = applyProviderInputLimits(buildProviderTruncationEffectivePromptBudget({
      modelContextLimitTokens: window.limitTokens, maxOutputTokens: window.maxOutputTokens }), { providerId: 'openai', model: modelId, authMethod })
    assert.equal(gate.effectivePromptBudgetTokens, cap, label)
  }
})

test('the plan route has no price tier, and Settings shows the capped window on both routes', async () => {
  const { resolvePriceStepCompactionTokens } = await import('../../src/common/chat/price-step-compaction.mjs')
  const { autoCompactModelLimit } = await import('../../src/renderer/components/chat/composer-local-commands.mjs')
  assert.ok(resolvePriceStepCompactionTokens({ providerId: 'openai', modelId: 'gpt-6-astra', modelLimitTokens: 1_050_000, authMethod: 'api_key' }) > 0)
  assert.equal(resolvePriceStepCompactionTokens({ providerId: 'openai', modelId: 'gpt-6-astra', modelLimitTokens: 400_000, authMethod: 'chatgpt_plan' }), 0)
  const manifest = { models: [{ id: 'gpt-6-astra', contextWindowTokens: 1_050_000, maxOutputTokens: 128_000 }] }
  assert.equal(autoCompactModelLimit({ providerId: 'openai', modelId: 'gpt-6-astra', authMethod: 'chatgpt_plan', manifest }), 400_000)
  assert.equal(autoCompactModelLimit({ providerId: 'openai', modelId: 'gpt-6-astra', authMethod: 'api_key', manifest }), 400_000)
  const { resolveRouteCompactionPoint } = await import('../../src/common/chat/compaction-thresholds.mjs')
  const point = resolveRouteCompactionPoint({ providerId: 'openai', model: 'gpt-6-astra', authMethod: 'chatgpt_plan', windowTokens: 400_000 })
  assert.equal(point.priceSource, 'not_applicable')
  assert.equal(point.priceNotice, null)
  assert.equal(point.route.authMethod, 'chatgpt_plan')
})

test('the plan fetch throws plan errors and passes other failures to the SDK', async () => {
  const failing = (status, body) => createOpenAIPlanFetch(async () => new Response(body, { status }), {
    getAccessToken: async () => ({ accessToken: 't' }) })
  await assert.rejects(failing(400, '{"detail":"Unsupported parameter: top_p"}')('https://api.openai.com/v1/responses',
    { method: 'POST', body: '{"model":"gpt-6-luna","input":[]}' }), /top_p/)
  const passed = await failing(503, '{"error":{"message":"busy"}}')('https://api.openai.com/v1/responses',
    { method: 'POST', body: '{"model":"gpt-6-luna","input":[]}' })
  assert.equal(passed.status, 503)
})

test('the plan route offers only hosted web search, whatever is switched on', async () => {
  const { resolveProviderModelAdapter } = await import('../../src/common/api-clients/provider-model-adapters.mjs')
  const { resolveRuntimeToolSurface } = await import('../../src/main/chat/runtime-tool-surface.mjs')
  const surface = await resolveRuntimeToolSurface({
    providerId: 'openai',
    modelId: 'gpt-6-luna',
    addomTools: { read_file: { description: 'read', inputSchema: {} } },
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-6-luna', { authMethod: 'chatgpt_plan' }),
    providerRuntimeSettings: { openai: { hostedToolsEnabled: true,
      enabledHostedTools: ['web_search', 'file_search', 'mcp', 'shell', 'code_interpreter', 'image_generation'] } },
    vectorStoreIds: [],
  })
  assert.deepEqual([...surface.openaiHostedToolIds], ['web_search'])
  assert.notEqual(surface.resolvedToolSurface.deferredToolLoading, 'openai_native')
})

test('the plan lists its own models; curated models it does not offer are left out', async () => {
  const { mergeDynamicDiscoveredModels } = await import('../../src/main/api-clients/ai-provider-capability-probes-support.mjs')
  const listed = [{ id: 'gpt-6-luna', listingSource: 'chatgpt_plan' }, { id: 'gpt-6.1-terra', listingSource: 'chatgpt_plan' }]
  const merged = mergeDynamicDiscoveredModels('openai', listed, [
    { id: 'gpt-6-luna', label: 'GPT-6 Luna' }, { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' }, { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex' }])
  assert.deepEqual(merged.map((model) => [model.id, model.selectable]), [['gpt-6-luna', true], ['gpt-6.1-terra', true], ['gpt-5.3-codex', false]])
  assert.equal(merged[2].unavailableReason, 'GPT-5.3 Codex is not available on your ChatGPT plan.')

  const { resolveVaultGetProvidersResponse } = await import('../../src/main/ipc-handlers/vault-handler-helpers.mjs')
  const modelCalls = []
  const rows = await resolveVaultGetProvidersResponse({ forceRefresh: false }, {
    listConfiguredProviders: () => ({}),
    getProviderManifest: async () => ([{ id: 'openai', name: 'OpenAI', noKeyRequired: false, models: [] }]),
    getSettings: () => ({ providerAuthSettings: { openai: { authMethod: 'chatgpt_plan' } } }),
    getOpenAIAccountState: () => ({}),
    getOpenAIPlanState: () => ({ accounts: [{ id: 'a', email: 'dev@example.com', active: true, status: 'connected' }] }),
    getOpenAIPlanAccessToken: async () => 'plan-token',
    getProviderModels: async (args) => { modelCalls.push(args); return merged },
  })
  assert.deepEqual(modelCalls.map((call) => call.apiKey), ['plan-token'])
  const openai = rows.find((row) => row.id === 'openai')
  assert.equal(openai.modelSource, 'dynamic')
  assert.deepEqual(openai.models.map((model) => model.id), ['gpt-6-luna', 'gpt-6.1-terra'])
  // The manifest windows follow the plan route's listed input.
  assert.deepEqual(openai.models.map((model) => model.contextWindow), [272_000 + 128_000, 500_000 + 128_000])
})

test('agents on the ChatGPT plan use the plan, never a stored API key', () => {
  const planned = resolvePreferredOpenAIAgentAuth({ getSettingsFn: planSettings, getKey: () => 'sk-stored',
    peekOpenAIPlanToken: () => 'plan-token', isOpenAIPlanToken: () => false })
  assert.equal(planned.authMethod, 'chatgpt_plan')
  assert.equal(planned.apiKey, 'plan-token')
  const signedOut = resolvePreferredOpenAIAgentAuth({ getSettingsFn: planSettings, getKey: () => 'sk-stored',
    peekOpenAIPlanToken: () => '', isOpenAIPlanToken: () => false })
  assert.equal(signedOut.ok, false)
  assert.equal(signedOut.apiKey, '')
})

test('an OpenAI model with no known window shows none, rather than the route cap', async () => {
  const { modelSelectorDetails } = await import('../../src/renderer/components/chat/model-selector-details.mjs')
  const { autoCompactModelLimit } = await import('../../src/renderer/components/chat/composer-local-commands.mjs')
  const t = (key, values = {}) => `${key}${JSON.stringify(values)}`
  assert.doesNotMatch(modelSelectorDetails({ id: 'custom-openai-model' }, { id: 'openai', authMethod: 'chatgpt_plan' }, t), /contextTokens/)
  assert.equal(autoCompactModelLimit({ providerId: 'openai', modelId: 'custom', manifest: { models: [{ id: 'custom' }] } }), 0)
})
