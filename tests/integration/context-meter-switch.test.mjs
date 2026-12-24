import test from 'node:test'
import assert from 'node:assert/strict'
import { buildContextMeterUsage } from '../../src/renderer/components/chat/chat-context-meter-usage.mjs'
import { buildContextMeterViewModel } from '../../src/renderer/components/chat/context-meter-view-model.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

const previous = {
  modelLimit: 1050000,
  providerId: 'openai',
  modelId: 'gpt-6-luna',
  authMethod: 'api_key',
  threadOccupancyTokens: 36385,
  effectiveOccupancyTokens: 36385,
  threadOccupancyAvailable: true,
}

test('usage route identity survives canonical hydration and retains the matching provider limit', () => {
  for (const authMethod of ['api_key', 'account']) {
    const meta = buildChatUsagePayload({
      providerId: 'openai',
      model: 'gpt-6-luna',
      authMethod,
      providerResponseMeta: { inputLimitTokens: 258400 },
      usage: { inputTokens: 120 },
      promptOccupancyEstimateTokens: 120,
    })
    const { contextUsage } = mapTimelineFromPersistedEvents([
      { eventId: 1, createdAt: 1, kind: 'chat_usage', turnId: 'turn_1', meta },
    ])
    assert.equal(contextUsage.providerId, 'openai')
    assert.equal(contextUsage.modelId, 'gpt-6-luna')
    assert.equal(contextUsage.authMethod, authMethod)
    assert.equal(
      buildContextMeterUsage(
        contextUsage,
        { contextWindowTokens: 1050000 },
        {
          selectedProviderId: 'openai',
          selectedModelId: 'gpt-6-luna',
          selectedAuthMethod: authMethod,
        },
      ).modelLimit,
      258400,
    )
  }
})

test('selected model changes replace the old window before another turn is sent', () => {
  const usage = buildContextMeterUsage(
    previous,
    { id: 'claude-haiku-5-5', contextWindowTokens: 200000 },
    {
      selectedProviderId: 'anthropic',
      selectedModelId: 'claude-haiku-5-5',
      selectedAuthMethod: 'api_key',
    },
  )
  assert.equal(usage.modelLimit, 200000)
  assert.equal(usage.contextRemainingTokens, 163615)
  assert.equal(usage.threadOccupancyTokens, 36385)
})

test('a window taken from the account turn response is labelled as reported, not estimated', () => {
  const usage = buildContextMeterUsage({
    providerId: 'openai', modelId: 'gpt-6-luna', authMethod: 'account', modelLimit: 258400,
    source: 'provider', limitProvenance: 'provider_response_meta', limitPrecision: 'exact', contextOccupancyTokens: 26144,
  }, { contextWindowTokens: 1050000 }, {
    selectedProviderId: 'openai', selectedModelId: 'gpt-6-luna', selectedAuthMethod: 'account',
  })
  assert.equal(usage.modelLimit, 258400)
  assert.equal(buildContextMeterViewModel({ usage }).tooltipLimitSourceLabel, '')
})

test('meter warns at 75 and 90 percent and exposes overflow without hiding tokens', () => {
  for (const [tokens, tone] of [
    [74, 'text-accent-soft'],
    [75, 'text-warning'],
    [90, 'text-danger'],
  ]) {
    assert.equal(
      buildContextMeterViewModel({
        usage: { modelLimit: 100, threadOccupancyTokens: tokens, threadOccupancyAvailable: true },
      }).tone,
      tone,
    )
  }
  const vm = buildContextMeterViewModel({
    usage: { modelLimit: 100, threadOccupancyTokens: 120, threadOccupancyAvailable: true },
  })
  assert.equal(vm.used, 120)
  assert.equal(vm.ringPercent, 100)
  assert.match(vm.tooltipCompactionLabel, /exceeds.*window/i)
  assert.match(vm.ringAriaLabel, /exceeds.*window/i)
})

test('matching API telemetry without an explicit sign-in field retains its reported window', () => {
  const usage = buildContextMeterUsage(
    { ...previous, authMethod: '', modelLimit: 32768 },
    { contextWindowTokens: 128000 },
    { selectedProviderId: previous.providerId, selectedModelId: previous.modelId, selectedAuthMethod: 'api_key' },
  )
  assert.equal(usage.modelLimit, 32768)
})

test('a local route without a sign-in field keeps the window its own usage reported', () => {
  // Ollama lists no authMethod; its usage records api_key. A stale manifest still holds the fallback.
  const usage = buildContextMeterUsage(
    { providerId: 'ollama', modelId: 'gemma4:26b', authMethod: 'api_key', modelLimit: 131072,
      source: 'ollama_live', limitPrecision: 'exact', limitLastVerified: '2000', threadOccupancyTokens: 41129 },
    { id: 'gemma4:26b', contextWindowTokens: 32000 },
    { selectedProviderId: 'ollama', selectedModelId: 'gemma4:26b', selectedAuthMethod: '' },
  )
  assert.equal(usage.modelLimit, 131072)
  assert.equal(usage.limitPrecision, 'exact')
  const switched = buildContextMeterUsage(
    { providerId: 'ollama', modelId: 'gemma4:26b', authMethod: 'api_key', modelLimit: 131072 },
    { id: 'gemma4:26b', contextWindowTokens: 32000 },
    { selectedProviderId: 'openai', selectedModelId: 'gemma4:26b', selectedAuthMethod: 'account' },
  )
  assert.notEqual(switched.modelLimit, 131072)
})

test('real usage keeps over-window occupancy through the payload and canonical reload', () => {
  const meta = buildChatUsagePayload({
    providerId: 'deepseek',
    model: 'fixture',
    usage: { inputTokens: 120, outputTokens: 5, totalTokens: 125 },
    modelContext: { limitTokens: 100 },
  })
  assert.equal(meta.contextOccupancyTokens, 125)
  const { contextUsage } = mapTimelineFromPersistedEvents([{ eventId: 1, kind: 'chat_usage', meta }])
  const vm = buildContextMeterViewModel({ usage: contextUsage })
  assert.equal(vm.used, 125)
  assert.match(vm.tooltipCompactionLabel, /exceeds.*window/i)
})


test('an OpenAI model shows its route cap before the first turn, with no estimate note', async () => {
  const { attachModelContextMetadata } = await import('../../src/common/api-clients/model-context-limits.mjs')
  const manifest = attachModelContextMetadata('openai', { id: 'gpt-6.1-sol', contextWindowTokens: 1050000 }, { authMethod: 'api_key' })
  const usage = buildContextMeterUsage({}, manifest, { selectedProviderId: 'openai', selectedModelId: 'gpt-6.1-sol' })
  assert.equal(usage.modelLimit, manifest.contextWindow)
  assert.ok(usage.modelLimit < 1050000)
  assert.equal(buildContextMeterViewModel({ usage }).tooltipLimitSourceLabel, '')
})
