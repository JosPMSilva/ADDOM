import test from 'node:test'
import assert from 'node:assert/strict'
import {
  __resetCreateStreamWithToolsForTests,
} from '../../src/main/api-clients/ai-provider.mjs'
import { resolveModelContextLimit } from '../../src/common/api-clients/model-context-limits.mjs'
import { countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
import {
  compactHistoryForContextWindow,
} from '../../src/main/chat/context-compaction.mjs'

test.afterEach(() => {
  __resetCreateStreamWithToolsForTests()
})

test('resolveModelContextLimit returns exact metadata for known registry models', () => {
  const resolved = resolveModelContextLimit('grok', 'grok-4.3')
  assert.equal(resolved.source, 'verified_fallback')
  assert.equal(resolved.provenance, 'verified_fallback')
  assert.equal(resolved.precision, 'verified_fallback')
  assert.ok(Number.isFinite(resolved.limitTokens))
  assert.ok(resolved.limitTokens > 0)
  assert.equal(resolved.limitTokens, 1_000_000)
  assert.equal(resolved.maxOutputTokens, 30_000)
})

test('resolveModelContextLimit treats removed ids as unknown instead of retaining migration metadata', () => {
  for (const [providerId, modelId] of [
    ['gemini', 'gemini-2.0-flash-001'],
    ['grok', 'grok-4-0709'],
  ]) {
    const resolved = resolveModelContextLimit(providerId, modelId)
    assert.equal(resolved.source, 'estimated')
    assert.equal(resolved.provenance, 'estimated')
    assert.equal(resolved.precision, 'estimated')
    assert.equal(resolved.limitTokens, 32_000)
    assert.equal(resolved.maxOutputTokens, null)
    assert.match(String(resolved.note || ''), /unknown custom model/i)
  }
})

test('resolveModelContextLimit falls back to estimated for unknown custom models', () => {
  const resolved = resolveModelContextLimit('openai', 'my-custom-model')
  assert.equal(resolved.source, 'estimated')
  assert.equal(resolved.provenance, 'estimated')
  assert.equal(resolved.precision, 'estimated')
  assert.ok(Number.isFinite(resolved.limitTokens))
  assert.ok(resolved.limitTokens >= 8_000)
})

test('resolveModelContextLimit derives family-prefix estimates from the registry instead of a hand-maintained table', () => {
  const resolved = resolveModelContextLimit('openai', 'gpt-5.4-preview-custom')

  assert.equal(resolved.source, 'openai_input_cap')
  assert.equal(resolved.provenance, 'openai_input_cap')
  assert.equal(resolved.precision, 'estimated')
  // A prefix match still gets OpenAI's input cap plus the model output (openai-input-cap.mjs).
  assert.equal(resolved.limitTokens, 272_000 + 128_000)
  assert.equal(resolved.maxOutputTokens, 128000)
})

test('compactHistoryForContextWindow keeps short history unchanged', async () => {
  const history = [
    { role: 'system', content: 'You are ADDOM' },
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi' },
  ]
  const before = countContextEnvelope(history)
  const compacted = await compactHistoryForContextWindow(history, { modelLimit: 128_000 })
  assert.equal(compacted.compacted, false)
  assert.equal(compacted.estimatedBeforeTokens, before)
  assert.equal(compacted.history.length, history.length)
})

test('a missing summarizer route blocks without rewriting history or applying a fallback', async () => {
  const history = [{ role: 'system', content: 'Runtime' }, ...Array.from({ length: 24 }, (_, n) => ({ role: 'assistant', content: 'result '.repeat(300) + n }))]
  const result = await compactHistoryForContextWindow(history, { modelLimit: 10000, force: true })
  assert.equal(result.status, 'blocked')
  assert.equal(result.reason, 'summary_route_unavailable')
  assert.deepEqual(result.history, history)
  assert.notEqual(result.summaryMethod, 'fallback')
})
