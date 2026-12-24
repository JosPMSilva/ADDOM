import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveProviderContextLimitError } from '../../src/main/chat/provider-context-limit-error.mjs'
import { applyProviderReportedContextLimit } from '../../src/main/chat/provider-reported-context-limit.mjs'

test('context overflow uses the context limit and never a requested-token or rate limit number', () => {
  assert.deepEqual(
    resolveProviderContextLimitError(new Error('Maximum context length is 32,768 tokens; you requested 39000')),
    { limitTokens: 32768 },
  )
  assert.deepEqual(
    resolveProviderContextLimitError(new Error('context_length_exceeded; requested 39000; rate limit is 1000')),
    { limitTokens: 0 },
  )
  assert.deepEqual(resolveProviderContextLimitError(new Error('Input too long: context window limit is 8192 tokens')), {
    limitTokens: 8192,
  })
  assert.equal(resolveProviderContextLimitError(new Error('Rate limit is 1000 tokens per minute')), null)
})

test('reported limits override estimates only for the same provider and model', () => {
  const estimated = { limitTokens: 32000, source: 'estimated', maxOutputTokens: 16000 }
  const events = [
    { meta: { providerId: 'lmstudio', model: 'local', contextLimitError: { limitTokens: 8192 } } },
    { meta: { providerId: 'lmstudio', model: 'other', contextLimitError: { limitTokens: 4096 } } },
  ]
  const resolved = applyProviderReportedContextLimit(estimated, events, { providerId: 'lmstudio', model: 'local' })
  assert.equal(resolved.limitTokens, 8192)
  assert.equal(resolved.maxOutputTokens, 2048)
  assert.equal(resolved.precision, 'exact')
  assert.equal(
    applyProviderReportedContextLimit(estimated, events, { providerId: 'deepseek', model: 'local' }),
    estimated,
  )
})

test('LM Studio loaded-context overflow reports the actual loaded window', () => {
  assert.deepEqual(resolveProviderContextLimitError(new Error('Trying to keep the first 35000 tokens when context overflows. However, the model is loaded with context length of only 32,768 tokens.')), { limitTokens: 32768 })
})

test('a learned limit yields to newer live metadata or a later successful larger input', () => {
  const error = {
    createdAt: 1000,
    meta: { providerId: 'lmstudio', model: 'local', contextLimitError: { limitTokens: 8192 } },
  }
  const selection = { providerId: 'lmstudio', model: 'local' }
  const live = { limitTokens: 32768, source: 'lmstudio_live', precision: 'exact', lastVerified: 2000 }
  assert.equal(applyProviderReportedContextLimit(live, [error], selection), live)
  const estimated = { limitTokens: 32000, source: 'estimated', maxOutputTokens: 16000 }
  const success = { kind: 'chat_usage', meta: { providerId: 'lmstudio', modelId: 'local', providerInputTokens: 12000 } }
  assert.equal(applyProviderReportedContextLimit(estimated, [error, success], selection), estimated)
  assert.equal(applyProviderReportedContextLimit(estimated, [success, error], selection).limitTokens, 8192)
})
