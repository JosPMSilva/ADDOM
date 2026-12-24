import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCompactionRoute, normalizeCompactionSettings } from '../../src/main/chat/continuity/compaction-route.mjs'
import { normalizeProviderRuntimeSettings } from '../../src/common/api-clients/openai-runtime-types.mjs'
import { contextCompactionFailure } from '../../src/main/chat/continuity/compaction-failure.mjs'
test('unset compaction model keeps the exact authorized chat route and spending alerts default off', async () => {
  const chatRoute = { providerId: 'anthropic', model: 'chosen', apiKey: 'synthetic', authMethod: 'api_key' }
  const limits = { inputTokens: 32000, outputTokens: 4000 }
  assert.deepEqual(await resolveCompactionRoute({ chatRoute, modelLimits: limits }), { ...chatRoute, modelLimits: limits,
    providerRuntimeSettings: null, reasoningEffort: 'provider_default', spendingAlertUsd: null })
  assert.deepEqual(normalizeCompactionSettings(), { model: null, spendingAlertUsd: null })
})

test('summary controls inherit the selected provider settings; only an explicit compaction effort is set on the route', async () => {
  const settings = { model: { providerId: 'ollama', modelId: 'synthetic' }, reasoningEffort: 'low' }
  const route = await resolveCompactionRoute({ settings, getApiKey: () => '',
    getCapabilities: () => ({ modelId: 'synthetic', providerId: 'ollama', contextWindowTokens: 8192, contextWindowSource: 'ollama_live' }),
    providerRuntimeSettings: { ollama: { reasoningEffort: 'high' }, anthropic: { thinkingType: 'disabled' } } })
  assert.equal(route.reasoningEffort, 'low')
  assert.deepEqual(route.providerRuntimeSettings, { reasoningEffort: 'high' })
  assert.equal(route.modelLimits.inputTokens, 8192)
  assert.equal(normalizeCompactionSettings(settings).reasoningEffort, 'low')
  const defaultRoute = await resolveCompactionRoute({ chatRoute: { providerId: 'anthropic' },
    providerRuntimeSettings: { anthropic: { reasoningEffort: 'high', thinkingType: 'adaptive' } } })
  assert.equal(defaultRoute.reasoningEffort, 'provider_default', 'the chat effort is not an explicit summary effort')
  assert.equal(defaultRoute.providerRuntimeSettings.reasoningEffort, 'high', 'the summary call caps it from the chat settings')
  assert.equal(defaultRoute.modelLimits, undefined, 'Keep the caller’s actual summary input ceiling when no route changed')
})
test('an explicitly selected route is stored without a key and never falls back when its key is missing', async () => {
  const compaction = { model: { providerId: 'ollama', modelId: 'fixture', apiKey: 'do-not-store' }, spendingAlertUsd: 1 }
  const settings = normalizeProviderRuntimeSettings({ compaction })
  assert.deepEqual(settings.compaction, { model: { providerId: 'ollama', modelId: 'fixture', authMethod: 'api_key' }, spendingAlertUsd: 1 })
  const route = await resolveCompactionRoute({ settings: settings.compaction, chatRoute: { apiKey: 'other-route' }, getApiKey: () => '' })
  assert.equal(route.providerId, 'ollama'); assert.equal(route.model, 'fixture'); assert.equal(route.apiKey, '')
})
test('agent/background compaction failures stop and report to the parent without requesting interactive continuation', () => {
  for (const origin of ['agent', 'background']) {
    const error = contextCompactionFailure({ status: 'failed', reason: 'summary_provider_failed' }, { origin })
    assert.equal(error.contextCompaction.reportToParent, true)
  }
})
