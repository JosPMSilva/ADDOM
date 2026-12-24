import test from 'node:test'
import assert from 'node:assert/strict'
import { bootstrapTurnHistory } from '../../src/main/chat/chat-turn-bootstrap.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { createSharedStreamWithTools, resolveProviderAdapter, __setSharedStreamTextForTests, __resetSharedStreamTextForTests } from '../../src/main/api-clients/ai-provider-adapter-core.mjs'

test.afterEach(__resetSharedStreamTextForTests)

for (const [providerId, model, settings, expected] of [
  ['anthropic', 'claude-haiku-5-5', { reasoningEffort: 'max', defaultMaxOutputTokensOverride: 3000 }, 3000],
  ['anthropic', 'claude-haiku-5-5', { reasoningEffort: 'max' }, 128000],
  ['anthropic', 'claude-haiku-5-5', { defaultMaxOutputTokensOverride: 999999 }, 128000],
  ['openai', 'gpt-6-luna', { defaultMaxOutputTokensOverride: 500 }, 500],
]) {
  test(`${providerId}: cost and usage telemetry match the dispatched output cap ${expected}`, async () => {
    let dispatchedCap
    __setSharedStreamTextForTests(options => {
      dispatchedCap = options.maxOutputTokens
      return { text: Promise.resolve('Done.'), reasoningText: Promise.resolve(''), reasoning: Promise.resolve([]),
        toolCalls: Promise.resolve([]), finishReason: Promise.resolve('stop'), usage: Promise.resolve({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }),
        providerMetadata: Promise.resolve({}), response: Promise.resolve(null), warnings: Promise.resolve([]) }
    })
    const providerRuntimeSettings = { [providerId]: settings }
    const modelContext = { limitTokens: 200000, maxOutputTokens: 128000, source: 'provider' }
    const sent = []
    await bootstrapTurnHistory({ providerId, model, providerRuntimeSettings, modelContext,
      history: [{ role: 'user', content: 'Read.' }], send: (channel, payload) => sent.push({ channel, payload }) })
    const result = await createSharedStreamWithTools({ providerId, apiKey: 'synthetic-test-key',
      adapter: { ...resolveProviderAdapter(providerId), buildModel: () => ({ id: 'fake-model' }) },
      messages: [{ role: 'user', content: 'Read.' }], options: { model, providerRuntimeSettings } })
    assert.equal(dispatchedCap, expected)
    assert.equal(sent.find(event => event.channel === 'chat:cost-estimate').payload.maxOutputTokens, expected)
    assert.equal(result.providerResponseMeta?.maxOutputTokens, expected)
    const usage = buildChatUsagePayload({ providerId, model, modelContext, providerResponseMeta: result.providerResponseMeta, usage: result.usage })
    assert.equal(usage.maxOutputTokens, expected)
    assert.equal(modelContext.maxOutputTokens, 128000, 'catalog ceiling stays intact')
  })
}

test('an actual per-request cap takes precedence over the catalog ceiling in usage', () => {
  const usage = buildChatUsagePayload({ modelContext: { maxOutputTokens: 128000 }, providerResponseMeta: { maxOutputTokens: 2000 } })
  assert.equal(usage.maxOutputTokens, 2000)
})

test('the effective explicit cap reaches background preparation and its metadata callback', async () => {
  let preparedCap
  let reportedCap
  const adapter = { ...resolveProviderAdapter('openai'), buildModel: () => ({ id: 'fake-model' }),
    prepareBackgroundTurn: ({ maxOutputTokens }) => {
      preparedCap = maxOutputTokens
      return { eligible: true, execute: async () => ({ text: 'Done.', stopReason: 'stop' }) }
    } }
  const result = await createSharedStreamWithTools({ providerId: 'openai', apiKey: 'synthetic-test-key', adapter,
    messages: [{ role: 'user', content: 'Read.' }], options: { model: 'gpt-6-luna', maxOutputTokens: 1200,
      providerRuntimeSettings: { defaultMaxOutputTokensOverride: 3000 },
      onProviderResponseMeta: meta => { reportedCap = meta.maxOutputTokens } } })
  assert.equal(preparedCap, 1200)
  assert.equal(reportedCap, 1200)
  assert.equal(result.providerResponseMeta.maxOutputTokens, 1200)
})
