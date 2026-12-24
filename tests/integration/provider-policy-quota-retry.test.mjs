import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getProviderRetryAfterSeconds,
  isLocalInvalidPromptError,
  isProviderQuotaExceededError,
  isRetryableProviderError,
} from '../../src/main/api-clients/provider-policy.mjs'

test('quota exhaustion errors are detected and treated as non-retryable', () => {
  const err = new Error('You exceeded your current quota. Please retry in 22.997s.')
  err.statusCode = 429
  err.responseBody = JSON.stringify({
    error: {
      status: 'RESOURCE_EXHAUSTED',
      message: 'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests',
      details: [
        { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '22s' },
      ],
    },
  })

  assert.equal(isProviderQuotaExceededError(err), true)
  assert.equal(isRetryableProviderError(err), false)
  assert.equal(getProviderRetryAfterSeconds(err), 23)
})

test('transient 429 rate-limit errors remain retryable', () => {
  const err = new Error('Rate limit exceeded. Please retry later.')
  err.statusCode = 429
  assert.equal(isProviderQuotaExceededError(err), false)
  assert.equal(isRetryableProviderError(err), true)
})

// A 503 "try again later" and a stream `server_error` must not end a long turn.
test('passing plan errors reconnect after the server delay; lasting ones stop the turn', async () => {
  const { createOpenAIPlanResponseError } = await import('../../src/main/openai-plan/openai-plan-errors.mjs')
  const body = code => JSON.stringify({ error: { code, message: 'The ChatGPT user is temporarily unavailable. Please try again later.' } })
  const passing = createOpenAIPlanResponseError({ status: 503, bodyText: body('subscription_sharing_user_unavailable'), retryAfter: '30' })
  assert.equal(isRetryableProviderError(passing), true)
  assert.equal(getProviderRetryAfterSeconds(passing), 30)
  assert.equal(isRetryableProviderError(createOpenAIPlanResponseError({ status: 503, bodyText: body('subscription_sharing_usage_unavailable') })), true)
  for (const code of ['subscription_sharing_usage_limit_exceeded', 'subscription_sharing_user_not_eligible', 'subscription_sharing_invalid_user']) {
    assert.equal(isRetryableProviderError(createOpenAIPlanResponseError({ status: 429, bodyText: body(code) })), false, code)
  }
})

test('an error event inside a stream reconnects when OpenAI documents its code as passing', () => {
  const streamError = (code, message = 'An error occurred while processing your request.') => Object.assign(new Error(message), { code, providerId: 'openai' })
  for (const code of ['server_error', 'internal_error', 'server_is_overloaded', 'slow_down']) assert.equal(isRetryableProviderError(streamError(code)), true, code)
  assert.equal(isRetryableProviderError(streamError('insufficient_quota', 'You exceeded your current quota.')), false)
  assert.equal(isRetryableProviderError(streamError('invalid_prompt', 'Invalid prompt.')), false)
})

test('local prompt validation errors never retry even when embedded conversation text names timeout or rate limit', () => {
  const sdkError = new Error('Invalid prompt: schema mismatch\n{"messages":[{"role":"user","content":"Check timeout, network, rate limit, and status 503 handling"}]}')
  sdkError.name = 'AI_InvalidPromptError'
  assert.equal(isLocalInvalidPromptError(sdkError), true)
  assert.equal(isRetryableProviderError(sdkError), false)

  const wrapped = Object.assign(new Error('Request failed before send'), { cause: sdkError })
  assert.equal(isLocalInvalidPromptError(wrapped), true)
  assert.equal(isRetryableProviderError(wrapped), false)

  // Any other multi-line local error whose body embeds conversation text also avoids false retries,
  // while genuine short transport messages still retry.
  const genericLocal = new Error('Local serialization failed for payload\nUser wrote: timeout and rate limit on status 502')
  assert.equal(isRetryableProviderError(genericLocal), false)
  assert.equal(isRetryableProviderError(new Error('Request timed out while reading stream')), true)
  assert.equal(isRetryableProviderError(new Error('network connection reset')), true)
})
