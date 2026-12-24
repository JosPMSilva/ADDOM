import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveProviderFailureCode } from '../../src/main/chat/provider-failure-code.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { resolveProviderCapabilities } from '../../src/main/api-clients/ai-provider-capability-probes.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'

const error = (fields, message = 'Request failed') => Object.assign(new Error(message), fields)
const code = (providerId, fields, message) => resolveProviderFailureCode(error(fields, message), { providerId })
const body = (value) => JSON.stringify({ error: value })

test('a missing model is recognised by the provider answer, not by its wording', () => {
  assert.equal(code('ollama', { statusCode: 404 }), 'model_unavailable')
  assert.equal(code('anthropic', { statusCode: 404, data: { error: { type: 'not_found_error' } } }), 'model_unavailable')
  assert.equal(code('openai', { statusCode: 404, data: { error: { code: 'model_not_found' } } }), 'model_unavailable')
  assert.equal(code('openai', { statusCode: 404, planErrorCode: 'model_not_found' }), 'model_unavailable')
  assert.equal(code('openai', { statusCode: 404 }), '', 'an OpenAI 404 can be a stored file or response')
  assert.equal(code('lmstudio', { statusCode: 404 }), '')
  assert.equal(code('gemini', {}, 'model not found'), '', 'words alone prove nothing')
})

test('an unreachable server reads differently on this machine and over the network', () => {
  const refused = { cause: error({ code: 'ECONNREFUSED' }) }
  assert.equal(code('ollama', refused), 'local_server_off')
  assert.equal(code('lmstudio', refused), 'local_server_off')
  assert.equal(code('gemini', { cause: error({ code: 'ENOTFOUND' }) }), 'network_unreachable')
})

test('keys, limits, outages and silence each have their own code', () => {
  assert.equal(code('anthropic', { statusCode: 401 }), 'key_rejected')
  assert.equal(code('gemini', { statusCode: 400, responseBody: body({ code: 400, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] }) }), 'key_rejected')
  assert.equal(code('openrouter', { statusCode: 403 }), '', 'a 403 can also be a moderation refusal')
  assert.equal(code('anthropic', { statusCode: 429 }), 'rate_limited')
  assert.equal(code('anthropic', { statusCode: 529 }), 'provider_down')
  assert.equal(code('openai', { data: { error: { code: 'server_is_overloaded' } } }), 'provider_down')
  assert.equal(code('openai', { code: 'provider_stream_stale' }), 'model_silent')
  assert.equal(code('openai', { code: 'provider_stream_interrupted' }), 'connection_closed')
  assert.equal(code('ollama', { statusCode: 500 }), '')
  assert.equal(code('anthropic', { statusCode: 400 }), '')
})

test('the cause is found under the wrappers around it', () => {
  const wrapped = { lastError: error({ statusCode: 503 }) }
  assert.equal(code('mistral', wrapped), 'provider_down')
})

test('the model check keeps the error that stopped it', async () => {
  await assert.rejects(resolveProviderCapabilities({
    providerId: 'ollama', modelId: 'not-installed:latest', failOnProbeError: true, forceRefresh: true,
    probeCapabilities: async () => { throw error({ statusCode: 404 }) },
  }), (failure) => resolveProviderFailureCode(failure, { providerId: 'ollama' }) === 'model_unavailable')
})

test('the cause is sent to the chat and survives a reload', () => {
  const persisted = []
  const sent = []
  emitStreamFailure({
    outerErr: error({ statusCode: 404 }), providerId: 'anthropic', model: 'retired',
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, payload }),
    send: (channel, payload) => sent.push({ channel, payload }),
  })
  assert.equal(sent.find((entry) => entry.channel === 'chat:error').payload.providerErrorCode, 'model_unavailable')
  const { payload } = persisted.find((entry) => entry.kind === 'chat_error')
  const mapped = mapTimelineFromPersistedEvents([{ eventId: 1, createdAt: 1, kind: 'chat_error', turnId: 't1', content: payload.content, meta: payload.meta }])
  assert.equal(mapped.messages.find((message) => message.status === 'error')?.providerErrorCode, 'model_unavailable')
})

test('a turn ADDOM could not save does not blame the model or the key', () => {
  assert.equal(code('openai', { code: 'addom_storage_failed' }), 'addom_storage_failed')
  assert.equal(code('anthropic', { code: 'ERR_SQLITE_ERROR' }), 'addom_storage_failed')
  assert.equal(code('ollama', { cause: error({ code: 'ENOSPC' }) }), 'addom_storage_failed')
})
