import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createXai } from '@ai-sdk/xai'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { recordToolStepOutcome, finalizeRoundWithoutTools } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { fixtureResponse } from '../../tests/integration/context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-native-history-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { summarySourceText } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/tool-message-capture.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const budget = { modelWindowTokens: 32000, inputCeilingTokens: 30000, outputReserveTokens: 2000 }

test('a DeepSeek tool call kept at a checkpoint is text in its recent context after a fresh DB handle, without reasoning', async () => {
  const { activeThread, project } = registerProject(path.join(scratch, 'checkpoint'))
  const threadId = activeThread.id
  for (let n = 0; n < 6; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Question ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: `Answer ${n}. `.repeat(800) })
  }
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId: 'tool-turn', providerId: 'deepseek' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Read this fixture.' })
  const reasoning = 'Exact provider reasoning.\nRetain whitespace and order.  '
  const tc = { id: 'native-call', name: 'read_file', input: { path: 'fixture' } }
  const history = []
  finalizeProviderModelRound({ streamResult: { text: '', reasoning, toolCalls: [tc], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: 'tool-turn',
    providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: 'ACTUAL_FIXTURE_BYTES', decision: 'approved', history, threadId, turnId: 'tool-turn',
    providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.commitTurnState('completed')
  const compacted = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, summarizer: async (_p, _k, rows) => fixtureResponse(rows) })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)
  closeDb()
  const restored = assembleFromCheckpoint({ threadId, assembly: { budget, currentMessages: [{ role: 'user', content: 'Next request.' }] } })
  assert.equal(restored.status, 'ready', restored.reason)
  // The checkpoint: a call kept at the checkpoint is text in its recent context.
  const checkpoint = restored.messages.find(m => m.addomContext?.kind === 'checkpoint_summary')
  assert.ok(checkpoint.content.includes('Tool call: read_file({"path":"fixture"})'), 'the kept call is in the recent context')
  assert.ok(checkpoint.content.includes('Tool output: ACTUAL_FIXTURE_BYTES'))
  assert.ok(!checkpoint.content.includes('Exact provider reasoning'), 'reasoning stays out of the recent context')
})

const routes = [
  ['deepseek', 'deepseek-flash', [{ type: 'reasoning', text: 'PRIVATE_DEEPSEEK_REASONING  ' }]],
  ['moonshot', 'kimi-k2.5', [{ type: 'reasoning', text: 'PRIVATE_KIMI_REASONING  ' }]],
  ['anthropic', 'claude-sonnet-4-6', [
    { type: 'reasoning', text: 'PRIVATE_SIGNED_THINKING  ', providerOptions: { anthropic: { signature: 'PRIVATE_SIGNATURE' } } },
    { type: 'reasoning', text: '', providerOptions: { anthropic: { redactedData: 'PRIVATE_REDACTED' } } },
  ]],
  ['openai', 'gpt-5.4', [{ type: 'reasoning', text: 'PRIVATE_SUMMARY', providerOptions: { openai: { itemId: 'rs_fixture', reasoningEncryptedContent: 'PRIVATE_ENCRYPTED' } } }]],
  ['grok', 'grok-4.6', [{ type: 'reasoning', text: 'PRIVATE_GROK_SUMMARY', providerOptions: { xai: { itemId: 'rs_grok', reasoningEncryptedContent: 'PRIVATE_GROK_ENCRYPTED' } } }]],
]

async function wireFor(rows, providerId, modelId) {
  const { resolveProviderAdapter } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const adapter = resolveProviderAdapter(providerId)
  const prepared = adapter.prepareContinuationMessages({ messages: rows, modelId, requestContext: { openai: { store: false } } })
  let body
  const fetch = async (_url, init) => {
    body = JSON.parse(init.body)
    throw new Error('fixture transport stopped')
  }
  const model = providerId === 'anthropic' ? createAnthropic({ apiKey: 'synthetic', fetch })(modelId)
    : providerId === 'openai' ? createOpenAI({ apiKey: 'synthetic', fetch }).responses(modelId)
      : providerId === 'grok' ? createXai({ apiKey: 'synthetic', fetch })(modelId)
      : createOpenAICompatible({ name: providerId, apiKey: 'synthetic', baseURL: 'https://fixture.invalid', fetch })(modelId)
  const messages = adapter.normalizeMessages({ messages: prepared.messages || rows, modelId,
    providerOptions: providerId === 'anthropic' ? { anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } } } : {} })
  await assert.rejects(generateText({ model, messages, maxRetries: 0,
    providerOptions: providerId === 'anthropic' ? { anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } } }
      : providerId === 'grok' ? { xai: { store: false } } : { openai: { store: false } } }), /fixture transport stopped/)
  return body
}

for (const [providerId, model, parts] of routes) test(`${providerId} native tool parts stay private, as text after a checkpoint and native in the saved turn`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, providerId))
  const threadId = activeThread.id, turnId = 'native'
  for (let n = 0; n < 6; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `seed-${n}`, content: `Older request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `seed-${n}`, content: `Older answer ${n}. `.repeat(200) })
  }
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Read the fixture.' })
  const tc = { id: `${providerId}_call`, name: 'read_file', input: { path: 'fixture' } }, live = [{ role: 'user', content: 'Read the fixture.' }]
  finalizeProviderModelRound({ streamResult: { text: '', reasoning: parts.map(p => p.text).join(''), providerReasoningParts: parts, toolCalls: [tc], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history: live, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: 'ACTUAL_RESULT', decision: 'approved', history: live, threadId, turnId,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.commitTurnState('completed')
  const original = JSON.stringify(live)
  const compacted = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, summarizer: async (_p, _k, rows) => {
        // The envelope path sends the chat's own rows; the summary route's
        // serializer keeps opaque parts only for the provider that made them.
        const wire = JSON.stringify(await wireFor(rows, 'anthropic', 'fixture'))
        if (providerId !== 'anthropic') assert.ok(!wire.includes('PRIVATE_'), `${providerId} -> summary route`)
        return fixtureResponse(rows)
      } })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)
  closeDb()
  const sources = readContinuitySources({ threadId }).sources
  const pending = sources.find(s => s.kind === 'tool_pending')
  assert.ok(pending.meta.contextEvidence.native)
  assert.ok(!summarySourceText(pending).includes('PRIVATE_'))
  const timeline = getDb().prepare("SELECT payload_json FROM chat_events WHERE thread_id=? AND kind='tool_pending'").get(threadId)
  assert.ok(!timeline.payload_json.includes('PRIVATE_'), 'opaque parts stay outside UI mirror')
  const restored = assembleFromCheckpoint({ threadId, assembly: { budget } }).messages
  assert.ok(restored)
  const kept = restored.find(m => m.addomContext?.kind === 'checkpoint_summary').content
  assert.ok(kept.includes('ACTUAL_RESULT') && !kept.includes('PRIVATE_'), 'the kept batch is text without opaque parts')
  const saved = restorePersistedToolHistory(threadId, [
    { role: 'user', content: 'Read the fixture.', addomHistory: { turnId } },
    { role: 'assistant', content: 'Done.', addomHistory: { turnId } },
  ], { providerId, model })
  const savedWire = JSON.stringify(await wireFor(saved, providerId, model))
  for (const part of parts) assert.ok(savedWire.includes(part.text || 'PRIVATE_REDACTED'))
  // With store off, xAI can replay the reasoning item only from its encrypted content.
  if (providerId === 'grok') assert.ok(savedWire.includes('"encrypted_content":"PRIVATE_GROK_ENCRYPTED"'))
  assert.equal(JSON.stringify(live), original)
  // Foreign routes see the kept call and result as text, with no opaque bytes.
  for (const [destination, destinationModel] of routes.filter(([id]) => id !== providerId)) {
    const foreign = JSON.stringify(await wireFor(restored, destination, destinationModel))
    assert.ok(!foreign.includes('PRIVATE_'), `${providerId} -> ${destination}`)
    assert.ok(foreign.includes('read_file'))
    assert.ok(foreign.includes('ACTUAL_RESULT'))
  }
})

test('production stream adapters preserve exact reasoning metadata and call metadata before durable capture', async () => {
  const { createSharedStreamWithTools, __setSharedStreamTextForTests, __resetSharedStreamTextForTests, resolveProviderAdapter } =
    await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  try {
    for (const [providerId, model, parts] of routes) {
      const reasoning = parts.map(part => part.text).join('')
      __setSharedStreamTextForTests(async () => ({ text: Promise.resolve(''), reasoningText: Promise.resolve(reasoning),
        reasoning: Promise.resolve(parts.map(part => ({ ...part, providerMetadata: part.providerOptions, providerOptions: undefined }))),
        toolCalls: Promise.resolve([{ toolCallId: 'sdk_call', toolName: 'read_file', input: {},
          ...(providerId === 'openai' ? { providerMetadata: { openai: { itemId: 'fc_fixture' } } } : {}) }]),
        finishReason: Promise.resolve('tool-calls'), usage: Promise.resolve(null), response: Promise.resolve(null), warnings: Promise.resolve([]) }))
      const payload = await createSharedStreamWithTools({ adapter: { ...resolveProviderAdapter(providerId), buildModel: () => ({ id: 'fixture' }) },
        providerId, apiKey: 'synthetic', messages: [{ role: 'user', content: 'Read fixture' }], options: { model } })
      assert.equal(payload.reasoning, reasoning)
      const message = buildAssistantToolUseMessage('', payload.toolCalls, { reasoningText: payload.reasoning, providerReasoningParts: payload.providerReasoningParts })
      const capture = modelToolEvidence(message, { providerId, model })
      assert.ok(capture.native)
      if (providerId === 'openai') assert.equal(capture.native.parts.at(-1).part.providerOptions.openai.itemId, 'fc_fixture')
    }
  } finally { __resetSharedStreamTextForTests() }
})

for (const legacy of [false, true]) test(`DeepSeek ${legacy ? 'saved without reasoning' : 'empty reasoning'} tool call stays usable live and as checkpoint text after a fresh DB`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, `empty-${legacy}`))
  const threadId = activeThread.id, turnId = 'empty', tc = { id: 'empty-call', name: 'read_file', input: {} }
  for (let n = 0; n < 6; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `seed-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `seed-${n}`, content: `Answer ${n}. `.repeat(800) })
  }
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId: 'deepseek' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Read the fixture.' })
  const history = []
  if (legacy) {
    // The exact WP1 capture shape: provider/model + neutral message/hash,
    // with no declaration about whether reasoning existed at capture time.
    const evidence = modelToolEvidence(buildAssistantToolUseMessage('', [tc]), { providerId: 'deepseek', model: 'deepseek-flash' })
    delete evidence.native
    delete evidence.nativeReasoning
    writer.persistTimelineEvent('tool_pending', { role: 'assistant', meta: { captureProducer: 'root_provider_batch', contextEvidence: evidence } })
  } else finalizeProviderModelRound({ streamResult: { text: '', reasoning: '', toolCalls: [tc], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
    providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: 'EMPTY_REASONING_RESULT', decision: 'approved', history, threadId, turnId,
    providerId: 'deepseek', model: 'deepseek-flash', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.commitFinalTurn({ donePayload: { full: 'Finished.' } })
  const next = { role: 'user', content: 'Next request.', addomHistory: { turnId: 'next' } }
  closeDb()
  const liveRows = restorePersistedToolHistory(threadId, [
    { role: 'assistant', content: 'Finished.', addomHistory: { turnId } }, next,
  ], { providerId: 'deepseek', model: 'deepseek-flash' })
  const check = async (rows, checkpointed) => {
    const wire = await wireFor(rows, 'deepseek', 'deepseek-flash')
    assert.ok(JSON.stringify(wire).includes('EMPTY_REASONING_RESULT'))
    // The checkpoint: the kept call is text in the checkpoint's recent context.
    if (checkpointed) assert.ok(rows.find(m => m.addomContext?.kind === 'checkpoint_summary').content.includes('Tool call: read_file({})'))
    else if (legacy) assert.ok(!wire.messages.some(message => message.tool_calls || message.role === 'tool'))
    else {
      const call = wire.messages.find(message => message.tool_calls?.some(part => part.id === tc.id))
      assert.ok(call, 'a captured empty provider response remains a real call')
      // DeepSeek thinking mode rejects a tool-call turn without the field (live 400).
      assert.equal(call.reasoning_content, '', 'send the empty field; never invent reasoning')
    }
  }
  await check(liveRows)
  const compacted = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, summarizer: async (_p, _k, rows) => fixtureResponse(rows) })
  assert.equal(compacted.checkpointCommitted, true, compacted.reason)
  closeDb()
  const restored = assembleFromCheckpoint({ threadId, assembly: { budget, currentMessages: [next] } })
  assert.equal(restored.status, 'ready', restored.reason)
  await check(restored.messages, true)
})

test('explicitly lost native history is a typed non-retry failure with actionable recovery and no fabricated reasoning', async () => {
  const { capturedToolMessage } = await import('../../src/main/chat/native-tool-capture.mjs')
  const evidence = modelToolEvidence(buildAssistantToolUseMessage('', [{ id: 'legacy', name: 'read_file', input: {} }]),
    { providerId: 'deepseek', model: 'deepseek-flash' })
  evidence.nativeReasoning = { version: 1, state: 'captured' }
  const rows = [capturedToolMessage(evidence), buildToolResultMessage('legacy', 'read_file', 'old result', false)]
  assert.throws(() => resolveProviderModelTransform({ providerId: 'deepseek', modelId: 'deepseek-flash' }).normalizeMessages({ messages: rows }),
    error => error.code === 'native_tool_reasoning_missing' && error.nativeToolHistory.retryable === false
      && !error.nativeToolHistory.actions.includes('retry'))
  assert.ok(!JSON.stringify(rows).includes('reasoning_content'))
  const foreign = await wireFor(rows, 'anthropic', 'claude-sonnet-4-6')
  assert.ok(JSON.stringify(foreign).includes('old result'))
  const { emitStreamFailure } = await import('../../src/main/chat/chat-stream-error-output.mjs')
  let failure
  try { resolveProviderModelTransform({ providerId: 'deepseek', modelId: 'deepseek-flash' }).normalizeMessages({ messages: rows }) }
  catch (outerErr) { emitStreamFailure({ outerErr, providerId: 'deepseek', model: 'deepseek-flash', commitFailureTurn: value => { failure = value } }) }
  assert.equal(failure.errorMeta.contextCompaction.reason, 'native_tool_reasoning_missing')
  assert.deepEqual(failure.errorMeta.contextCompaction.actions, ['switch_model', 'new_thread_handoff'])
  assert.match(failure.message, /Switch to another provider/)
  const unbound = contextSourcesToHistory([
    { eventId: 1, turnId: 'old', kind: 'tool_pending', meta: { contextEvidence: { version: 1, message: evidence.message } } },
    { eventId: 2, turnId: 'old', kind: 'tool_result', meta: { contextEvidence: { version: 1, message: rows[1] } } },
  ])
  const neutral = await wireFor(unbound, 'deepseek', 'deepseek-flash')
  assert.ok(!neutral.messages.some(message => message.tool_calls || message.role === 'tool'))
  assert.ok(JSON.stringify(neutral).includes('old result'))
})

test('native hash and model/auth/transport changes cannot replay foreign opaque bytes', async () => {
  const { capturedToolMessage, nativeCaptureRoute } = await import('../../src/main/chat/native-tool-capture.mjs')
  const { validToolCapture } = await import('../../src/main/chat/tool-message-capture.mjs')
  const capture = modelToolEvidence(buildAssistantToolUseMessage('', [{ id: 'route_call', name: 'read_file', input: {} }],
    { providerReasoningParts: routes[2][2] }), { providerId: 'anthropic', model: 'claude-sonnet-4-6' })
  const row = capturedToolMessage(capture)
  for (const changes of [{ modelId: 'claude-opus-4-6' }, { authMethod: 'account' }, { transport: 'other_transport' }, { protocol: 'other_protocol' }]) {
    const target = { providerId: 'anthropic', modelId: 'claude-sonnet-4-6', ...changes }
    const transformed = resolveProviderModelTransform(target).normalizeMessages({ messages: [row] })
    assert.ok(!JSON.stringify(transformed).includes('PRIVATE_'))
  }
  const tampered = structuredClone(capture)
  tampered.native.parts[0].part.providerOptions.anthropic.signature = 'changed'
  assert.equal(validToolCapture(tampered), false)
  assert.throws(() => resolveProviderModelTransform({ providerId: 'anthropic', modelId: 'claude-sonnet-4-6' })
    .normalizeMessages({ messages: [capturedToolMessage(tampered)] }), error => error.code === 'native_tool_capture_invalid')
  const { applyPersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
  assert.throws(() => applyPersistedToolHistory([{ role: 'assistant', content: 'Done', addomHistory: { turnId: 'old' } }],
    [{ kind: 'tool_pending', turnId: 'old', meta: { contextEvidence: tampered, modelHistorySnapshot: { ...capture, native: undefined } } }],
    { providerId: 'anthropic', model: 'claude-sonnet-4-6' }), error => error.code === 'native_tool_capture_invalid')
  assert.equal(nativeCaptureRoute(capture).providerId, 'anthropic')
})

for (const [providerId, model, parts] of routes) test(`${providerId} worker owner captures native parts without leaking them into source prose`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, `worker-${providerId}`))
  const db = getDb(), conversationId = `native-worker-${providerId}`
  db.prepare(`INSERT INTO agent_conversations(id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
    VALUES(?,?,?,'root_thread',?,'helper','{}','task','active','{}',1,1)`).run(conversationId, project.id, activeThread.id, activeThread.id)
  const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
  const { createWorkerContextSources } = await import('../../src/main/chat/continuity/worker-context-sources.mjs')
  const owner = registerAgentContextOwner({ conversationId, rootThreadId: activeThread.id, db })
  const journal = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker', db, providerId, model })
  const call = { id: 'worker_native_call', name: 'read_file', input: {} }
  journal.capture([buildAssistantToolUseMessage('', [call], { providerReasoningParts: parts }), buildToolResultMessage(call.id, call.name, 'WORKER_ACTUAL', false)])
  journal.finish({ status: 'completed' })
  closeDb()
  const sources = readContinuitySources({ threadId: owner.id }).sources
  assert.ok(sources.every(source => !source.content.includes('PRIVATE_')))
  const wire = JSON.stringify(await wireFor(contextSourcesToHistory(sources), providerId, model))
  for (const part of parts) assert.ok(wire.includes(part.text || 'PRIVATE_REDACTED'))
})

for (const [providerId, model, parts] of routes) test(`${providerId} final assistant native history survives durable capture without entering UI or summary prose`, async () => {
  const { activeThread, project } = registerProject(path.join(scratch, `final-${providerId}`))
  const threadId = activeThread.id, turnId = 'final'
  const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId })
  finalizeRoundWithoutTools({ assistantText: 'Final answer.', assistantHistoryParts: [...parts, { type: 'text', text: 'Final answer.' }],
    providerId, model, threadId, turnId, commitFinalTurn: writer.commitFinalTurn })
  closeDb()
  const sources = readContinuitySources({ threadId }).sources
  const source = sources.find(row => row.kind === 'assistant_message')
  assert.ok(!summarySourceText(source).includes('PRIVATE_'))
  const mirror = getDb().prepare('SELECT payload_json FROM chat_events WHERE thread_id=? AND canonical_event_id=?').get(threadId, source.canonicalEventId)
  assert.ok(!mirror.payload_json.includes('PRIVATE_'))
  for (const rows of [contextSourcesToHistory(sources), restorePersistedToolHistory(threadId,
    [{ role: 'assistant', content: 'Final answer.', providerHistoryParts: source.meta.providerHistoryParts, addomHistory: { turnId, sourceEventId: source.eventId } }], { providerId, model }),
  restorePersistedToolHistory(threadId, [{ role: 'assistant', content: 'Final answer.', addomHistory: { turnId, sourceEventId: source.eventId } }], { providerId, model, lateOnly: true })]) {
    const wire = JSON.stringify(await wireFor(rows, providerId, model))
    for (const part of parts) assert.ok(wire.includes(part.text || 'PRIVATE_REDACTED'))
  }
})
