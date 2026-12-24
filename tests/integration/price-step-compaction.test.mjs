import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  resolveLongContextPriceStepTokens,
  resolvePriceStepCompactionTokens,
} from '../../src/common/chat/price-step-compaction.mjs'
import { resolveAutoCompactThreshold, resolveEffectiveAutoCompactTokens } from '../../src/common/chat/auto-compact-setting.mjs'
import { buildContextMeterViewModel } from '../../src/renderer/components/chat/context-meter-view-model.mjs'

const repoRoot = path.resolve(import.meta.dirname, '..', '..')

test('the price step comes from the registry pricing tiers', () => {
  assert.equal(resolveLongContextPriceStepTokens('anthropic', 'claude-haiku-5-5'), 100_000)
  assert.equal(resolveLongContextPriceStepTokens('openai', 'gpt-5.4'), 272_000)
  assert.equal(resolveLongContextPriceStepTokens('anthropic', 'claude-sonnet-5-5'), 0)
  assert.equal(resolveLongContextPriceStepTokens('anthropic', ''), 0)
  assert.equal(resolveLongContextPriceStepTokens('unknown-provider', 'model'), 0)
})

test('the default trigger sits just under the price step and only where it helps', () => {
  const haiku = { providerId: 'anthropic', modelId: 'claude-haiku-5-5', modelLimitTokens: 1_000_000 }
  assert.equal(resolvePriceStepCompactionTokens(haiku), 95_000)
  assert.equal(resolvePriceStepCompactionTokens({ providerId: 'openai', modelId: 'gpt-5.4', modelLimitTokens: 1_050_000 }), 258_000)
  // A window whose usual trigger is already under the step needs no earlier default.
  assert.equal(resolvePriceStepCompactionTokens({ ...haiku, modelLimitTokens: 100_000 }), 0)
  assert.equal(resolvePriceStepCompactionTokens({ ...haiku, softTriggerPercent: 9 }), 0)
  // The ChatGPT plan is not billed per token.
  assert.equal(resolvePriceStepCompactionTokens({ providerId: 'openai', modelId: 'gpt-5.4', modelLimitTokens: 1_050_000, authMethod: 'chatgpt_plan' }), 0)
  assert.equal(resolvePriceStepCompactionTokens({ providerId: 'anthropic', modelId: 'claude-sonnet-5-5', modelLimitTokens: 1_000_000 }), 0)
})

test('a "compact at" value or a legacy threshold still wins over the price-step default', () => {
  assert.equal(resolveEffectiveAutoCompactTokens(0, 1_000_000, 95_000), 95_000)
  assert.equal(resolveEffectiveAutoCompactTokens(300_000, 1_000_000, 95_000), 300_000)
  // A value that cannot fit the window falls back to the default trigger.
  assert.equal(resolveEffectiveAutoCompactTokens(1_200_000, 1_000_000, 95_000), 95_000)
  assert.equal(resolveEffectiveAutoCompactTokens(0, 90_000, 95_000), 0)
  assert.equal(resolveAutoCompactThreshold(0, 1_000_000, 95_000), 95_000)
  assert.equal(resolveAutoCompactThreshold(200_000, 1_000_000, 95_000), 200_000)
})

test('the context meter shows the price-step default for API routes only', () => {
  const build = (authMethod) => buildContextMeterViewModel({
    usage: { providerId: 'anthropic', modelId: 'claude-haiku-5-5', authMethod, modelLimit: 1_000_000,
      threadOccupancyTokens: 20_000, threadOccupancyAvailable: true },
    providerRuntimeSettings: { anthropic: {} },
  })
  assert.equal(build('api_key').limitTokens, 95_000)
  assert.match(build('api_key').compactionHelpText, /before the higher price tier/)
  assert.notEqual(build('chatgpt_plan').limitTokens, 95_000)
  assert.doesNotMatch(build('chatgpt_plan').compactionHelpText, /price/)
})

test('the local summary and continuity triggers pass the price-step default', () => {
  for (const file of ['src/main/chat/chat-stream-precall-round.mjs', 'src/main/ipc-handlers/chat-stream-handler-round-context.mjs']) {
    const source = fs.readFileSync(path.join(repoRoot, file), 'utf8')
    assert.match(source, /compactionTriggerTokens\s*[:=]\s*resolveCompactionTriggerTokens\(/, file)
  }
  const shared = fs.readFileSync(path.join(repoRoot, 'src/common/chat/price-step-compaction.mjs'), 'utf8')
  assert.match(shared, /resolveEffectiveAutoCompactTokens\([\s\S]{0,200}resolvePriceStepCompactionTokens\(/)
})
