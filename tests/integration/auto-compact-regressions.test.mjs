import test from 'node:test'
import assert from 'node:assert/strict'
import { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'
test.beforeEach(installSummaryFixture)
test.afterEach(resetSummaryFixture)
import { estimateHistoryTokens, compactHistoryForContextWindow as runCompaction } from '../../src/main/chat/context-compaction.mjs'
import { runAutoCompactCommandLocally } from '../../src/renderer/components/chat/composer-local-commands.mjs'
import { resolveRouteMaxCompactAtTokens } from '../../src/common/chat/compaction-thresholds.mjs'

function historyAt(tokens) {
  return [{ role: 'system', content: 'Instructions' }, ...Array.from({ length: 100 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user', content: `${i} ${'x'.repeat(Math.floor(tokens / 100) * 4 - 40)}`,
  }))]
}

test('a later local preference cannot delay the earlier 85% quality trigger', async () => {
  const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const states = []
  for (const tokens of [65_000, 80_000, 91_000]) {
    const history = historyAt(tokens)
    const estimate = estimateHistoryTokens(history)
    assert.ok(estimate > 60_000 && estimate < 100_000)
    const result = await compactHistoryForContextWindow(history, { modelLimit: 100_000, compactionTriggerTokens: 90_000 })
    assert.equal(result.compacted, countContextEnvelope(history) >= 85_000)
    states.push(result.compacted)
  }
  assert.deepEqual(states, [false, true, true])
})

test('a low trigger changes the start point without shrinking the hard limit', async () => {
  const history = historyAt(40_000)
  const actual = await compactHistoryForContextWindow(history, { modelLimit: 100_000, compactionTriggerTokens: 20_000 })
  const untouched = await compactHistoryForContextWindow(history, { modelLimit: 100_000 })
  assert.equal(untouched.compacted, false, 'below the window point nothing compacts')
  assert.equal(actual.compacted, true)
  const tiny = await compactHistoryForContextWindow(historyAt(10_000), { modelLimit: 1_000_000, compactionTriggerTokens: 4_096 })
  assert.equal(tiny.compacted, true)
})

test('saving or displaying a threshold with an unknown window describes it as pending', async () => {
  const run = (text) => runAutoCompactCommandLocally({ text, providerId: 'openai', modelLimit: 0,
    settings: { providerRuntimeSettings: { openai: { autoCompactTokenLimit: 300_000 } } }, t: (key) => key })
  assert.match((await run('/auto-compact 300k')).text, /Pending$/)
  assert.match((await run('/auto-compact')).text, /Pending$/)
})

const compactHistoryForContextWindow = (history, options) => runCompaction(history, { ...summaryFixtureOptions, ...options })

test('/auto-compact refuses values above the latest point the route can compact at, as the meter field does', async () => {
  const { autoCompactInputLimit, autoCompactMaxTokens } = await import('../../src/renderer/components/chat/composer-local-commands.mjs')
  const manifest = { authMethod: 'chatgpt_plan', models: [{ id: 'gpt-6-luna', contextWindowTokens: 400_000, maxOutputTokens: 128_000 }] }
  assert.equal(autoCompactInputLimit({ providerId: 'openai', modelId: 'gpt-6-luna', manifest }), 272_000)
  const max = autoCompactMaxTokens({ providerId: 'openai', modelId: 'gpt-6-luna', manifest })
  assert.equal(max, resolveRouteMaxCompactAtTokens({ providerId: 'openai', model: 'gpt-6-luna', authMethod: 'chatgpt_plan',
    windowTokens: 400_000, maxOutputTokens: 128_000 }))
  assert.ok(max > 200_000 && max < 272_000)
  const saved = []
  const run = (text) => runAutoCompactCommandLocally({ text, providerId: 'openai', maxTokens: max, settings: {},
    save: async (id, patch) => { saved.push(patch) }, t: (key) => key })
  // 260k fits the 272k input cap but is past the point the route compacts at, so it is refused and nothing is saved.
  const refused = await run('/auto-compact 260k')
  assert.equal(refused.error, true)
  assert.match(refused.text, /aboveWindow$/)
  assert.deepEqual(saved, [])
  assert.equal((await run('/auto-compact 200k')).error, false)
  assert.deepEqual(saved, [{ autoCompactTokenLimit: 200_000 }])
  // A route without an exact cap keeps the model's window.
  assert.equal(autoCompactInputLimit({ providerId: 'anthropic', modelId: 'claude-a', manifest: { models: [{ id: 'claude-a', contextWindowTokens: 200_000 }] } }), 200_000)
  // A small local window leaves room for the reply and the next turn: a 65.5k Ollama model compacts at 27.4k at the latest.
  assert.equal(autoCompactMaxTokens({ providerId: 'ollama', modelId: 'qwen4:35b-turbo', manifest: { models: [{ id: 'qwen4:35b-turbo', contextWindowTokens: 65_536 }] } }), 27_435)
  assert.equal(autoCompactMaxTokens({ providerId: 'ollama', modelId: 'unknown', manifest: { models: [] } }), 0)
})
