import test from 'node:test'
import assert from 'node:assert/strict'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { compactHistoryForContextWindow } from '../../src/main/chat/context-compaction.mjs'
import { buildStandaloneCompactionUsagePayload } from '../../src/main/chat/chat-usage-compaction.mjs'
import { summaryFixtureOptions, fixtureResponse } from './context-summary-fixture.mjs'

test.afterEach(__resetCreateStreamWithToolsForTests)
const usage = { inputTokens: 1000, outputTokens: 200, totalTokens: 1200, reasoningTokens: 100,
  inputTokenDetails: { cacheReadTokens: 400, cacheWriteTokens: 100 } }
const history = Array.from({ length: 26 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Message ${i}: ${'context '.repeat(300)}` }))
const options = { ...summaryFixtureOptions, modelLimit: 1000000, force: true,  providerId: 'openai', model: 'gpt-6-luna', apiKey: 'synthetic-test-key' }

test('completed local-summary calls report their measured bill even when their text is too short to use', async () => {
  const calls = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, _history, options) => {
    assert.ok(options.maxOutputTokens > 0 && options.maxOutputTokens <= 4000)
    assert.equal('maxTokens' in options, false)
    return { text: 'Too short.', usage, providerResponseMeta: { serviceTier: 'priority' } }
  })
  const result = await compactHistoryForContextWindow(history, { ...options, onSummaryUsage: (payload) => calls.push(payload) })
  assert.equal(result.status, 'failed')
  assert.notEqual(result.summaryMethod, 'fallback')
  assert.equal(calls.length, 2, 'the summary call and its one nudge')
  assert.deepEqual(calls[0].usage, usage)
  assert.equal(calls[0].providerId, 'openai')
  assert.equal(calls[0].serviceTier, 'priority')
  assert.ok(calls[0].usageId)
  const payload = buildStandaloneCompactionUsagePayload({ ...calls[0], threadId: 'thread', turnId: 'turn', usageKind: 'compaction_summary' })
  assert.equal(payload.usageKind, 'compaction_summary')
  assert.ok(Math.abs(payload.costUsd - 2 * (500 * .1 + 400 * .01 + 100 * .125 + 200 * .5) / 1e6) < 1e-12)
})

test('the summary call and its nudge are measured separately', async () => {
  const calls = []
  let n = 0
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => ({ ...(n++ ? fixtureResponse(messages) : { text: 'No template.', stopReason: 'stop' }), usage }))
  const result = await compactHistoryForContextWindow(history, { ...options, modelLimit: 20000,
    summaryModelLimits: { inputTokens: 4400, outputTokens: 1000 },
    onSummaryUsage: (payload) => calls.push(payload) })
  assert.equal(result.compacted, true)
  assert.ok(calls.length >= 2)
  assert.notEqual(calls[0].usageId, calls[1].usageId)
})

test('Anthropic summary request usage is reported and priced with its provider identity', async () => {
  const calls = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => ({
    ...fixtureResponse(messages), stopReason: 'end_turn', usage,
    providerResponseMeta: { modelId: 'claude-haiku-5-5' },
  }))
  const result = await compactHistoryForContextWindow(history, {
    ...options, providerId: 'anthropic', model: 'claude-haiku-5-5',
    onSummaryUsage: (payload) => calls.push(payload),
  })
  assert.equal(result.summaryMethod, 'llm')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].providerId, 'anthropic')
  assert.equal(calls[0].model, 'claude-haiku-5-5')
  const payload = buildStandaloneCompactionUsagePayload({ ...calls[0], threadId: 'thread', turnId: 'turn' })
  assert.equal(payload.providerId, 'anthropic')
  assert.ok(payload.costUsd >= 0)
})

test('local summary cancellation propagates and reports no fabricated usage', async () => {
  const controller = new AbortController()
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls += 1
    controller.abort()
    controller.signal.throwIfAborted()
  })
  const measured = []
  await assert.rejects(compactHistoryForContextWindow(history, { ...options, abortSignal: controller.signal,
    onSummaryUsage: (payload) => measured.push(payload) }), { name: 'AbortError' })
  assert.equal(calls, 1)
  assert.equal(measured.length, 0)
})
