import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { withHistoryExecutionContext, isHistoryExecutionContext } from '../../src/common/chat/history-execution-context.mjs'
import { assembleContext } from '../../src/main/chat/continuity/context-assembly.mjs'
import { sanitizeHistoryMessageForModel } from '../../src/renderer/components/chat/chat-panel-attachment-utils.mjs'
import { executeSendMessage } from '../../src/renderer/components/chat/chat-panel-helpers.mjs'
import { resolveEffectiveTurnUserMessage } from '../../src/main/ipc-handlers/chat-stream-handler-helpers.mjs'
import { mapTimelineFromPersistedEvents } from '../../src/renderer/store/chat/timeline-hydration.mjs'
import { createMessageLifecycleActions } from '../../src/renderer/store/chat/use-chat-store-message-lifecycle-actions.mjs'
import { resolveProviderModelTransform } from '../../src/main/api-clients/provider-model-transform.mjs'
import { createStreamWithTools } from '../../src/main/api-clients/ai-provider.mjs'
import { __setOpenAIResponsesWebSocketFactoryForTests, __resetOpenAIResponsesWebSocketFactoryForTests } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-runtime.mjs'
import { FakeSocket } from './openai-websocket-runtime-test-helpers.mjs'
import { installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-empty-failure-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { checkpointRestore } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
const { bootstrapTurnHistory } = await import('../../src/main/chat/chat-turn-bootstrap.mjs')
const providerId = 'openai', model = 'gpt-6-luna'
const budget = { modelWindowTokens: 1000000, outputReserveTokens: 1000 }
const runtimeSettings = { transportMode: 'responses_websocket_experimental', websocketFallbackToStream: false,
  websocketWarmupEnabled: false, usePreviousResponseId: false, useConversationState: false }
const realFetch = globalThis.fetch
test.beforeEach(() => { installSummaryFixture(); globalThis.fetch = async () => assert.fail('network forbidden') })
test.afterEach(() => { resetSummaryFixture(); __resetOpenAIResponsesWebSocketFactoryForTests(); globalThis.fetch = realFetch })
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

for (const status of ['failed', 'interrupted', 'cancelled']) test(`uncovered ${status} empty placeholder keeps its sourced note without an authored source row`, () => {
  const rows = withHistoryExecutionContext([
    { role: 'user', content: 'Prior request', addomHistory: { turnId: 'fail', sourceEventId: 40 } },
    { role: 'assistant', content: '', addomHistory: { turnId: 'fail', sourceEventId: 41,
      ...(status === 'failed' ? { contextNotes: ['FAILED_BEFORE_REPLYING note'] } : { executionNote: `${status} execution note` }) } },
  ])
  assert.equal(rows.length, 2)
  const assembled = assembleContext({ budget, coveredThroughEventId: 30, systemMessages: rows.filter(isHistoryExecutionContext),
    recentMessages: rows.filter(row => !isHistoryExecutionContext(row)) })
  assert.equal(assembled.status, 'ready')
  assert.ok(assembled.messages.some(isHistoryExecutionContext))
  const covered = assembleContext({ budget, coveredThroughEventId: 41, systemMessages: rows.filter(isHistoryExecutionContext),
    recentMessages: [{ role: 'user', content: 'Later work', addomHistory: { turnId: 'fail', sourceEventId: 50 } }] })
  assert.ok(!covered.messages.some(isHistoryExecutionContext), 'a later source in the same turn cannot revive a covered note')
})

for (const metadata of [{ addomHistory: { turnId: 'failed-turn', sourceEventId: 41 } },
  { streamMeta: { turnId: 'failed-turn' }, sourceEventId: 41 }]) test(`failed-note sanitizer preserves ownership from ${metadata.streamMeta ? 'renderer fields' : 'history metadata'}`, () => {
  const row = sanitizeHistoryMessageForModel({ role: 'assistant', content: '', status: 'error', ...metadata })
  const [note] = withHistoryExecutionContext([row])
  assert.equal(note.addomHistory.turnId, 'failed-turn')
  assert.equal(note.addomHistory.sourceEventId, 41)
})

test('anonymous execution evidence is kept without a cut and dropped with count-only diagnostics at an active cut', () => {
  const [note] = withHistoryExecutionContext([{ role: 'assistant', content: '', addomHistory: { contextNotes: ['unowned failure warning'] } }])
  for (const coveredThroughEventId of [0, 30]) {
    const result = assembleContext({ budget, coveredThroughEventId, systemMessages: [note], recentMessages: [{ role: 'user', content: 'Next' }] })
    assert.equal(result.status, 'ready')
    assert.equal(result.messages.some(isHistoryExecutionContext), coveredThroughEventId === 0)
    assert.deepEqual(result.executionContextDiagnostics, { droppedUnownedNotes: coveredThroughEventId ? 1 : 0 })
    assert.ok(!JSON.stringify(result.executionContextDiagnostics).includes('unowned failure warning'))
  }
})

test('hydrated legacy error without a turn receives its event identity and follows the cut', () => {
  const { messages } = mapTimelineFromPersistedEvents([{ eventId: 41, kind: 'chat_error', role: 'system', content: 'Legacy failure', createdAt: 1 }])
  assert.equal(messages[0].sourceEventId, 41)
  const [note] = withHistoryExecutionContext([sanitizeHistoryMessageForModel(messages[0])])
  assert.equal(note.addomHistory.sourceEventId, 41)
  assert.equal(note.addomHistory.turnId, undefined)
  for (const cut of [30, 41]) {
    const result = assembleContext({ budget, coveredThroughEventId: cut, systemMessages: [note] })
    assert.equal(result.status, 'ready')
    assert.equal(result.messages.some(isHistoryExecutionContext), cut < 41)
  }
})

for (const placeholder of [false, true]) test(`markError records the payload turn with placeholder=${placeholder}`, () => {
  let thread = { messages: placeholder ? [{ id: 'early-error', role: 'assistant', content: '', streamMeta: { providerId: 'openai' } }] : [], timeline: [] }
  const actions = createMessageLifecycleActions({
    set: update => { thread = { ...thread, ...update(thread) } },
    resolveTargetThreadIdForMessage: () => 'thread', resolveStreamingIndexes: () => ({ messageIndex: placeholder ? 0 : -1 }),
    updateThreadSessionState: (state, _id, update) => update(state),
    upsertTimelineMessage: (_rows, _id, build) => [{ kind: 'message', message: build() }],
  })
  actions.markError('early-error', 'Early error', { threadId: 'thread', turnId: 'early-failed-turn' })
  const fallback = thread.timeline[0].message
  assert.equal(fallback.streamMeta?.turnId, 'early-failed-turn')
  if (placeholder) assert.equal(fallback.streamMeta.providerId, 'openai')
  const [note] = withHistoryExecutionContext([sanitizeHistoryMessageForModel(fallback)])
  assert.equal(note.addomHistory.turnId, 'early-failed-turn')
})

test('a source-only failure receipt follows the checkpoint boundary even without a replayable source row', () => {
  const [note] = withHistoryExecutionContext([{ role: 'assistant', content: '',
    addomHistory: { sourceEventId: 41, contextNotes: ['Source-owned empty failure'] } }])
  for (const cut of [30, 41]) {
    const result = assembleContext({ budget, coveredThroughEventId: cut, systemMessages: [note],
      recentMessages: [{ role: 'user', content: 'Next turn', addomHistory: { turnId: 'next', sourceEventId: 50 } }] })
    assert.equal(result.status, 'ready')
    assert.equal(result.messages.some(isHistoryExecutionContext), cut < 41)
  }
})

const writerFor = (fixture, turnId) => createCanonicalRootEventWriter({ ...fixture, turnId, providerId, model })
function failTurn(fixture, kind) {
  const writer = writerFor(fixture, 'failed-turn')
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Attempt synthetic work' })
  if (kind === 'failed') writer.commitFailureTurn({ message: 'Synthetic provider unavailable', reason: 'synthetic' })
  else writer.commitCancellationTurn({ reason: 'Synthetic stop' })
}

async function seed(name, kind, covered) {
  const { project, activeThread } = registerProject(path.join(scratch, name))
  const fixture = { projectId: project.id, threadId: activeThread.id }
  if (covered) failTurn(fixture, kind)
  for (let n = 0; n < 10; n++) {
    const writer = writerFor(fixture, `old-${n}`)
    writer.persistTimelineEvent('user_message', { role: 'user', content: `Synthetic request ${n}` })
    writer.commitFinalTurn({ donePayload: { full: 'Recorded synthetic implementation details. '.repeat(400) } })
  }
  const history = [{ role: 'system', content: 'You are ADDOM.' }, ...contextSourcesToHistory(readContinuitySources(fixture).sources)]
  const result = await compactHistoryForContextWindow(history, { ...fixture, providerId, model, apiKey: 'synthetic', force: true,
    modelLimit: 1000000, contextBudget: budget, activeTurnId: 'compact',
    summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 } })
  assert.equal(result.checkpointCommitted, true, result.reason)
  const checkpoint = loadContextCheckpoint(fixture)
  if (!covered) failTurn(fixture, kind)
  return { fixture, checkpoint }
}

async function finalBody(history) {
  resetSummaryFixture()
  const socket = new FakeSocket(), receipts = []
  __setOpenAIResponsesWebSocketFactoryForTests(() => socket)
  const pending = createStreamWithTools(providerId, 'synthetic', history, { model, tools: {}, providerRuntimeSettings: runtimeSettings,
    onDispatchEnvelope: receipt => receipts.push(receipt) }, () => {}, () => {})
  socket.emit('open')
  const body = socket.sent[0]
  socket.emit('message', { data: JSON.stringify({ type: 'response.completed', response: { id: 'resp_synthetic_failure', model,
    status: 'completed', output: [], usage: { input_tokens: 100, output_tokens: 1, total_tokens: 101 } } }) })
  await pending
  return { body, receipt: receipts[0] }
}

for (const kind of ['failed', 'cancelled']) for (const covered of [false, true]) for (const sourced of [false, true]) {
  test(`real ${kind} empty-turn checkpoint path: covered=${covered}, source-receipt=${sourced}`, async t => {
    const { fixture, checkpoint } = await seed(`real-${kind}-${covered}-${sourced}`, kind, covered)
    const records = listTimeline(fixture.threadId, { limit: 5000 })
    const rawSources = readContinuitySources(fixture).sources
    const failureRecord = rawSources.find(source => source.turnId === 'failed-turn' && source.kind === (kind === 'failed' ? 'chat_error' : 'chat_cancelled'))
    assert.ok(failureRecord.eventId > 0)
    assert.equal(failureRecord.eventId <= checkpoint.throughEventId, covered)
    const replay = contextSourcesToHistory(rawSources).filter(row => row.addomHistory?.turnId === 'failed-turn')
    assert.ok(replay.some(row => row.role === 'user' && row.addomHistory.sourceEventId > 0))
    assert.ok(!replay.some(row => row.role === 'assistant'), 'empty failures do not create authored assistant source rows')
    const hydrated = mapTimelineFromPersistedEvents(records)
    if (sourced) {
      // Model a receipt-bearing empty placeholder; the id comes from the real
      // saved failure/stop event, never from a text or position heuristic.
      const placeholder = hydrated.messages.find(row => row.status === 'error' && row.streamMeta?.turnId === 'failed-turn')
      if (placeholder) placeholder.sourceEventId = failureRecord.eventId
      else hydrated.messages.push({ role: 'assistant', content: '', status: 'interrupted', sourceEventId: failureRecord.eventId,
        streamMeta: { turnId: 'failed-turn' } })
    }
    let outgoing
    executeSendMessage({ rawContent: 'CURRENT_INPUT_ONCE', selectedProvider: providerId, selectedModel: model, activeThreadId: fixture.threadId,
      addUserMessage: () => 'next', getChatState: () => hydrated,
      chatStream: (_p, _m, history) => { outgoing = resolveEffectiveTurnUserMessage({ messages: history }).sourceHistoryMessages } })
    const note = outgoing.find(row => isHistoryExecutionContext(row) && row.addomHistory.turnId === 'failed-turn')
    assert.ok(note, 'real renderer preparation must attach turn ownership to the failure/stop note')
    const sourceOwned = sourced || kind === 'failed'
    assert.equal(Boolean(note.addomHistory.sourceEventId), sourceOwned)
    const restored = checkpointRestore(outgoing, { ...fixture, activeTurnId: 'next', contextBudget: budget })
    assert.equal(restored.status, 'ready', restored.reason)
    const noteText = note.content.split('\n').slice(1).join('\n')
    for (const provider of ['openai', 'anthropic', 'gemini', 'deepseek', 'mistral']) {
      const normalized = resolveProviderModelTransform({ providerId: provider, modelId: 'fixture' }).normalizeMessages({ messages: restored.messages })
      assert.equal(JSON.stringify(normalized).includes(JSON.stringify(noteText).slice(1, -1)), !covered, provider)
    }
    const final = await finalBody(restored.messages)
    assert.equal(final.body.includes(JSON.stringify(noteText).slice(1, -1)), !covered, 'actual final WebSocket bytes')
    assert.equal(final.receipt.manifest.filter(row => row.r === 'sx' && row.sourceId === String(failureRecord.eventId)).length, sourceOwned && !covered ? 1 : 0)
    t.diagnostic(JSON.stringify({ kind, covered, sourced, checkpointId: checkpoint.id, throughEventId: checkpoint.throughEventId,
      failureSourceId: failureRecord.eventId, noteTurnId: note.addomHistory.turnId, noteSourceId: note.addomHistory.sourceEventId || null,
      sent: !covered, envelopeHash: final.receipt.envelopeHash }))
  })
}

test('a pre-fix id-less legacy error snapshot dispatches after a checkpoint and records only its dropped count', async () => {
  const { fixture, checkpoint } = await seed('legacy-unowned-snapshot', 'failed', true)
  const records = listTimeline(fixture.threadId, { limit: 5000 }).map(row => row.kind === 'chat_error' ? { ...row, turnId: '', meta: {} } : row)
  const hydrated = mapTimelineFromPersistedEvents(records)
  const legacyError = hydrated.messages.find(row => row.status === 'error')
  delete legacyError.sourceEventId // State already in memory before the hydration fix.
  let outgoing
  executeSendMessage({ rawContent: 'CURRENT_INPUT_ONCE', selectedProvider: providerId, selectedModel: model, activeThreadId: fixture.threadId,
    addUserMessage: () => 'next', getChatState: () => hydrated,
    chatStream: (_p, _m, rows) => { outgoing = resolveEffectiveTurnUserMessage({ messages: rows }).sourceHistoryMessages } })
  const unowned = outgoing.find(row => isHistoryExecutionContext(row) && !row.addomHistory.turnId && !row.addomHistory.sourceEventId)
  assert.ok(unowned)
  const diagnostics = {}, writer = writerFor(fixture, 'next')
  const selected = await bootstrapTurnHistory({ history: outgoing, providerId, model, authMethod: 'api_key', apiKey: 'synthetic',
    providerRuntimeSettings: { openai: runtimeSettings }, activeThreadId: fixture.threadId, activeTurnId: 'next',
    modelContext: { limitTokens: budget.modelWindowTokens, maxOutputTokens: budget.outputReserveTokens },
    errorDiagnostics: diagnostics, persistTimelineEvent: writer.persistTimelineEvent })
  assert.equal(diagnostics.contextSelection.checkpointId, checkpoint.id)
  assert.deepEqual(diagnostics.contextSelection.executionContextDiagnostics, { droppedUnownedNotes: 1 })
  const recorded = listTimeline(fixture.threadId, { limit: 5000 }).findLast(row => row.kind === 'chat_cost_estimate')
  assert.deepEqual(recorded.meta.contextSelection.executionContextDiagnostics, { droppedUnownedNotes: 1 })
  assert.ok(!JSON.stringify(recorded.meta.contextSelection.executionContextDiagnostics).includes('failure'))
  const final = await finalBody(selected)
  assert.ok(!final.body.includes(JSON.stringify(unowned.content).slice(1, -1)))
})
