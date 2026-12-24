import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoCompactSliderBounds,
  percentForTokens,
  resolveAutoCompactReference,
  tokensForPercent,
} from '../../src/renderer/components/settings/auto-compact-control-model.mjs'

const providers = [
  { id: 'example', authMethod: 'api_key', models: [{ id: 'gpt-a', label: 'GPT A', contextWindowTokens: 1_050_000 }, { id: 'gpt-b', label: 'GPT B', contextWindowTokens: 400_000 }] },
  { id: 'anthropic', authMethod: 'api_key', models: [{ id: 'claude-a', label: 'Claude A', contextWindowTokens: 200_000 }] },
]

test('the reference is the model chosen in chat, else the remembered one, else the first', () => {
  assert.equal(resolveAutoCompactReference({ providerId: 'example', providers, selectedProvider: 'example', selectedModel: 'gpt-b' }).modelLabel, 'GPT B')
  assert.equal(resolveAutoCompactReference({ providerId: 'example', providers, selectedProvider: 'anthropic', selectedModel: 'claude-a', modelByProvider: { example: 'gpt-b' } }).windowTokens, 400_000)
  const first = resolveAutoCompactReference({ providerId: 'anthropic', providers })
  // The default is the full window: 85% of what is left after the output reserve.
  assert.deepEqual([first.modelLabel, first.windowTokens, first.defaultTokens, first.defaultSource], ['Claude A', 200_000, 131_000, 'window'])
})

test('percent and tokens convert both ways on round thousands', () => {
  assert.equal(tokensForPercent(50, 258_400), 129_000)
  assert.equal(tokensForPercent(85, 200_000), 170_000)
  assert.equal(percentForTokens(129_000, 258_400), 50)
  assert.equal(tokensForPercent(1, 100_000), 4_096)
  assert.equal(percentForTokens(5_000, 0), 0)
})

test('the slider keeps above the minimum token count and hides without a window', () => {
  assert.deepEqual(autoCompactSliderBounds(1_050_000), { min: 5, max: 95 })
  assert.deepEqual(autoCompactSliderBounds(32_000), { min: 13, max: 95 })
  assert.equal(autoCompactSliderBounds(0), null)
  assert.equal(autoCompactSliderBounds(4_000), null)
  // The slider stops at the latest point the model can compact at: 27.4k of a 65.5k window is 41%.
  assert.deepEqual(autoCompactSliderBounds(65_536, 27_435), { min: 7, max: 41 })
})


test('the slider on an OpenAI route measures against the 272k input cap', () => {
  const openai = [{ id: 'openai', authMethod: 'chatgpt_plan', models: [{ id: 'gpt-6-luna', label: 'GPT-6 Luna', contextWindowTokens: 400_000 }] }]
  assert.equal(resolveAutoCompactReference({ providerId: 'openai', providers: openai }).windowTokens, 272_000)
})
