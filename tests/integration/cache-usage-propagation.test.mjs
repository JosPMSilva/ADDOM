import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeUsage as normalizeProviderUsage } from '../../src/main/api-clients/ai-provider-stream-utils.mjs'
import { updateThreadSpend } from '../../src/common/chat/thread-spend.mjs'
import { buildStandaloneCompactionUsagePayload } from '../../src/main/chat/chat-usage-compaction.mjs'

test('standalone compaction recovers nested raw cache writes without counting aliases twice', () => {
  const base = { inputTokens: 1000, outputTokens: 100, totalTokens: 1100,
    inputTokenDetails: { cacheReadTokens: 800 },
    raw: { prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 600 } } }
  const payload = usage => buildStandaloneCompactionUsagePayload({ threadId: 'thread', turnId: 'turn',
    providerId: 'openrouter', model: 'fixture', usageId: 'usage', usage })
  const normalized = normalizeProviderUsage(base)
  assert.equal(normalized.inputTokenDetails.cacheWriteTokens, 600)
  const recovered = payload(normalized)
  assert.equal(recovered.providerCachedReadTokens, 800)
  assert.equal(recovered.providerCachedWriteTokens, 600)
  assert.equal(recovered.usage.totalTokens, 1100)
  const spend = updateThreadSpend(null, recovered)
  assert.equal(spend.totalTokens, 1100)
  assert.equal(spend.cachedWriteTokens, 600)
  assert.deepEqual(updateThreadSpend(spend, recovered), spend)

  // A normalized count is authoritative; conflicting raw aliases are alternatives, not additions.
  const conflicting = payload({ ...base, inputTokenDetails: { cacheReadTokens: 800, cacheWriteTokens: 150 },
    raw: { cache_write_tokens: 300, prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 600 } } })
  assert.equal(conflicting.providerCachedWriteTokens, 150)
  assert.equal(conflicting.usage.totalTokens, 1100)
  const rawAliases = payload({ ...base, raw: { cache_write_tokens: 300,
    prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 600 } } })
  assert.equal(rawAliases.providerCachedWriteTokens, 600)
  const reportedZero = payload({ ...base, inputTokenDetails: { cacheReadTokens: 800, cacheWriteTokens: 0 } })
  assert.equal(reportedZero.providerCachedWriteTokens, 0)
  const noWrites = payload({ ...base, raw: { prompt_tokens_details: { cached_tokens: 800 } } })
  assert.equal(noWrites.providerCachedWriteTokens, 0)
})

