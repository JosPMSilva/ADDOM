import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { modelToolEvidence, applyPersistedToolHistory } from '../../src/main/chat/persisted-tool-history.mjs'
import { buildChatUsagePayload } from '../../src/main/chat/chat-usage-payload.mjs'

test('DeepSeek and other local-summary routes retain the actual earlier tool body across user turns', () => {
  const call = { id: 'prior-read', name: 'read_file', input: { path: 'example.mjs' } }
  const request = buildAssistantToolUseMessage('', [call], { includeReasoningPart: false })
  const result = buildToolResultMessage(call.id, call.name, 'export const exactPriorValue = 743;', false)
  const events = [{ eventId: 1, kind: 'tool_pending', turnId: 'old', meta: { contextEvidence: modelToolEvidence(request) } },
    { eventId: 2, kind: 'tool_result', turnId: 'old', meta: { contextEvidence: modelToolEvidence(result) } }]
  const history = [{ role: 'user', content: 'Read the file', addomHistory: { turnId: 'old' } },
    { role: 'assistant', content: 'I read it.', addomHistory: { turnId: 'old' } }, { role: 'user', content: 'What value did it contain?', addomHistory: { turnId: 'new' } }]
  for (const providerId of ['deepseek', 'gemini', 'openrouter', 'ollama', 'lmstudio']) {
    const outgoing = applyPersistedToolHistory(history, events, { providerId, model: 'synthetic', authMethod: 'api_key' })
    assert.ok(outgoing.some(m => m.role === 'tool' && m.content[0].output.value.includes('exactPriorValue = 743')), providerId)
    assert.deepEqual(applyPersistedToolHistory(outgoing, events, { providerId, model: 'synthetic' }), outgoing)
  }
})

test('dispatch and trigger share an estimate while the meter uses provider prompt input; billing remains separate', async () => {
  const { measureDispatchEnvelope } = await import('../../src/main/chat/dispatch-envelope-snapshot.mjs')
  const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const messages = [{ role: 'system', content: 'Mandatory rule' }, { role: 'user', content: 'Fixture request' }]
  const tools = { read_file: { description: 'Read a file', inputSchema: { type: 'object', properties: { path: { type: 'string' } } } } }
  const snapshot = measureDispatchEnvelope({ messages, tools, providerId: 'deepseek', model: 'deepseek-flash',
    threadId: 'chat', turnId: 'turn', round: 1, inputLimitTokens: 12000, outputReserveTokens: 4000 })
  assert.equal(snapshot.inputTokens, countContextEnvelope(messages, tools, { providerId: 'deepseek', model: 'deepseek-flash' }))
  const usage = buildChatUsagePayload({ providerId: 'deepseek', model: 'deepseek-flash', threadId: 'chat', turnId: 'turn',
    usage: { inputTokens: 900, outputTokens: 100 }, modelContext: { limitTokens: 16000 },
    providerResponseMeta: { dispatchEnvelope: snapshot }, rollingUsage: { totalTokens: 7000 } })
  assert.equal(usage.effectiveOccupancyTokens, 900)
  assert.equal(usage.threadOccupancyTokens, 900)
  assert.equal(usage.estimatedOccupancyTokens, snapshot.inputTokens)
  assert.equal(usage.providerBilledTotalTokens, 1000)
  assert.equal(usage.sessionSpendTokens, 7000)
  assert.equal(usage.dispatchEnvelope.envelopeHash, snapshot.envelopeHash)
  assert.deepEqual(usage.dispatchEnvelope.breakdown, snapshot.breakdown)
  assert.ok(usage.dispatchEnvelope.breakdown.fixedTokens > 0)
})

test('source selection has typed reduction facts without raw content', async () => {
  const { measureDispatchEnvelope, contextReductionBetween } = await import('../../src/main/chat/dispatch-envelope-snapshot.mjs')
  const args = { providerId: 'deepseek', model: 'deepseek-flash', threadId: 'chat', turnId: 'one' }
  const body = 'PRIVATE_FILE_CONTENT '.repeat(150)
  const original = { ...buildToolResultMessage('read', 'read_file', body, false), addomHistory: { sourceEventId: 1 } }
  const before = measureDispatchEnvelope({ ...args, messages: [original] })
  const empty = measureDispatchEnvelope({ ...args, turnId: 'two', messages: [] })
  assert.equal(contextReductionBetween(before, empty).reason, 'turn_boundary_selection')
  assert.deepEqual(contextReductionBetween(before, empty).omittedSourceIds, ['1'])
  assert.equal(contextReductionBetween(before, before), null)
})

test('provider-owned context and delegated context never masquerade as main-chat occupancy', async () => {
  const { measureDispatchEnvelope } = await import('../../src/main/chat/dispatch-envelope-snapshot.mjs')
  const common = { messages: [{ role: 'user', content: 'New delta' }], tools: {}, providerId: 'openai', model: 'gpt-6-luna' }
  const native = measureDispatchEnvelope({ ...common, providerOwned: true, threadId: 'chat' })
  assert.equal(native.scope, 'provider_owned')
  assert.equal(native.inputTokens, null)
  assert.equal(Object.hasOwn(native, 'breakdown'), false)
  const worker = measureDispatchEnvelope({ ...common, providerId: 'deepseek', ownerKind: 'agent', threadId: 'agent-owner' })
  assert.equal(worker.usagePlane, 'worker_context')
  assert.equal(worker.ownerId, 'agent-owner')
  const usage = buildChatUsagePayload({ providerId: 'deepseek', model: 'synthetic', threadId: 'chat', usage: { inputTokens: 10, outputTokens: 1 },
    providerResponseMeta: { dispatchEnvelope: worker } })
  assert.notEqual(usage.effectiveOccupancyTokens, worker.inputTokens)
})

for (const prepared of [false, true]) test(`dispatch breakdown counts projected rows with their own host markers (prepared=${prepared})`, async () => {
  const { measureDispatchEnvelope } = await import('../../src/main/chat/dispatch-envelope-snapshot.mjs')
  const { contextTokenBreakdown } = await import('../../src/main/chat/continuity/context-token-breakdown.mjs')
  const { contextHash, countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
  const { projectContextEnvelope } = await import('../../src/main/chat/context-envelope-projection.mjs')
  const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const { publicDispatchEnvelope } = await import('../../src/main/chat/dispatch-envelope-events.mjs')
  const messages = [
    ...(!prepared ? [{ role: 'assistant', content: [{ type: 'text', text: '' }] }] : []),
    { role: 'system', content: 'Fixed instructions. '.repeat(30) },
    { role: 'assistant', content: 'A typed summary without a header. '.repeat(40), addomContext: { kind: 'checkpoint_summary' } },
    { role: 'system', content: 'Prior application diagnostics.', addomHistory: { contextKind: 'execution_evidence' } },
    { role: 'user', content: 'The current request.' },
  ]
  const route = { providerId: 'anthropic', model: 'claude-sonnet-4-5' }, tools = {}
  const normalized = prepared ? messages : prepareDispatchRequest({ ...route, messages, tools }).messages
  const projected = projectContextEnvelope(messages, tools, { ...route, prepared })
  assert.equal(projected.messages[0].role, 'system', 'normalization may remove the empty leading row')
  assert.equal(projected.messages.some(row => row.addomContext), false)
  const snapshot = measureDispatchEnvelope({ messages, tools, ...route, prepared, threadId: 'chat' })
  const countProjected = (rows, definitions) => countContextEnvelope(projectContextEnvelope(rows, definitions, { prepared: true }).messages, definitions)
  const expected = contextTokenBreakdown(normalized, projected.tools, countProjected, snapshot.requestInputTokens)
  assert.deepEqual(snapshot.breakdown, expected)
  assert.ok(snapshot.breakdown.summaryTokens > 0)
  assert.equal(Object.values(snapshot.breakdown).reduce((sum, n) => sum + n, 0), snapshot.requestInputTokens)
  assert.equal(snapshot.requestInputTokens, countContextEnvelope(projected.messages, projected.tools))
  assert.equal(snapshot.envelopeHash, contextHash(projected))
  assert.deepEqual(publicDispatchEnvelope(snapshot).breakdown, snapshot.breakdown)
  const usage = buildChatUsagePayload({ ...route, threadId: 'chat', usage: { inputTokens: 100, outputTokens: 10 },
    providerResponseMeta: { dispatchEnvelope: publicDispatchEnvelope(snapshot) } })
  assert.deepEqual(usage.dispatchEnvelope.breakdown, expected)
})
