import test from 'node:test'
import assert from 'node:assert/strict'
import { extractProviderErrorDetail, buildRunbookErrorReason } from '../../src/main/chat/chat-error-hints.mjs'
import { emitStreamFailure } from '../../src/main/chat/chat-stream-error-output.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'

test('reflected request credentials are removed from detail, runbook, persisted errors and projections', () => {
  const apiKey = 'DUMMY_REFLECTED_CREDENTIAL'
  const headerKey = 'DUMMY_BEARER_CREDENTIAL'
  const err = Object.assign(new Error(`Invalid credential ${apiKey}; upstream unavailable. Authorization: Bearer ${headerKey}`), {
    statusCode: 401,
    responseBody: JSON.stringify({ error: { message: `Invalid credential ${apiKey}; upstream unavailable.` } }),
  })
  const detail = extractProviderErrorDetail(err, { secrets: [apiKey] })
  const reason = buildRunbookErrorReason({ err, providerDetail: err.message, secrets: [apiKey] })
  const persisted = [], sent = []
  const writer = createCanonicalRootEventWriter({
    threadId: 'fixture-thread', turnId: 'fixture-turn', secrets: [apiKey],
    listRecords: () => [],
    appendMany: (_id, drafts) => {
      persisted.push(...drafts)
      return drafts.map((draft) => ({ inserted: true, event: { canonical: { ...draft, schemaVersion: 1 } } }))
    },
    send: (channel, payload) => sent.push({ channel, payload }),
  })
  emitStreamFailure({ outerErr: err, apiKey, commitFailureTurn: writer.commitFailureTurn })
  // Also guard the persistence boundary against callers supplying raw error fields.
  writer.commitFailureTurn({ message: err.message, reason: err.message, errorMeta: { detail: err.message }, terminalPayload: { reason: err.message } })
  for (const output of [detail, reason, JSON.stringify(persisted), JSON.stringify(sent)]) {
    assert.ok(!output.includes(apiKey), output)
    assert.ok(!output.includes(headerKey), output)
    assert.match(output, /upstream unavailable/)
  }
})

test('legacy failure output sanitizes before projecting and persisting', () => {
  const apiKey = 'DUMMY_LEGACY_CREDENTIAL'
  const outputs = []
  emitStreamFailure({
    outerErr: new Error(`Upstream unavailable: ${apiKey}; Bearer DUMMY_HEADER`), apiKey,
    persistTimelineEvent: (...args) => outputs.push(args),
    send: (...args) => outputs.push(args), sendTurnState: (...args) => outputs.push(args),
  })
  const serialized = JSON.stringify(outputs)
  assert.ok(!serialized.includes(apiKey))
  assert.ok(!serialized.includes('DUMMY_HEADER'))
  assert.match(serialized, /Upstream unavailable/)
})

test('redacting failures preserves numeric context diagnostics', () => {
  let failure
  emitStreamFailure({ outerErr: new Error('maximum context length is 123456'),
    commitFailureTurn: value => { failure = value } })
  assert.equal(failure.errorMeta.contextLimitError.limitTokens, 123456)
})

test('direct canonical failure events redact their timeline and delivery fields', () => {
  const marker = 'DUMMY_DIRECT_CREDENTIAL'
  const writer = createCanonicalRootEventWriter({ secrets: [marker] })
  const draft = writer.buildDraft('chat_error', { content: `Upstream unavailable ${marker}`, meta: { reason: `Bearer ${marker}` },
    delivery: { channel: 'chat:error', payload: { message: marker } } })
  assert.ok(!JSON.stringify(draft).includes(marker))
  assert.match(draft.payload.timeline.content, /Upstream unavailable/)
})

test('a reflected credential crossing the visible error truncation boundary is redacted first', () => {
  const apiKey = 'DUMMY_LONG_REFLECTED_CREDENTIAL'
  const outputs = []
  emitStreamFailure({ outerErr: new Error(`${'x'.repeat(885)} ${apiKey}`), apiKey,
    commitFailureTurn: ({ message, reason, errorMeta }) => outputs.push({ message, reason, errorMeta }) })
  assert.ok(!JSON.stringify(outputs).includes('DUMMY_LONG'))
})

test('failure metadata keeps recovery state, tool history and links while dropping the request key', () => {
  const apiKey = 'DUMMY_RECOVERY_CREDENTIAL'
  const contextCompaction = {
    sessionId: 'fixture-session', recovery: { id: 'fixture-recovery', maxTokensPerTurn: 4096, authorizationRequired: false },
    tokenBudget: 'standard',
  }
  const nativeToolHistory = { session: 'fixture-tool-session', calls: [{ id: 'call-1', name: 'read_file' }] }
  const partialAssistantText = `See https://example.test/docs?page=2&code=7 for details. ${apiKey}`
  const err = Object.assign(new Error('upstream unavailable'), { contextCompaction, nativeToolHistory, partialAssistantText })
  let failure
  emitStreamFailure({ outerErr: err, apiKey, commitFailureTurn: value => { failure = value } })
  const meta = failure.errorMeta
  assert.deepEqual(meta.contextCompaction, contextCompaction)
  assert.deepEqual(meta.nativeToolHistory, nativeToolHistory)
  {
    assert.match(meta.partialAssistantText, /https:\/\/example\.test\/docs\?page=2&code=7/)
    assert.ok(!meta.partialAssistantText.includes(apiKey))
  }

  const persisted = []
  const writer = createCanonicalRootEventWriter({
    threadId: 'fixture-thread', turnId: 'fixture-turn', secrets: [apiKey],
    listRecords: () => [],
    appendMany: (_id, drafts) => {
      persisted.push(...drafts)
      return drafts.map((draft) => ({ inserted: true, event: { canonical: { ...draft, schemaVersion: 1 } } }))
    },
    send: () => {},
  })
  writer.commitFailureTurn({ message: 'upstream unavailable', reason: 'upstream unavailable', errorMeta: { contextCompaction, nativeToolHistory } })
  const serialized = JSON.stringify(persisted)
  assert.match(serialized, /fixture-session/)
  assert.match(serialized, /fixture-recovery/)
  assert.match(serialized, /"maxTokensPerTurn":4096/)
  assert.match(serialized, /fixture-tool-session/)
  assert.ok(!serialized.includes(apiKey))
})
