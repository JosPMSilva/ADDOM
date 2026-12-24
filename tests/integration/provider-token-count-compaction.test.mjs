import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resetProviderCountCooldownsForTests } from '../../src/main/api-clients/provider-token-count.mjs'
import { resetProviderCountCacheForTests, createProviderCountConfirmer } from '../../src/main/chat/context-provider-count.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-provider-count-compaction-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { applyCompactionIfNeeded } = await import('../../src/main/chat/chat-compaction-events.mjs')
const { fixtureResponse, summaryFixtureOptions } = await import('./context-summary-fixture.mjs')
const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { measurePendingDispatch } = await import('../../src/main/chat/context-count-layers.mjs')

// Every provider count goes to a mock transport with a dummy key; the real
// network is replaced so a stray call fails the test instead of leaving.
const realFetch = globalThis.fetch
let strayCalls = 0
test.beforeEach(() => {
  strayCalls = 0
  globalThis.fetch = async () => { strayCalls += 1; throw new Error('network blocked in test') }
  resetProviderCountCooldownsForTests()
  resetProviderCountCacheForTests()
})
test.afterEach(() => {
  assert.equal(strayCalls, 0, 'nothing reached the network')
  globalThis.fetch = realFetch
})
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

// Anthropic API compaction off for most cases here; the context-managed route
// has its own test below.
const anthropicLocal = { anthropic: {} }
const route = { providerId: 'anthropic', model: 'claude-sonnet-4-6', authMethod: 'api_key', apiKey: 'test-key', providerRuntimeSettings: anthropicLocal }
const openaiRoute = { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key', apiKey: 'test-key', providerRuntimeSettings: null }
const prose = 'The reviewer documented architectural considerations, implementation tradeoffs and verification. '

function counter(respond) {
  const calls = []
  return { calls, fetchImpl: async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) })
    return respond(calls.length, calls.at(-1))
  } }
}
const counted = tokens => new Response(JSON.stringify({ input_tokens: tokens }), { status: 200 })

function recordedThread(name) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: prose.repeat(120) })
  }
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'Next request' })
  const sources = () => contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  const run = options => compactHistoryForContextWindow(sources(), { ...summaryFixtureOptions, ...route, threadId,
    activeTurnId: 'current', modelLimit: 1000000, countAnchor: null,
    summarizer: async (_p, _k, messages) => fixtureResponse(messages), ...options })
  return { threadId, run, sources }
}
// The layered count of the envelope, with no trigger in reach and no provider count.
const layeredBefore = async f => (await f.run({ compactionTriggerTokens: 900000 })).estimatedBeforeTokens

test('near the trigger the provider count decides, and the committed after is the provider count', async () => {
  const f = recordedThread('near-trigger')
  const estimate = await layeredBefore(f)
  const trigger = Math.ceil(estimate / 0.95)
  const t = counter(n => counted(n === 1 ? trigger + 500 : 1234))
  const result = await f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(result.compacted, true, result.reason)
  assert.equal(t.calls.length, 2, 'one before and one after count')
  assert.ok(t.calls.every(call => call.url.endsWith('/messages/count_tokens')))
  assert.equal(result.estimatedBeforeTokens, trigger + 500)
  assert.equal(result.beforeCountSource, 'provider_count')
  assert.equal(result.estimateBeforeTokens, countContextEnvelope(f.sources(), {}, route), 'the gates stay on the plain estimate')
  assert.equal(result.estimatedAfterTokens, 1234)
  assert.equal(result.afterCountSource, 'provider_count')
  const payload = result.checkpointPayload
  assert.equal(payload.preparedCounts.operationId, result.checkpointId)
  assert.equal(payload.preparedCounts.before.tokens, trigger + 500)
  assert.equal(payload.preparedCounts.after.tokens, 1234)
  assert.equal(payload.preparedCounts.before.exactness, 'provider_estimate')
  assert.match(payload.preparedCounts.before.envelopeHash, /^[a-f0-9]{64}$/)
  assert.match(payload.preparedCounts.after.envelopeHash, /^[a-f0-9]{64}$/)
  assert.notEqual(payload.preparedCounts.before.envelopeHash, payload.preparedCounts.after.envelopeHash)
  assert.equal(payload.estimatedBeforeTokens, trigger + 500)
  assert.equal(payload.estimatedAfterTokens, 1234)
  assert.equal(payload.afterCountSource, 'provider_count')
  assert.deepEqual(payload.providerCount.before, { method: 'anthropic_count_tokens', exactness: 'provider_estimate',
    envelopeHash: payload.preparedCounts.before.envelopeHash,
    latencyMs: payload.providerCount.before.latencyMs, tokens: trigger + 500, layeredTokens: estimate, layeredCountSource: 'estimate' })
  assert.equal(payload.preparedCounts.before.countedEnvelopeHash, payload.preparedCounts.before.envelopeHash)
  assert.equal(payload.preparedCounts.after.countedEnvelopeHash, payload.preparedCounts.after.envelopeHash)
  assert.equal(payload.providerCount.after.tokens, 1234)
  // The layered after count the provider count replaced is the after estimate on the before count's measured scale.
  assert.equal(payload.providerCount.after.layeredTokens, Math.round(measurePendingDispatch(result.history, {}, { ...route, threadId: f.threadId }).inputTokens
    * (trigger + 500) / estimate), 'both counts are recorded')
  assert.equal(payload.tokens.before, result.estimateBeforeTokens, 'the stored progress stays on the estimate scale')
  assert.deepEqual(result.providerCount, payload.providerCount)
  // The next round restores the checkpoint: the same envelope the after count
  // measured, so that count decides without another call.
  const restoredEstimate = await layeredBefore(f)
  const next = counter(() => counted(1))
  const restored = await f.run({ compactionTriggerTokens: Math.ceil(restoredEstimate / 0.95), providerCount: { fetchImpl: next.fetchImpl } })
  assert.equal(restored.status, 'restored', restored.reason)
  assert.equal(restored.estimatedBeforeTokens, 1234)
  assert.equal(restored.beforeCountSource, 'provider_count')
  assert.equal(restored.providerCount.before.cached, true)
  assert.equal(next.calls.length, 0)
})

test('a provider count under the trigger keeps the context, and an unchanged envelope reuses it', async () => {
  const f = recordedThread('under-trigger')
  const estimate = await layeredBefore(f)
  const trigger = Math.floor(estimate * 0.98)
  const t = counter(() => counted(trigger - 100))
  const first = await f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(first.compacted, false)
  assert.equal(first.status, 'retained')
  assert.equal(first.estimatedBeforeTokens, trigger - 100)
  assert.equal(first.beforeCountSource, 'provider_count')
  const second = await f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(second.compacted, false)
  assert.equal(second.providerCount.before.cached, true)
  assert.equal(t.calls.length, 1, 'the same envelope is counted once')
})

test('rounds that stay in the band project the last provider count and make one call until it reaches the trigger', async () => {
  const f = recordedThread('band-rounds')
  const estimate = await layeredBefore(f)
  const trigger = Math.ceil(estimate / 0.95)
  const t = counter(n => counted(n === 1 ? trigger - 3000 : trigger - 100))
  const run = () => f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: t.fetchImpl } })
  const first = await run()
  assert.equal(first.status, 'retained')
  assert.equal(first.estimatedBeforeTokens, trigger - 3000)
  const base = first.providerCount.before
  for (let n = 0; n < 4; n++) {
    appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: `Also check step ${n}.` })
    const round = await run()
    assert.equal(round.status, 'retained', round.reason)
    assert.equal(round.beforeCountSource, 'provider_count')
    const before = round.providerCount.before
    assert.equal(before.projected, true)
    assert.equal(before.exactness, 'projected')
    assert.equal(before.baseTokens, trigger - 3000)
    assert.ok(before.deltaTokens > 0)
    // The layered count ran low at the base by this ratio, so its growth is scaled by it.
    const ratio = Math.max(1, (trigger - 3000) / base.layeredTokens)
    assert.equal(before.tokens, trigger - 3000 + Math.ceil((before.layeredTokens - base.layeredTokens) * ratio), 'the base plus the scaled growth of the layered count')
  }
  assert.equal(t.calls.length, 1, 'four rounds in the band make no further call')
  // Growth that brings the projection to the trigger counts again.
  appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: prose.repeat(300) })
  const reached = await run()
  assert.equal(t.calls.length, 2)
  assert.equal(reached.providerCount.before.projected, undefined)
  assert.equal(reached.estimatedBeforeTokens, trigger - 100)
  assert.equal(reached.status, 'retained', reached.reason)
})

test('far from the trigger, or without the caller asking, nothing is counted', async () => {
  const f = recordedThread('far')
  const estimate = await layeredBefore(f)
  const t = counter(() => counted(1))
  const far = await f.run({ compactionTriggerTokens: estimate * 3, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(far.beforeCountSource, 'estimate')
  assert.equal(far.providerCount, undefined)
  const unasked = await f.run({ compactionTriggerTokens: Math.ceil(estimate / 0.95) })
  assert.equal(unasked.beforeCountSource, 'estimate')
  const account = await f.run({ compactionTriggerTokens: Math.ceil(estimate / 0.95), authMethod: 'account',
    providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(account.beforeCountSource, 'estimate', 'a provider-held thread is not counted')
  assert.equal(t.calls.length, 0)
  const off = await f.run({ compactionTriggerTokens: Math.ceil(estimate / 0.95), providerCount: {} })
  assert.equal(off.beforeCountSource, 'estimate', 'the default transport is off outside the app')
})

test('a failed, slow or rate-limited count falls back to the layered count and records why', async () => {
  const f = recordedThread('fallback')
  const estimate = await layeredBefore(f)
  const trigger = Math.ceil(estimate / 0.95)
  const failed = await f.run({ compactionTriggerTokens: trigger,
    providerCount: { fetchImpl: async () => new Response('{}', { status: 500 }) } })
  assert.equal(failed.compacted, false)
  assert.equal(failed.estimatedBeforeTokens, estimate)
  assert.equal(failed.beforeCountSource, 'estimate')
  assert.deepEqual(failed.providerCountUnavailable, { before: 'http_500' })
  const startedAt = Date.now()
  const slow = await f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: () => new Promise(() => {}), timeoutMs: 30 } })
  assert.deepEqual(slow.providerCountUnavailable, { before: 'timeout' })
  assert.ok(Date.now() - startedAt < 5000)
  const limited = counter(() => new Response('{}', { status: 429, headers: { 'retry-after': '60' } }))
  const first = await f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: limited.fetchImpl } })
  const second = await f.run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: limited.fetchImpl } })
  assert.deepEqual([first.providerCountUnavailable.before, second.providerCountUnavailable.before], ['http_429', 'cooldown'])
  assert.equal(limited.calls.length, 1)
})

test('an after count of an envelope the commit does not assemble is not used', async () => {
  const f = recordedThread('stale-after')
  const t = counter(n => {
    // Steering arrives between the after count and the commit.
    if (n === 2) appendEvent(f.threadId, { kind: 'user_message', role: 'user', turnId: 'current', content: 'Also check the tests.' })
    return counted(n === 1 ? 50000 : 777)
  })
  const result = await f.run({ force: true, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(result.compacted, true, result.reason)
  assert.equal(t.calls.length, 2)
  assert.equal(result.beforeCountSource, 'provider_count', 'a manual job counts before regardless of the trigger')
  assert.equal(result.checkpointPayload.providerCount.before.tokens, 50000)
  assert.equal(result.checkpointPayload.providerCount.after, undefined)
  assert.notEqual(result.checkpointPayload.estimatedAfterTokens, 777)
  assert.notEqual(result.afterCountSource, 'provider_count')
  // The provider count before keeps its estimate, so the after count falls back to its measured scale.
  assert.equal(result.afterCountSource, 'anchored')
  assert.equal(result.afterCountAnchor.match, 'compaction_scale')
  assert.equal(result.afterCountAnchor.providerTokens, 50000)
  assert.equal(result.estimatedAfterTokens, Math.round(result.afterCountAnchor.estimateTokens * 50000 / result.afterCountAnchor.measuredEstimateTokens))
})

test('local compaction (OpenAI): the provider count decides and the notice carries both counts', async () => {
  const history = [{ role: 'system', content: 'Fixed host instruction.' }]
  for (let n = 0; n < 10; n++) history.push({ role: 'user', content: `Request ${n}` }, { role: 'assistant', content: prose.repeat(120) })
  history.push({ role: 'user', content: 'Next request' })
  const run = options => compactHistoryForContextWindow(history, { ...summaryFixtureOptions, ...openaiRoute, threadId: '',
    modelLimit: 1000000, countAnchor: null,
    summarizer: async (_p, _k, messages) => fixtureResponse(messages), ...options })
  const estimate = (await run({ compactionTriggerTokens: 900000 })).estimatedBeforeTokens
  const trigger = Math.ceil(estimate / 0.95)
  const t = counter(n => new Response(JSON.stringify({ object: 'response.input_tokens', input_tokens: n === 1 ? trigger + 10 : 2222 })))
  const result = await run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(result.compacted, true, result.reason)
  assert.equal(result.estimatedBeforeTokens, trigger + 10)
  assert.equal(result.estimatedAfterTokens, 2222)
  assert.deepEqual([result.beforeCountSource, result.afterCountSource], ['provider_count', 'provider_count'])
  assert.equal(result.providerCount.before.layeredTokens, estimate)
  assert.equal(result.providerCount.before.exactness, 'exact')
  assert.ok(t.calls.every(call => call.url.endsWith('/responses/input_tokens')))
  assert.equal(result.estimateBeforeTokens, estimate)
  const sent = []
  applyCompactionIfNeeded({ compaction: result, preparedHistory: result.history, history: [...history], modelContext: { limitTokens: 1000000 },
    send: (channel, payload) => sent.push({ channel, payload }), threadId: 'thread-local', turnId: 'turn-local' })
  const notice = sent.find(row => row.channel === 'chat:context-compacted')?.payload
  assert.deepEqual(notice.providerCount, result.providerCount)
  assert.equal(notice.afterCountSource, 'provider_count')
  const usage = sent.find(row => row.channel === 'chat:usage')?.payload
  assert.equal(usage.occupancyConfidence, 'provider_mapped', 'an exact count of the same request maps')
})

test('local compaction: a provider count before and a failed count after keep the after on the measured scale', async () => {
  const history = [{ role: 'system', content: 'Fixed host instruction.' }]
  for (let n = 0; n < 10; n++) history.push({ role: 'user', content: `Request ${n}` }, { role: 'assistant', content: prose.repeat(120) })
  history.push({ role: 'user', content: 'Next request' })
  const run = options => compactHistoryForContextWindow(history, { ...summaryFixtureOptions, ...openaiRoute, threadId: '',
    modelLimit: 1000000, countAnchor: null, summarizer: async (_p, _k, messages) => fixtureResponse(messages), ...options })
  const estimate = (await run({ compactionTriggerTokens: 900000 })).estimatedBeforeTokens
  const trigger = Math.ceil(estimate / 0.95)
  const measured = Math.round(estimate * 0.8)
  const t = counter(n => n === 1 ? new Response(JSON.stringify({ object: 'response.input_tokens', input_tokens: Math.max(measured, trigger) }))
    : new Response('{}', { status: 500 }))
  const result = await run({ compactionTriggerTokens: trigger, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal(result.compacted, true, result.reason)
  assert.equal(result.beforeCountSource, 'provider_count')
  assert.equal(result.afterCountSource, 'anchored', 'not the raw estimate')
  assert.equal(result.estimatedAfterTokens, Math.round(result.estimateAfterTokens * result.estimatedBeforeTokens / result.estimateBeforeTokens))
  assert.ok(result.estimatedAfterTokens < result.estimatedBeforeTokens)
})

test('the scaled after count needs a measured before and an after estimate', async () => {
  const { afterOnMeasuredScale } = await import('../../src/main/chat/context-count-layers.mjs')
  const after = { tokens: 500, countSource: 'estimate', estimateTokens: 500 }
  assert.equal(afterOnMeasuredScale({ tokens: 900, countSource: 'estimate', estimateTokens: 1000 }, after), after, 'an estimated before scales nothing')
  assert.equal(afterOnMeasuredScale({ tokens: 900, countSource: 'provider_count' }, after), after, 'a before without its estimate scales nothing')
  const empty = { tokens: 0, countSource: 'estimate', estimateTokens: 0 }
  assert.equal(afterOnMeasuredScale({ tokens: 900, countSource: 'anchored', estimateTokens: 1000 }, empty), empty, 'an empty envelope stays 0, not 1')
  assert.equal(afterOnMeasuredScale({ tokens: 900, countSource: 'provider_count', estimateTokens: 1000 }, after).tokens, 450)
})

test('changed transport policy invalidates a cached provider count before another exactness claim', async () => {
  const f = recordedThread('transport-policy')
  const estimate = await layeredBefore({ run: options => f.run({ ...openaiRoute, ...options }) })
  const trigger = Math.ceil(estimate / 0.95)
  const t = counter(() => counted(trigger - 1000))
  const run = (transportMode, websocketWarmupEnabled = false) => f.run({ ...openaiRoute, compactionTriggerTokens: trigger,
    providerRuntimeSettings: { openai: { transportMode, websocketWarmupEnabled } }, providerCount: { fetchImpl: t.fetchImpl } })
  assert.equal((await run('responses_websocket_experimental')).beforeCountSource, 'provider_count')
  assert.equal((await run('responses_websocket_experimental')).providerCount.before.cached, true)
  const changed = await run('responses_stream')
  assert.equal(changed.providerCount.before.cached, undefined)
  assert.equal(t.calls.length, 2, 'the changed dispatch policy must be captured and counted again')
  const warmup = await run('responses_websocket_experimental', true)
  assert.equal(warmup.providerCount.before.cached, undefined)
  assert.equal(t.calls.length, 3, 'warmup policy is revalidated; this multi-message history still uses a full request')
})

test('an eligible warmup chain cannot reuse an exact count cached with warmup off', async () => {
  const t = counter(() => counted(100)), messages = [{ role: 'system', content: 'Fixed host instructions.' }, { role: 'user', content: 'New input.' }]
  const make = websocketWarmupEnabled => createProviderCountConfirmer({ ...openaiRoute, force: true,
    providerRuntimeSettings: { transportMode: 'responses_websocket_experimental', websocketWarmupEnabled },
    providerCount: { fetchImpl: t.fetchImpl } })
  const count = { tokens: 1000, countSource: 'estimate' }
  assert.equal((await make(false)(messages, count)).countSource, 'provider_count')
  const changed = await make(true)(messages, count)
  assert.equal(changed.countSource, 'estimate')
  assert.equal(changed.providerCountUnavailable, 'capture_failed')
  assert.equal(t.calls.length, 1)
})
