import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoCompactConfiguredProviderIds,
  floorCompactTokenLimit,
  formatAutoCompactDraft,
  formatAutoCompactShortDraft,
  isAutoCompactProvider,
  parseAutoCompactValue,
  resolveEffectiveAutoCompactTokens,
} from '../../src/common/chat/auto-compact-setting.mjs'
import {
  normalizeAnthropicProviderRuntimeSettings,
  normalizeOpenAIProviderRuntimeSettings,
} from '../../src/common/api-clients/openai-runtime-types.mjs'
import { compactHistoryForContextWindow } from '../../src/main/chat/context-compaction.mjs'
import { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'
test.beforeEach(installSummaryFixture)
test.afterEach(resetSummaryFixture)
import { buildContextMeterViewModel } from '../../src/renderer/components/chat/context-meter-view-model.mjs'
import {
  getAvailableSlashCommands,
  runAutoCompactCommandLocally,
} from '../../src/renderer/components/chat/composer-local-commands.mjs'

const t = (key, options = {}) => `${key}${Object.keys(options).length ? ` ${JSON.stringify(options)}` : ''}`

test('auto-compact values accept plain, k and m forms and reject out-of-range input', () => {
  assert.deepEqual(parseAutoCompactValue(''), { ok: true, kind: 'show' })
  assert.deepEqual(parseAutoCompactValue(' 300k '), { ok: true, kind: 'set', tokens: 300_000 })
  assert.deepEqual(parseAutoCompactValue('1.2m'), { ok: true, kind: 'set', tokens: 1_200_000 })
  assert.deepEqual(parseAutoCompactValue('300,000'), { ok: true, kind: 'set', tokens: 300_000 })
  assert.deepEqual(parseAutoCompactValue('1,200,000'), { ok: true, kind: 'set', tokens: 1_200_000 })
  assert.deepEqual(parseAutoCompactValue('52,5k'), { ok: true, kind: 'set', tokens: 52_500 })
  assert.deepEqual(parseAutoCompactValue('1,25m'), { ok: true, kind: 'set', tokens: 1_250_000 })
  assert.equal(parseAutoCompactValue('50,50').ok, false)
  assert.equal(parseAutoCompactValue('52,500k').ok, false)
  assert.deepEqual(parseAutoCompactValue('off'), { ok: true, kind: 'clear', tokens: 0 })
  assert.equal(parseAutoCompactValue('100').ok, false)
  assert.equal(parseAutoCompactValue('3m').ok, false)
  assert.equal(parseAutoCompactValue('soon').ok, false)
  assert.equal(resolveEffectiveAutoCompactTokens(300_000, 258_400), 0)
  assert.equal(resolveEffectiveAutoCompactTokens(200_000, 258_400), 200_000)
  assert.equal(resolveEffectiveAutoCompactTokens(200_000, 0), 200_000)
})

test('runtime settings keep the value, and an explicit 0 clears it', () => {
  const openai = normalizeOpenAIProviderRuntimeSettings({ autoCompactTokenLimit: 300_000 })
  assert.equal(openai.autoCompactTokenLimit, 300_000)
  assert.equal(normalizeOpenAIProviderRuntimeSettings({}, openai).autoCompactTokenLimit, 300_000)
  assert.equal(normalizeOpenAIProviderRuntimeSettings({ autoCompactTokenLimit: 0 }, openai).autoCompactTokenLimit, 0)
  assert.equal(normalizeAnthropicProviderRuntimeSettings({ autoCompactTokenLimit: 150_000 }).autoCompactTokenLimit, 150_000)
})

test('local compaction starts at the value instead of 85% of a large window', async () => {
  const history = [{ role: 'system', content: 'You are ADDOM' }]
  for (let i = 0; i < 24; i += 1) history.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `${i} ${'A'.repeat(8_000)}` })
  const without = await compactHistoryForContextWindow(history, { ...summaryFixtureOptions, modelLimit: 1_000_000 })
  assert.equal(without.compacted, false)
  const withTrigger = await compactHistoryForContextWindow(history, { ...summaryFixtureOptions, modelLimit: 1_000_000, compactionTriggerTokens: 20_000 })
  assert.equal(withTrigger.compacted, true)
})

test('the meter says what happens at the compaction point, and leaves the size to its heading', () => {
  const usage = { modelLimit: 1_000_000, providerId: 'anthropic', authMethod: 'api_key', threadOccupancyTokens: 1000 }
  const meter = (autoCompactTokenLimit, overrides = {}) => buildContextMeterViewModel({
    usage: { ...usage, ...overrides },
    providerRuntimeSettings: { anthropic: { autoCompactTokenLimit } },
  })
  for (const tokens of [300_000, 4_096, 0]) {
    assert.equal(meter(tokens).compactionHelpText, 'At this size, older messages are summarized.')
    assert.equal(meter(tokens).tooltipCompactionLabel, '')
  }
  assert.equal(meter(300_000).limitTokens, 300_000)
})

test('/auto-compact is offered for every provider', () => {
  const ids = (providerId) => getAvailableSlashCommands({ providerId, modelId: 'm', settings: {} }).map((command) => command.id)
  assert.ok(ids('openai').includes('auto-compact'))
  assert.ok(ids('anthropic').includes('auto-compact'))
  assert.ok(ids('ollama').includes('auto-compact'))
  assert.ok(ids('deepseek').includes('auto-compact'))
})

test('/auto-compact saves, clears, shows and refuses values above the latest point the model can compact at', async () => {
  const saved = []
  const save = async (providerId, patch) => { saved.push([providerId, patch]) }
  const run = (text, extra = {}) => runAutoCompactCommandLocally({ text, providerId: 'openai', maxTokens: 258_400, settings: {}, save, t, locale: 'en', ...extra })

  const set = await run('/auto-compact 200k')
  assert.equal(set.error, false)
  assert.match(set.text, /autoCompact\.saved/)
  assert.deepEqual(saved.at(-1), ['openai', { autoCompactTokenLimit: 200_000 }])

  const refused = await run('/auto-compact 300k')
  assert.equal(refused.error, true)
  assert.match(refused.text, /aboveWindow/)
  assert.equal(saved.length, 1)

  await run('/auto-compact off')
  assert.deepEqual(saved.at(-1), ['openai', { autoCompactTokenLimit: 0 }])

  const shown = await run('/auto-compact', { settings: { providerRuntimeSettings: { openai: { autoCompactTokenLimit: 200_000 } } } })
  assert.match(shown.text, /autoCompact\.show /)
  // A value saved on a larger model is held to this model's point, and the command says so.
  const capped = await run('/auto-compact', { settings: { providerRuntimeSettings: { openai: { autoCompactTokenLimit: 300_000 } } } })
  assert.match(capped.text, /showAboveWindow/)
  assert.match((await run('/auto-compact')).text, /showDefault/)
  assert.match((await run('/auto-compact soon')).text, /autoCompact\.invalid/)
  assert.match((await run('/auto-compact 200k', { providerId: '' })).text, /unsupported/)
  assert.equal((await run('/auto-compact 2m', { maxTokens: 0 })).error, false)
})

test('the settings field shows saved values in short form', () => {
  assert.equal(formatAutoCompactDraft(0), '')
  assert.equal(formatAutoCompactDraft(300_000), '300k')
  assert.equal(formatAutoCompactDraft(1_000_000), '1m')
  assert.equal(formatAutoCompactDraft(123_456), '123456')
  // Compact meter drafts stay ASCII dot-decimal and floor non-round caps so re-entering them always passes.
  assert.equal(floorCompactTokenLimit(18_271), 18_200)
  assert.equal(floorCompactTokenLimit(4_096), 4_096)
  assert.equal(formatAutoCompactShortDraft(18_271), '18.2k')
  assert.equal(formatAutoCompactShortDraft(27_435), '27.4k')
  assert.equal(formatAutoCompactShortDraft(50_500), '50.5k')
  assert.equal(formatAutoCompactShortDraft(4_096), '4096')
  for (const cap of [4_096, 18_271, 27_435, 654_500, 1_271_000]) {
    const parsed = parseAutoCompactValue(formatAutoCompactShortDraft(cap))
    assert.equal(parsed.ok, true, String(cap))
    assert.ok(parsed.tokens <= cap, `${parsed.tokens} <= ${cap}`)
  }
})

test('/auto-compact refusal advertises a floored maximum that succeeds when typed back', async () => {
  const saved = []
  const run = (text, locale = 'en') => runAutoCompactCommandLocally({
    text, providerId: 'ollama', maxTokens: 18_271, settings: {},
    save: async (providerId, patch) => { saved.push([providerId, patch]) }, t, locale,
  })
  const refused = await run('/auto-compact 30k')
  assert.equal(refused.error, true)
  assert.match(refused.text, /"max":"18\.2K"/)
  const accepted = await run('/auto-compact 18.2k')
  assert.equal(accepted.error, false)
  assert.deepEqual(saved.at(-1), ['ollama', { autoCompactTokenLimit: 18_200 }])
  const commaAccepted = await run('/auto-compact 18,2k', 'de')
  assert.equal(commaAccepted.error, false)
  assert.deepEqual(saved.at(-1), ['ollama', { autoCompactTokenLimit: 18_200 }])
})

test('the settings fields appear for every set-up provider', () => {
  assert.deepEqual(autoCompactConfiguredProviderIds([]), [])
  assert.deepEqual(autoCompactConfiguredProviderIds([
    { id: 'openai', authMethod: 'api_key', hasApiKey: false, hasAccountSession: true, hasCredential: false },
    { id: 'anthropic', hasApiKey: false },
    { id: 'deepseek', hasApiKey: true, hasCredential: true },
    { id: 'ollama', noKeyRequired: true, hasCredential: true, models: [] },
    { id: 'lmstudio', noKeyRequired: true, hasCredential: true, models: [{ id: 'local' }] },
  ]), ['openai', 'deepseek', 'lmstudio'])
  assert.deepEqual(autoCompactConfiguredProviderIds([{ id: 'anthropic', hasApiKey: true }, { id: 'openai', hasApiKey: true }]), ['anthropic', 'openai'])
  assert.equal(isAutoCompactProvider('gemini'), true)
  assert.equal(isAutoCompactProvider(''), false)
})



test('agent commands show once enough agents are saved; workflows need none', () => {
  const ids = (count) => getAvailableSlashCommands({ providerId: 'openai', roles: Array.from({ length: count }, (_, index) => ({ id: `r${index}` })) }).map((command) => command.id)
  assert.deepEqual(['agent', 'agents', 'council'].filter((id) => ids(0).includes(id)), [])
  assert.ok(ids(0).includes('pipeline') && ids(0).includes('review'))
  assert.ok(ids(1).includes('agent') && !ids(1).includes('agents') && !ids(1).includes('council'))
  assert.ok(ids(2).includes('agents') && ids(2).includes('council'))
})
