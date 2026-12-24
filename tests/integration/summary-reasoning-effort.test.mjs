import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSummaryReasoningEffort as effort } from '../../src/main/chat/continuity/summary-reasoning-effort.mjs'
import { summarizeContext } from '../../src/main/chat/continuity/summary-call.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { fixtureSummary } from './context-summary-fixture.mjs'

test('summary effort drops to the route low level on high-effort frontier routes', () => {
  for (const [providerId, model] of [['anthropic', 'claude-opus-5-5'], ['openai', 'gpt-6.1-sol'], ['openai', 'gpt-6-astra'],
    ['deepseek', 'deepseek-v4-pro'], ['moonshot', 'kimi-k3.1-pro'], ['gemini', 'gemini-4-carbon'], ['grok', 'grok-4.7']]) {
    for (const chatEffort of ['high', 'max']) assert.equal(effort({ providerId, model, chatEffort }), 'low', `${providerId}/${model} at ${chatEffort}`)
  }
})

test('summary effort never thinks more than the chat', () => {
  assert.equal(effort({ providerId: 'anthropic', model: 'claude-opus-5-5', chatEffort: 'low' }), 'low')
  assert.equal(effort({ providerId: 'openai', model: 'gpt-6-luna', chatEffort: 'none' }), 'none')
  assert.equal(effort({ providerId: 'deepseek', model: 'deepseek-flash', chatEffort: 'none' }), 'none')
  assert.equal(effort({ providerId: 'gemini', model: 'gemini-helium', chatEffort: 'minimal' }), 'minimal')
  assert.equal(effort({ providerId: 'gemini', model: 'gemini-4-hydrogen', chatEffort: 'low' }), 'low')
})

test('provider default follows the model default level when the catalog names it', () => {
  // Anthropic adaptive models default to high effort; Gemini 4 Hydrogen to high.
  assert.equal(effort({ providerId: 'anthropic', model: 'claude-opus-5-5', chatEffort: 'provider_default' }), 'low')
  assert.equal(effort({ providerId: 'gemini', model: 'gemini-helium' }), 'low')
  assert.equal(effort({ providerId: 'gemini', model: 'gemini-4-hydrogen' }), 'low')
  // OpenAI publishes no default level here: low could think more than the chat.
  assert.equal(effort({ providerId: 'openai', model: 'gpt-6.1-sol', chatEffort: 'provider_default' }), 'provider_default')
})

test('a route without a level named low uses its lowest level that still thinks', () => {
  assert.equal(effort({ providerId: 'groq', model: 'qwen/qwen3.6-27b', chatEffort: 'default' }), 'default')
  assert.equal(effort({ providerId: 'mistral', model: 'mistral-small-2603', chatEffort: 'high' }), 'high')
})

test('an explicit compaction effort wins, and routes without an effort control keep the chat effort', () => {
  assert.equal(effort({ providerId: 'anthropic', model: 'claude-opus-5-5', reasoningEffort: 'max', chatEffort: 'low' }), 'max')
  assert.equal(effort({ providerId: 'openai', model: 'gpt-6-luna', authMethod: 'account', chatEffort: 'high' }), 'low')
  assert.equal(effort({ providerId: 'anthropic', model: 'fixture', chatEffort: 'high' }), 'high')
  assert.equal(effort({ providerId: 'ollama', model: 'unprobed-local', chatEffort: 'high' }), 'high')
  assert.equal(effort({ providerId: '', model: '' }), 'provider_default')
})

test('summary calls send the low level while the chat runs at max', async () => {
  for (const [providerId, model] of [['anthropic', 'claude-opus-5-5'], ['openai', 'gpt-6.1-sol'], ['deepseek', 'deepseek-v4-pro']]) {
    const seen = []
    const result = await summarizeContext({ envelope: [{ role: 'user', content: 'FACT[one]' }],
      modelLimits: { inputTokens: 64000, outputTokens: 16000 }, retryWait: async () => {}, providerId, model, apiKey: 'synthetic',
      providerRuntimeSettings: { [providerId]: { reasoningEffort: 'max' } },
      summarizer: async (_provider, _key, _messages, settings) => {
        seen.push([settings.providerRuntimeSettings.reasoningEffort, settings.requestContext.reasoningEffort])
        const config = resolveProviderModelTransform({ providerId, modelId: model }).resolveInvocationConfig({
          runtimeSettings: settings.providerRuntimeSettings, requestContext: settings.requestContext })
        const sent = config.providerOptions?.anthropic?.effort ?? config.providerOptions?.openai?.reasoningEffort
          ?? config.providerOptions?.deepseek?.reasoningEffort ?? config.providerOptions?.deepseek?.thinking?.type
        assert.equal(sent, 'low', providerId)
        return { text: fixtureSummary('- FACT[one] kept.'), stopReason: 'stop', usage: { inputTokens: 100, outputTokens: 100 } }
      } })
    assert.equal(result.status, 'ready', `${providerId}: ${result.reason}`)
    assert.deepEqual(seen, [['low', 'low']], providerId)
  }
})
