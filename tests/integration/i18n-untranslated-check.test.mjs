import test from 'node:test'
import assert from 'node:assert/strict'

import {
  collectUntranslatedEntries,
  compareWithAllowlist,
  compareWithBaseline,
  isTranslatableProse,
} from '../../scripts/check-i18n-untranslated.mjs'

test('single-word UI labels count while interpolation and technical markers do not', () => {
  assert.equal(isTranslatableProse('Save key'), true)
  assert.equal(isTranslatableProse('Staged'), true)
  assert.equal(isTranslatableProse('Staged', { includeSingleWord: false }), false)
  assert.equal(isTranslatableProse('[[canon:full_access]]'), false)
  assert.equal(isTranslatableProse('{{count}} {{label}}'), false)
  assert.equal(isTranslatableProse('Use [[canon:full_access]] now'), true)
  assert.equal(isTranslatableProse(42), false)
})

test('baseline comparison flags regressions and unknown locales', () => {
  const report = { de: { untranslated: 10 }, fr: { untranslated: 5 }, xx: { untranslated: 1 } }
  const regressions = compareWithBaseline(report, { de: 9, fr: 5 })
  assert.deepEqual(regressions.map((entry) => entry.locale).sort(), ['de', 'xx'])
})

test('all shipped locales require exact reviewed exceptions with no count allowances', async () => {
  const { default: baseline } = await import('../../config/i18n-untranslated-baseline.json', { with: { type: 'json' } })
  const { default: allowlist } = await import('../../config/i18n-identical-allowlist.json', { with: { type: 'json' } })
  assert.deepEqual(baseline, {})
  assert.deepEqual(Object.keys(allowlist).sort(), Object.keys(collectUntranslatedEntries()).sort())
  assert.deepEqual(compareWithAllowlist(collectUntranslatedEntries(), allowlist), [])
  const debt = Object.fromEntries(Object.entries(collectUntranslatedEntries({ includeSingleWord: false }))
    .filter(([locale]) => !Object.hasOwn(allowlist, locale)))
  const regressions = compareWithBaseline(debt, baseline)
  assert.deepEqual(regressions, [])
})

test('reviewed technical identity cannot excuse another copied label or changed source wording', () => {
  const reviewed = { de: { 'core:brand': { value: 'ADDOM', reason: 'Product name.' } } }
  const correct = { de: { entries: ['core:brand'], values: { 'core:brand': 'ADDOM' } } }
  assert.deepEqual(compareWithAllowlist(correct, reviewed), [])
  const newLabel = { de: { entries: ['core:brand', 'core:save'], values: { 'core:brand': 'ADDOM', 'core:save': 'Save' } } }
  assert.deepEqual(compareWithAllowlist(newLabel, reviewed), [{ locale: 'de', entry: 'core:save', type: 'untranslated' }])
  const changedValue = { de: { entries: ['core:brand'], values: { 'core:brand': 'Save instructions' } } }
  assert.deepEqual(compareWithAllowlist(changedValue, reviewed), [{ locale: 'de', entry: 'core:brand', type: 'untranslated' }])
})

test('strict exceptions need review reasons and removed identities leave detectable stale entries', () => {
  const report = { de: { entries: ['core:brand'], values: { 'core:brand': 'ADDOM' } } }
  assert.deepEqual(compareWithAllowlist(report, { de: { 'core:brand': { value: 'ADDOM' } } }), [
    { locale: 'de', entry: 'core:brand', type: 'untranslated' },
  ])
  assert.deepEqual(compareWithAllowlist({ de: { entries: [], values: {} } }, {
    de: { 'core:brand': { value: 'ADDOM', reason: 'Product name.' } },
  }), [{ locale: 'de', entry: 'core:brand', type: 'stale_exception' }])
})
