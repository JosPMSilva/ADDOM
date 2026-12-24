import test from 'node:test'
import assert from 'node:assert/strict'

import { isProviderBillingError } from '../../src/main/api-clients/provider-policy.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

test('credit and billing failures are recognised, rate limits are not', () => {
  assert.equal(isProviderBillingError(new Error('Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.')), true)
  assert.equal(isProviderBillingError(Object.assign(new Error('Payment Required'), { status: 402 })), true)
  assert.equal(isProviderBillingError(new Error('insufficient_quota: You exceeded your current quota, please check your plan and billing details.')), true)
  assert.equal(isProviderBillingError(new Error('Insufficient credits. Add more using https://openrouter.ai/settings/credits')), true)
  assert.equal(isProviderBillingError(Object.assign(new Error('Rate limit reached for requests'), { status: 429 })), false)
  assert.equal(isProviderBillingError(new Error('Quota exceeded for quota metric generate_content_free_tier_requests per day per project')), false)
})

test('a billing failure is saved with its code and restored on reload', () => {
  const persisted = []
  emitStreamFailure({
    outerErr: Object.assign(new Error('Your credit balance is too low to access the Anthropic API.'), { status: 400 }),
    providerId: 'anthropic',
    model: 'claude-sonnet-5',
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
  })
  const error = persisted.find((entry) => entry.kind === 'chat_error')
  assert.equal(error.payload.meta.providerErrorCode, 'billing')
  const mapped = mapTimelineFromPersistedEvents([{ eventId: 1, createdAt: 1, kind: 'chat_error', turnId: 't1', content: error.payload.content, meta: error.payload.meta }])
  assert.equal(mapped.messages.find((message) => message.status === 'error')?.providerErrorCode, 'billing')
})

test('a depleted prepaid balance names the provider and keeps its own message', async () => {
  const { formatProviderErrorForUser } = await import('../../src/main/chat/chat-error-hints.mjs')
  const err = new Error('Payment Required')
  err.statusCode = 402
  err.responseBody = JSON.stringify({ error: { code: 402, status: 'RESOURCE_EXHAUSTED',
    message: 'Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.' } })
  assert.equal(isProviderBillingError(err), true)
  const text = formatProviderErrorForUser(err, 'gemini', 'gemini-3.1-flash-lite')
  assert.match(text, /^No credit left for gemini\/gemini-3\.1-flash-lite\. Provider message: Your prepayment credits are depleted/)
  assert.doesNotMatch(text, /rate limit|Reduce prompt size/i)
})

test('a Gemini per-minute limit that mentions billing details stays a rate limit', async () => {
  const { formatProviderErrorForUser } = await import('../../src/main/chat/chat-error-hints.mjs')
  const err = new Error('You exceeded your current quota, please check your plan and billing details.')
  err.statusCode = 429
  err.responseBody = JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED',
    message: 'You exceeded your current quota, please check your plan and billing details.', details: [{ retryDelay: '31s' }] } })
  assert.equal(isProviderBillingError(err), false)
  assert.match(formatProviderErrorForUser(err, 'gemini', 'gemini-4-hydrogen'), /Quota or rate limit reached/)
})
