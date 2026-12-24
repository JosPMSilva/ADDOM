import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRouteCompactionPoint } from '../../src/common/chat/compaction-thresholds.mjs'
import { buildContextMeterViewModel } from '../../src/renderer/components/chat/context-meter-view-model.mjs'
import { resolveCompactionThresholds } from '../../src/common/chat/compaction-thresholds.mjs'
import { applyProviderInputLimits, buildProviderTruncationEffectivePromptBudget } from '../../src/common/chat/provider-truncation-budget-policy.mjs'
import { resolveDispatchContextBudget } from '../../src/main/chat/chat-stream-precall-budget.mjs'
import { contextInputLimit } from '../../src/main/chat/continuity/context-assembly.mjs'

// DeepSeek V4.1 Flash: a 1M window with a 393,216-token output limit from the model registry.
const route = { providerId: 'deepseek', model: 'deepseek-flash', authMethod: 'api_key', windowTokens: 1_000_000 }
const usage = { providerId: 'deepseek', modelId: 'deepseek-flash', authMethod: 'api_key', modelLimit: 1_000_000,
  threadOccupancyTokens: 150_000, threadOccupancyAvailable: true }
const meter = (autoCompactTokenLimit) => buildContextMeterViewModel({
  usage, providerRuntimeSettings: { deepseek: { autoCompactTokenLimit } } })

test('the route point defaults to the full window and follows a value the user set', () => {
  const fallback = resolveRouteCompactionPoint(route)
  // U = 1M less the 200k output reserve and the 30k safety reserve = 770k; less 15 % = 654.5k.
  assert.equal(fallback.triggerTokens, 654_500, 'the window point (U less max(15 %, 16k)) on the send gate')
  assert.equal(resolveRouteCompactionPoint({ ...route, userTokens: 300_000 }).triggerTokens, 300_000)
  assert.equal(resolveRouteCompactionPoint({ ...route, userTokens: 900_000 }).triggerTokens, 654_500,
    'a value above the safe point cannot push compaction past it')
})

test('on a small window a value just under the window still compacts at the safe point', () => {
  // 128k window, 16k output, 3,840 safety: the input limit is 108,160, so a 124k value compacts at
  // 91,936. LM Studio stands for a small route; Ollama keeps the gate margin, so it is checked on
  // its own below.
  const small = { providerId: 'lmstudio', model: 'synthetic', windowTokens: 128_000, maxOutputTokens: 16_000 }
  assert.equal(resolveRouteCompactionPoint({ ...small, userTokens: 124_000 }).triggerTokens, 91_936)
  assert.equal(resolveRouteCompactionPoint({ ...small, userTokens: 60_000 }).triggerTokens, 60_000)
  // Ollama cannot reply "too long", so its budget keeps the x1.15 + 512 margin (option B): the point
  // shown is the lower one the chat compacts at.
  const ollama = { ...small, providerId: 'ollama' }
  assert.equal(resolveRouteCompactionPoint({ ...ollama, userTokens: 124_000 }).triggerTokens, 77_606)
  assert.equal(resolveRouteCompactionPoint({ ...ollama, userTokens: 60_000 }).triggerTokens, 60_000)
})

test('with a value set, the meter counts toward it instead of the window', () => {
  const set = meter(300_000)
  assert.equal(set.userLimitActive, true)
  assert.equal(set.limitTokens, 300_000)
  assert.equal(set.usedPercent, 50)
  assert.equal(set.remaining, 150_000)
  assert.match(set.title, /^Until compaction: 50% used \(50% left\)/)
  assert.match(set.tooltipTokensUsedLabel, /150\.0k \/ 300\.0k/)
  assert.equal(set.defaultPointTokens, 0)
})

test('without a value, the meter fills toward the default point', () => {
  const unset = meter(0)
  assert.equal(unset.userLimitActive, false)
  assert.equal(unset.compactionLimitActive, true)
  assert.equal(unset.limitTokens, 654_500)
  assert.equal(unset.usedPercent, 23)
  assert.equal(unset.windowText, '1.0M')
  assert.match(unset.title, /^Until compaction: 23% used/)
  // The 654.5k point, shown rounded to the thousand.
  assert.equal(unset.defaultPointTokens, 655_000)
  assert.equal(unset.compactionHelpText, 'At this size, older messages are summarized.')
})

test('a value at or above the window is ignored by the meter', () => {
  const above = meter(1_000_000)
  assert.equal(above.userLimitActive, false)
  assert.equal(above.limitTokens, 654_500)
})

test('the popup field knows the latest point the model can compact at and marks a saved value held to it', () => {
  // A value saved on a larger model of the provider reads as this model's point; the field refuses more.
  const held = meter(900_000)
  assert.equal(held.maxCompactAtTokens, 654_500)
  assert.equal(held.userPointCapped, true)
  assert.equal(held.limitTokens, 654_500)
  assert.equal(meter(300_000).userPointCapped, false)
  assert.equal(meter(0).userPointCapped, false)
  assert.equal(meter(654_500).userPointCapped, false)
})

// The meter and the settings show the point the chat really compacts at: the same input limit the
// runtime plans against (the send gate, after the output and safety reserves), on every kind of route.
test('the route point equals the runtime trigger on key, plan, small and local routes', () => {
  const routes = [
    { providerId: 'anthropic', model: 'synthetic-1m', windowTokens: 1_000_000, maxOutputTokens: 128_000 },
    { providerId: 'deepseek', model: 'deepseek-flash', windowTokens: 1_000_000 },
    { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan', windowTokens: 400_000, maxOutputTokens: 128_000 },
    { providerId: 'lmstudio', model: 'synthetic', windowTokens: 120_000, maxOutputTokens: 32_000 },
    { providerId: 'ollama', model: 'qwen3:8b', windowTokens: 32_768, maxOutputTokens: 4_096 },
  ]
  for (const route of routes) {
    const meter = resolveRouteCompactionPoint(route)
    const maxOutputTokens = route.maxOutputTokens ?? 393_216
    const effectivePromptBudget = applyProviderInputLimits(buildProviderTruncationEffectivePromptBudget({
      modelContextLimitTokens: route.windowTokens, maxOutputTokens }), { providerId: route.providerId })
    const runtime = resolveCompactionThresholds({ providerId: route.providerId, model: route.model, authMethod: route.authMethod,
      compactionTriggerTokens: meter.providerTriggerTokens,
      inputLimitTokens: contextInputLimit(resolveDispatchContextBudget({
        modelContext: { limitTokens: route.windowTokens, maxOutputTokens }, effectivePromptBudget })) })
    assert.equal(meter.inputLimitTokens, runtime.inputLimitTokens, `${route.providerId}: input limit`)
    assert.equal(meter.triggerTokens, runtime.triggerTokens, `${route.providerId}: trigger`)
  }
})

test('an OpenAI route measures the meter and "Compact at" against its 272k input cap, not the 400k window', () => {
  const plan = { providerId: 'openai', modelId: 'gpt-6-luna', authMethod: 'chatgpt_plan', modelLimit: 400_000,
    threadOccupancyTokens: 117_500, threadOccupancyAvailable: true }
  assert.equal(resolveRouteCompactionPoint({ providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan', windowTokens: 400_000 }).inputCapTokens, 272_000)
  const fallback = buildContextMeterViewModel({ usage: plan, providerRuntimeSettings: { openai: {} } })
  assert.equal(fallback.modelLimit, 272_000)
  assert.equal(fallback.windowText, '272.0k')
  const set = buildContextMeterViewModel({ usage: plan, providerRuntimeSettings: { openai: { autoCompactTokenLimit: 100_000 } } })
  assert.equal(set.limitTokens, 100_000)
  assert.equal(set.windowText, '272.0k')
  // A route without an exact cap keeps the model's window.
  assert.equal(resolveRouteCompactionPoint(route).inputCapTokens, 0)
  assert.equal(meter(0).modelLimit, 1_000_000)
})
