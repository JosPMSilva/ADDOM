import test from 'node:test'
import assert from 'node:assert/strict'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { createRendererTranslator, RENDERER_I18N_RESOURCES } from '../../src/renderer/i18n/index.mjs'

test('closed connection failure retains partial text and localized identity after reload', () => {
  const persisted = [], sent = []
  const error = Object.assign(new Error('terminated'), { partialAssistantText: 'An unfinished answer.' })
  emitStreamFailure({ outerErr: error, providerId: 'lmstudio', model: 'fixture',
    persistTimelineEvent: (kind, payload) => persisted.push({ kind, ...payload }),
    send: (channel, payload) => sent.push({ channel, payload }),
  })
  assert.equal(persisted[0].meta.providerErrorCode, 'connection_closed')
  assert.equal(sent[0].payload.providerErrorCode, 'connection_closed')
  const { messages } = mapTimelineFromPersistedEvents([{ ...persisted[0], eventId: 1, turnId: 'turn', createdAt: 1 }])
  assert.equal(messages[0].providerErrorCode, 'connection_closed')
  assert.equal(messages[0].partialAssistantText, 'An unfinished answer.')
  for (const locale of Object.keys(RENDERER_I18N_RESOURCES)) {
    const text = createRendererTranslator({ locale })('core:contextSafety.connectionClosed')
    assert.doesNotMatch(text, /core:|\{\{|terminated/)
    if (!['en', 'en-XA'].includes(locale)) assert.notEqual(text, createRendererTranslator({ locale: 'en' })('core:contextSafety.connectionClosed'))
  }
  let canonicalFailure
  emitStreamFailure({ outerErr: error, commitFailureTurn: (payload) => { canonicalFailure = payload } })
  assert.equal(canonicalFailure.errorMeta.providerErrorCode, 'connection_closed')
  assert.equal(canonicalFailure.errorPayload.partialAssistantText, 'An unfinished answer.')
})

test('a socket cause does not replace an explicit authentication or rate failure card', () => {
  for (const message of ['Invalid API key', 'Rate limit exceeded']) {
    let card
    emitStreamFailure({ outerErr: new Error(message, { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) }),
      commitFailureTurn: (payload) => { card = payload },
    })
    assert.equal(card.errorMeta.providerErrorCode, undefined)
    assert.match(card.message, /Authentication failed|Quota or rate limit reached/)
  }
})

test('technical details show the raw error chain and codes, not the card headline', () => {
  const socket = Object.assign(new Error('other side closed'), { name: 'SocketError', code: 'UND_ERR_SOCKET' })
  const apiError = Object.assign(new Error('Cannot connect to API: fetch failed', { cause: new TypeError('fetch failed', { cause: socket }) }), {
    name: 'AI_APICallError', isRetryable: true,
  })
  let card
  emitStreamFailure({ outerErr: apiError, providerId: 'openai', model: 'gpt-6-luna', commitFailureTurn: (payload) => { card = payload } })
  const details = card.errorMeta.technicalDetails
  assert.equal(card.errorMeta.providerErrorCode, 'connection_closed')
  assert.match(details, /^Route: openai \/ gpt-6-luna$/m)
  assert.match(details, /^Error: AI_APICallError: Cannot connect to API: fetch failed$/m)
  assert.match(details, /^Caused by: TypeError: fetch failed$/m)
  assert.match(details, /^Caused by: SocketError: other side closed$/m)
  assert.match(details, /^Codes: UND_ERR_SOCKET$/m)
  assert.ok(!details.includes('closed before the reply finished'), 'the details do not repeat the headline')
  const { messages } = mapTimelineFromPersistedEvents([{ kind: 'chat_error', role: 'system', content: `Error: ${card.message}`,
    meta: card.errorMeta, eventId: 1, turnId: 'turn', createdAt: 1 }])
  assert.equal(messages[0].technicalDetails, details)
})

test('technical details carry the HTTP status and the provider request id, with secrets redacted', () => {
  const error = Object.assign(new Error('Bad gateway for key sk-secret-value-123456'), {
    name: 'AI_APICallError', statusCode: 502, responseHeaders: { 'x-request-id': 'req_abc123' } })
  let card
  emitStreamFailure({ outerErr: error, providerId: 'openai', model: 'gpt-6-luna', apiKey: 'sk-secret-value-123456',
    commitFailureTurn: (payload) => { card = payload } })
  assert.match(card.errorMeta.technicalDetails, /^HTTP status: 502$/m)
  assert.match(card.errorMeta.technicalDetails, /^Request id: req_abc123$/m)
  assert.doesNotMatch(card.errorMeta.technicalDetails, /sk-secret-value-123456/)
})
