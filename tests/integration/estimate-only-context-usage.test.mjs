import test from 'node:test'
import assert from 'node:assert/strict'
import { mapProviderContextUsage } from '../../src/main/chat/context-usage-provider-mapping.mjs'
import { normalizeContextUsagePayload } from '../../src/renderer/store/chat/usage-normalizers.mjs'

test('estimate-only payloads preserve null provider values across repeated renderer normalization', () => {
  for (const providerId of ['deepseek', 'lmstudio', 'ollama', 'openrouter']) {
    const mapped = mapProviderContextUsage({ providerId, promptOccupancyEstimateTokens: 14756 })
    const first = normalizeContextUsagePayload({ ...mapped, providerId, modelLimit: 1000000 })
    const second = normalizeContextUsagePayload(first)
    assert.equal(second.providerOccupancyTokens, null, providerId)
    assert.equal(second.contextOccupancyTokens, 14756, providerId)
    assert.equal(second.occupancySource, 'estimated_history', providerId)
  }
})

test('DeepSeek uses reported input and output while retaining cache breakdown and the estimate', () => {
  const mapped = mapProviderContextUsage({
    providerId: 'deepseek',
    promptOccupancyEstimateTokens: 14756,
    usage: { inputTokens: 17062, outputTokens: 300, totalTokens: 17362, inputTokenDetails: { cacheReadTokens: 1000 } },
  })
  const rendered = normalizeContextUsagePayload({ ...mapped, modelLimit: 1000000 })
  assert.equal(rendered.contextOccupancyTokens, 17362)
  assert.equal(rendered.providerCachedReadTokens, 1000)
  assert.equal(rendered.estimatedOccupancyTokens, 14756)
  assert.equal(rendered.occupancySource, 'provider_last_request')
})

test('an explicitly verified zero is a valid empty provider context', () => {
  const result = normalizeContextUsagePayload({
    providerOccupancyTokens: 0,
    estimatedOccupancyTokens: 100,
    occupancySource: 'provider_thread_context',
  })
  assert.equal(result.contextOccupancyTokens, 0)
  assert.equal(result.providerOccupancyTokens, 0)
})

test('the usage normalizer keeps the dispatch breakdown of a full request only', () => {
  const breakdown = { fixedTokens: 12881, summaryTokens: 2100, historyTokens: 766 }
  const full = normalizeContextUsagePayload({ threadId: 't', dispatchEnvelope: { scope: 'full_request', breakdown } })
  assert.deepEqual(full.contextBreakdown, breakdown)
  assert.equal(normalizeContextUsagePayload({ threadId: 't', dispatchEnvelope: { scope: 'provider_owned', breakdown } }).contextBreakdown, null)
  assert.equal(normalizeContextUsagePayload({ threadId: 't' }).contextBreakdown, null)
  assert.equal(normalizeContextUsagePayload({ threadId: 't', dispatchEnvelope: { scope: 'full_request', breakdown: { fixedTokens: 5 } } }).contextBreakdown, null)
})

test('the meter splits the estimate right after a compaction by the compaction breakdown', async () => {
  const { buildCompactionUsageRefreshPayload } = await import('../../src/main/chat/chat-compaction-usage-refresh.mjs')
  const { buildContextMeterViewModel } = await import('../../src/renderer/components/chat/context-meter-view-model.mjs')
  const after = { fixedTokens: 14786, summaryTokens: 2367, historyTokens: 8732 }
  const refresh = (estimatedAfterBreakdown) => normalizeContextUsagePayload(buildCompactionUsageRefreshPayload({
    threadId: 't', turnId: 'u', usage: {}, modelLimit: 1000000, estimatedAfterTokens: 25885, estimatedAfterBreakdown,
    strategy: 'local_summary', scope: 'partial_reduce', compactionSource: 'local', status: 'applied',
  }))
  const usage = refresh(after)
  assert.deepEqual(usage.contextBreakdown, after)
  assert.deepEqual(buildContextMeterViewModel({ usage }).breakdownRows.map((row) => [row.key, row.tokens]),
    [['fixed', 14786], ['summary', 2367], ['conversation', 8732]])
  assert.equal(refresh(null).contextBreakdown, null)
  assert.equal(refresh({ fixedTokens: 5 }).contextBreakdown, null)
  // A provider-measured payload without a dispatch envelope never borrows a compaction split.
  assert.equal(normalizeContextUsagePayload({ threadId: 't', compactionBreakdown: after, occupancySource: 'provider_last_request' }).contextBreakdown, null)
})
