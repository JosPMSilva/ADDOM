import test from 'node:test'
import assert from 'node:assert/strict'

import { buildCompactionNotice, isManualCompactionActivity, findActiveCompactionWait,
  compactionRateLimitFromFailure, compactionRateLimitRetryText } from '../../src/renderer/components/chat/compaction-notice-model.mjs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

const t = createRendererTranslator({ locale: 'en' })
const applied = (extra = {}) => ({ compactionMilestone: true, compactionResult: {
  status: 'applied', summarizedSteps: 36, estimatedBeforeTokens: 9009, estimatedAfterTokens: 2282, ...extra } })

for (const [skipReason, text] of [
  ['ollama_context_unavailable', 'Context limit unavailable for this model'],
  ['nothing_to_compact', 'There are no older messages to compact yet.'],
  ['no_reduction', 'Compaction would not reduce this context. The existing history was kept.'],
]) test(`skipped notice explains ${skipReason} without counts or summary`, () => {
  const notice = buildCompactionNotice({ compactionResult: { status: 'skipped', skipReason } }, { t })
  assert.deepEqual(notice, { kind: 'skipped', title: text, detail: '', tokens: '', summary: '' })
})

test('a running job draws no notice until it has compacted', () => {
  // A running local job must not draw "Context auto-compacted" under the header's "Compacting
  // context".
  for (const status of ['requested', 'running']) {
    assert.equal(buildCompactionNotice({ compactionResult: { threadId: 't', turnId: 'u', status } }, { t }), null)
  }
  assert.equal(buildCompactionNotice(applied(), { t }).title, 'Context compacted')
})

test('a manual compaction notice states the count, formatted tokens and the committed summary body', () => {
  const wrapped = '<earlier-conversation>\n<conversation-summary>\n- Kept the banner rule.\n</conversation-summary>\n</earlier-conversation>'
  const notice = buildCompactionNotice(applied({ compactionTrigger: 'manual',
    localHistorySummary: { text: wrapped, summaryContext: { summaryText: '- Kept the banner rule.' } } }), { t })
  assert.equal(notice.kind, 'manual')
  assert.equal(notice.title, 'Context compacted')
  assert.equal(notice.detail, '36 steps summarized')
  assert.equal(notice.tokens, '≈9,009 → ≈2,282 tokens')
  assert.equal(notice.estimated, true)
  assert.equal(notice.summary, '- Kept the banner rule.')
})

test('an automatic compaction reads summaryText', () => {
  const notice = buildCompactionNotice(applied({ summarizedSteps: 1, summaryText: 'plain body' }), { t })
  assert.equal(notice.kind, 'automatic')
  assert.equal(notice.detail, '1 step summarized')
  assert.equal(notice.summary, 'plain body')
})

test('a reloaded checkpoint record keeps the manual trigger and tokens and never claims zero messages', () => {
  // Shape of the persisted committed checkpoint event: trigger and tokens, no summarizedSteps.
  const notice = buildCompactionNotice({ compactionMilestone: true, compactionResult: { checkpointId: 'context_x', state: 'committed',
    trigger: 'manual', mode: 'local', summaryText: '## Primary request and intent\nKept.', summaryMethod: 'llm',
    tokens: { before: 21002, triggerEstimate: 21002, input: 4251, limit: 770000 } } }, { t })
  assert.equal(notice.kind, 'manual')
  assert.equal(notice.title, 'Context compacted')
  assert.equal(notice.detail, '')
  assert.equal(notice.tokens, '≈21,002 → ≈4,251 tokens')
  const automatic = buildCompactionNotice({ compactionResult: { state: 'committed', trigger: 'automatic', summaryText: 'x' } }, { t })
  assert.equal(automatic.kind, 'automatic')
})

test('skipped and provider-side compactions have no counts or summary', () => {
  const skipped = buildCompactionNotice({ compactionResult: { status: 'skipped', skipReason: 'no_reduction' } }, { t })
  assert.equal(skipped.kind, 'skipped')
  assert.match(skipped.title, /existing history was kept/)
  const provider = buildCompactionNotice({ compactionMilestone: true, compactionMilestoneTitle: 'Context compacted',
    compactionMilestoneDetail: 'Anthropic server-side compaction | 3 removed' }, { t })
  assert.deepEqual([provider.kind, provider.title, provider.tokens, provider.summary], ['provider', 'Context compacted', 'Anthropic server-side compaction', ''])
  assert.equal(buildCompactionNotice(null, { t }), null)
})

test('a summary in parts reads as labelled parts, without the model-facing lead or tags', () => {
  const summaryText = 'This summary is in parts, oldest first. Later parts…\n\n<part n="1">\nOlder\n</part>\n\n<part n="2">\nNewer\n</part>'
  assert.equal(buildCompactionNotice(applied({ summaryText }), { t }).summary, '**Part 1 of 2**\n\nOlder\n\n---\n\n**Part 2 of 2**\n\nNewer')
  assert.equal(buildCompactionNotice(applied({ summaryText: 'One part' }), { t }).summary, 'One part')
})

test('only a recorded manual trigger marks a manual compaction', () => {
  assert.equal(isManualCompactionActivity(applied({ compactionTrigger: 'manual' })), true)
  assert.equal(isManualCompactionActivity(applied()), false)
})

const wait = (state, retryAt) => ({ eventKind: 'compaction_wait', compactionWait: { version: 1, state, retryAt, jobId: 'j', attempt: 1 } })

test('the wait line shows only an unanswered wait whose retry time is still ahead', () => {
  assert.equal(findActiveCompactionWait([wait('waiting', 61_000)], 1_000).retryAt, 61_000)
  assert.equal(findActiveCompactionWait([wait('waiting', 61_000), wait('resumed', 61_000)], 1_000), null)
  // Stopped or failed during the wait: no "resumed" is written, so the timer expires on its own.
  assert.equal(findActiveCompactionWait([wait('waiting', 61_000)], 61_000), null)
  assert.equal(findActiveCompactionWait([{ eventKind: 'compaction_wait', compactionWait: { state: 'waiting' } }], 0), null)
})

test('a rate-limit compaction stop reads the typed provider failure and names the retry time', () => {
  assert.equal(compactionRateLimitFromFailure({ providerFailure: { category: 'quota' } }), null)
  const limit = compactionRateLimitFromFailure({ providerFailure: { category: 'rate_limit', retryAfterMs: 3_600_000 } }, Date.UTC(2026, 9, 20, 10, 0))
  assert.deepEqual(limit, { kind: 'compaction_rate_limit', retryAt: Date.UTC(2026, 9, 20, 11, 0) })
  assert.match(compactionRateLimitRetryText(limit, { t, now: Date.UTC(2026, 9, 20, 10, 0) }), /^The provider allows a retry at .+\.$/)
  assert.equal(compactionRateLimitRetryText(limit, { t, now: Date.UTC(2026, 9, 20, 12, 0) }), 'The provider wait has passed. Retry now.')
  const unknown = compactionRateLimitFromFailure({ providerFailure: { category: 'rate_limit' } }, 5)
  assert.deepEqual(unknown, { kind: 'compaction_rate_limit' })
  assert.equal(compactionRateLimitRetryText(unknown, { t }), 'Wait a moment, then retry.')
})
