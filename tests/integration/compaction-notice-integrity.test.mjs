import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCompactionNotice } from '../../src/renderer/components/chat/compaction-notice-model.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
const t = createRendererTranslator({ locale: 'en' })
const activity = result => ({ threadId: 'thread', createdAt: 100, compactionResult: {
  checkpointId: 'cp', state: 'committed', createdAt: 100, ...result } })

test('only a hash-correlated exact provider count pair is displayed as exact', () => {
  const pair = { version: 1, operationId: 'cp', estimates: { before: 33000, after: 14000 }, before: { tokens: 30000, countSource: 'provider_count', exactness: 'exact', method: 'counter', envelopeHash: 'before', countedEnvelopeHash: 'before' },
    after: { tokens: 12000, countSource: 'provider_count', exactness: 'exact', method: 'counter', envelopeHash: 'after', countedEnvelopeHash: 'after' } }
  const result = { preparedCounts: pair, estimatedBeforeTokens: 30000, estimatedAfterTokens: 12000 }
  assert.equal(buildCompactionNotice(activity(result), { t }).estimated, false)
  for (const changed of [{ ...pair, operationId: 'other' }, { ...pair, after: { ...pair.after, exactness: 'projected' } },
    { ...pair, after: { ...pair.after, envelopeHash: '' } }, { ...pair, after: { ...pair.after, method: 'other' } },
    { ...pair, after: { ...pair.after, envelopeHash: 'different-request' } },
    { ...pair, before: { ...pair.before, countedEnvelopeHash: undefined } }]) {
    assert.equal(buildCompactionNotice(activity({ ...result, preparedCounts: changed }), { t }).estimated, true)
  }
})

test('mixed measured scales use the paired envelope estimates', () => {
  const result = activity({ estimatedBeforeTokens: 30000, estimatedAfterTokens: 12000, tokens: { before: 33000, input: 14000 },
    beforeCountSource: 'provider_count', afterCountSource: 'calibrated_estimate', providerCount: { before: { exactness: 'exact' } } })
  assert.equal(buildCompactionNotice(result, { t }).tokens, '≈33,000 → ≈14,000 tokens')
  result.compactionResult.preparedCounts = { version: 1, operationId: 'foreign', estimates: { before: 999, after: 1 } }
  assert.equal(buildCompactionNotice(result, { t }).tokens, '≈33,000 → ≈14,000 tokens')
  delete result.compactionResult.tokens
  assert.equal(buildCompactionNotice(result, { t }).tokens, '', 'incomparable legacy measurements have no reduction pair')
})
