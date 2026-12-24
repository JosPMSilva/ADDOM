import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createBaseArgs } from './chat-stream-precall-round-test-helpers.mjs'
import { FakeSocket } from './openai-websocket-runtime-test-helpers.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { installSummaryFixture, resetSummaryFixture, fixtureResponse } from './context-summary-fixture.mjs'
import { createStreamWithTools, buildAssistantToolUseMessage, buildToolResultMessage, __setCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { __setOpenAILegacyStreamFactoryForTests, __resetOpenAILegacyStreamFactoryForTests } from '../../src/main/api-clients/ai-provider-openai.mjs'
import { __setOpenAIResponsesWebSocketFactoryForTests, __resetOpenAIResponsesWebSocketFactoryForTests } from '../../src/main/api-clients/experimental/openai-websocket/openai-websocket-runtime.mjs'
import { withHistoryExecutionContext, isHistoryExecutionContext } from '../../src/common/chat/history-execution-context.mjs'
import { measureDispatchEnvelope } from '../../src/main/chat/dispatch-envelope-snapshot.mjs'
import { estimateDispatchedPromptOccupancy } from '../../src/main/chat/context-occupancy-estimator.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-compaction-integrity-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { checkpointRestore } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
const { createContinuityRuntime } = await import('../../src/main/chat/continuity/continuity-runtime.mjs')
const { preparePreCallRoundContext } = await import('../../src/main/chat/chat-stream-precall-round.mjs')
const { bootstrapTurnHistory } = await import('../../src/main/chat/chat-turn-bootstrap.mjs')
const { buildPreCallContinuityInput } = await import('../../src/main/chat/precall-continuity-input.mjs')
const { compactHistoryForContextWindow, estimateHistoryTokens } = await import('../../src/main/chat/context-compaction.mjs')
const { applyCompactionIfNeeded } = await import('../../src/main/chat/chat-compaction-events.mjs')
const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { countContextEnvelope } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { selectCheckpointDispatch } = await import('../../src/main/chat/continuity/checkpoint-dispatch.mjs')
const { captureProviderRequest } = await import('../../src/main/api-clients/provider-request-capture.mjs')
const { preparePreCallDispatchSelection } = await import('../../src/main/chat/precall-dispatch-selection.mjs')
const { prepareLocalDispatchHistory } = await import('../../src/main/chat/dispatch-envelope-precall.mjs')
const { recoverInvalidCheckpoint } = await import('../../src/main/chat/continuity/checkpoint-repair.mjs')
const { contextCompactionFailure } = await import('../../src/main/chat/continuity/compaction-failure.mjs')

const providerId = 'openai', model = 'gpt-6-luna'
// Luna's window under OpenAI's 272k input cap (openai-input-cap.mjs).
const modelContext = { limitTokens: 400000, maxOutputTokens: 128000, source: 'registry' }
const openai = { usePreviousResponseId: false, useConversationState: false, transportMode: 'responses_websocket_experimental', websocketFallbackToStream: false, websocketWarmupEnabled: false }
const tools = { read_file: toAISDKTools('ask', false).read_file }
const realFetch = globalThis.fetch
test.beforeEach(() => { installSummaryFixture(); globalThis.fetch = async () => { throw new Error('Network forbidden') } })
test.afterEach(() => { resetSummaryFixture(); __resetOpenAIResponsesWebSocketFactoryForTests(); __resetOpenAILegacyStreamFactoryForTests(); globalThis.fetch = realFetch })
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

function seed(name) {
  const { activeThread, project } = registerProject(path.join(scratch, name))
  const threadId = activeThread.id
  for (let n = 0; n < 10; n++) {
    const turnId = `old-${n}`
    const writer = createCanonicalRootEventWriter({ projectId: project.id, threadId, turnId, providerId, model })
    writer.persistTimelineEvent('user_message', { role: 'user', content: `Required user decision ${n}` })
    if (n === 0) {
      const history = [], tc = { id: 'covered-old-call', name: 'read_file', input: { path: 'COVERED_OLD_TOOL_PATH' } }
      finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [tc], usage: {} },
        errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: turnId,
        providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
      recordToolStepOutcome({ tc, result: 'COVERED_OLD_TOOL_BODY', decision: 'approved', history, threadId, turnId,
        providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
    }
    writer.commitFinalTurn({ donePayload: { full: `COVERED_OLD_PROSE_${n} ` + 'Recorded implementation observations. '.repeat(300) } })
  }
  return { threadId, projectId: project.id }
}

const sources = threadId => [{ role: 'system', content: 'You are ADDOM. Synthetic integrity fixture.', addomHistory: { hostInstructions: true } },
  ...contextSourcesToHistory(readContinuitySources({ threadId }).sources)]

function executionHistory(fixture) {
  return withHistoryExecutionContext(sources(fixture.threadId).map(row => row.role === 'assistant' && row.addomHistory?.sourceEventId
    ? { ...row, addomHistory: { ...row.addomHistory, executionNote: `EXECUTION_ROW_${row.addomHistory.sourceEventId}: ${row.addomHistory.turnId === 'old-0'
      ? 'Recorded read_file action: COVERED_OLD_TOOL_PATH; completed outcome COVERED_OLD_TOOL_BODY.' : 'No actions were recorded.'}` } } : row))
}

function assertExecutionRows(serialized, original, checkpoint, manifest = null) {
  // Notes of the summarized and kept-as-text rows are gone; later rows keep theirs.
  const evidence = original.filter(isHistoryExecutionContext), cut = checkpoint.keptThroughEventId
  const retained = evidence.filter(row => row.addomHistory.sourceEventId > cut)
  assert.ok(evidence.some(row => row.addomHistory.sourceEventId <= cut), 'the witness must contain covered execution rows')
  for (const row of evidence) {
    const id = row.addomHistory.sourceEventId
    assert.equal(serialized.includes(`EXECUTION_ROW_${id}:`), id > cut, `execution row ${id}; cut ${cut}`)
  }
  if (manifest) assert.deepEqual(manifest.filter(row => row.r === 'sx').map(row => Number(row.sourceId)),
    retained.map(row => row.addomHistory.sourceEventId))
  return retained.length
}

async function prepare(fixture, turnId, history, turnOptions = {}, overrides = {}) {
  const writer = createCanonicalRootEventWriter({ projectId: fixture.projectId, threadId: fixture.threadId, turnId, providerId, model })
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId,
    modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens })
  const { args } = createBaseArgs({ history, providerId, model, modelContext, activeThreadId: fixture.threadId,
    activeProjectId: fixture.projectId, activeTurnId: turnId, userMessage: 'CURRENT_USER_ONCE', turnOptions,
    activeToolDefinitions: tools, providerRuntimeSettings: { openai }, continuityRuntime: runtime,
    buildPreCallContinuityInput, compactHistoryForContextWindow, applyCompactionIfNeeded, estimateHistoryTokens,
    persistTimelineEvent: writer.persistTimelineEvent, ...overrides })
  const result = await preparePreCallRoundContext(args)
  return { result, args }
}

async function manualCheckpoint(fixture, overrides = {}) {
  const { result } = await prepare(fixture, 'compact', sources(fixture.threadId),
    { openai: { forceManualCompaction: true, commandOnly: true } }, overrides)
  assert.equal(result.commandOnly, true, 'the manual command must finish without a chat request')
  const checkpoint = loadContextCheckpoint({ threadId: fixture.threadId })
  assert.ok(checkpoint, 'the actual manual command must commit a canonical checkpoint')
  appendEvent(fixture.threadId, { kind: 'turn_completed', role: 'system', turnId: 'compact', content: '' })
  return checkpoint
}

async function sendFinal(fixture, prepared) {
  resetSummaryFixture()
  if (prepared.args.providerRuntimeSettings.openai.transportMode === 'responses_stream') {
    __resetOpenAILegacyStreamFactoryForTests()
    let serialized
    const observed = []
    globalThis.fetch = async (_url, init) => {
      serialized = init.body
      const response = { id: 'resp_synthetic_http', model, status: 'completed', output: [],
        usage: { input_tokens: 100, output_tokens: 2, total_tokens: 102 } }
      return new Response(`event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response })}\n\n`,
        { headers: { 'content-type': 'text/event-stream' } })
    }
    await createStreamWithTools(providerId, 'synthetic-only', prepared.args.history, {
      model, tools: prepared.args.activeToolDefinitions, providerRuntimeSettings: prepared.args.providerRuntimeSettings.openai,
      contextBudget: prepared.args.errorDiagnostics.dispatchContextBudget,
      contextOwner: { threadId: fixture.threadId, turnId: 'next' },
      requestContext: { threadId: fixture.threadId, turnId: 'next', openai: prepared.result.currentOpenAIRequestContext },
      onDispatchEnvelope: envelope => observed.push(envelope),
    }, () => {}, () => {})
    return { body: JSON.parse(serialized), serialized, envelope: observed[0] }
  }
  __resetOpenAIResponsesWebSocketFactoryForTests()
  const socket = new FakeSocket(), observed = []
  __setOpenAIResponsesWebSocketFactoryForTests(() => socket)
  __setOpenAILegacyStreamFactoryForTests(async () => { throw new Error('Unexpected stream fallback') })
  const pending = createStreamWithTools(providerId, 'synthetic-only', prepared.args.history, {
    model, tools: prepared.args.activeToolDefinitions, providerRuntimeSettings: prepared.args.providerRuntimeSettings.openai,
    contextBudget: prepared.args.errorDiagnostics.dispatchContextBudget,
    contextOwner: { threadId: fixture.threadId, turnId: 'next' }, contextRound: 1,
    requestContext: { threadId: fixture.threadId, turnId: 'next', openai: prepared.result.currentOpenAIRequestContext },
    onDispatchEnvelope: envelope => observed.push(envelope),
  }, () => {}, () => {})
  socket.emit('open')
  const serialized = socket.sent[0]
  socket.emit('message', { data: JSON.stringify({ type: 'response.completed', response: { id: 'resp_synthetic_integrity', model,
    status: 'completed', output_text: 'Done.', output: [], usage: { input_tokens: 100, output_tokens: 2, total_tokens: 102 } } }) })
  await pending
  return { body: JSON.parse(serialized), serialized, envelope: observed[0] }
}

test('manual checkpoint survives into the next final serialized WebSocket body', async t => {
  const fixture = seed('final-body'), checkpoint = await manualCheckpoint(fixture)
  __setCreateStreamWithToolsForTests(async () => assert.fail('a fitting checkpoint must not buy routine local compaction'))
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  const prepared = await prepare(fixture, 'next', sources(fixture.threadId))
  const final = await sendFinal(fixture, prepared)
  assert.equal(final.body.type, 'response.create')
  t.diagnostic(JSON.stringify({ checkpointId: checkpoint.id, requestId: final.envelope.requestId,
    selection: prepared.args.errorDiagnostics.contextSelection.status, dispatchSelection: final.envelope.checkpointSelection.status,
    envelopeHash: final.envelope.envelopeHash, finalBodyHash: createHash('sha256').update(final.serialized).digest('hex'),
    preparedCounts: checkpoint.preparedCounts || null, dispatchEstimate: final.envelope.inputTokens }))
  assert.ok(final.serialized.includes(JSON.stringify(checkpoint.summaryText).slice(1, -1)),
    'final response.create must contain the committed checkpoint summary')
  assert.ok(!final.serialized.includes('COVERED_OLD_PROSE_0'), 'covered old prose must be absent')
  assert.ok(!final.serialized.includes('COVERED_OLD_TOOL_BODY'), 'covered old tool output must be absent')
  assert.ok(!final.serialized.includes('COVERED_OLD_TOOL_PATH'), 'covered old native calls must be absent')
  assert.equal(final.serialized.split('CURRENT_USER_ONCE').length - 1, 1)
  assert.ok(final.envelope.manifest.some(entry => entry.contextKind === 'checkpoint_summary'))
  assert.equal(final.envelope.checkpointSelection?.checkpointId, checkpoint.id, 'dispatch identifies the selected canonical checkpoint')
  assert.equal(final.body.previous_response_id, undefined)
})

test('pending tool calls block the next real precall', async () => {
  const pending = seed('pending-call')
  await manualCheckpoint(pending)
  const writer = createCanonicalRootEventWriter({ ...pending, turnId: 'next', providerId, model })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'CURRENT_USER_ONCE' })
  finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [{ id: 'unfinished', name: 'read_file', input: { path: 'pending' } }], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: pending.threadId, activeTurnId: 'next',
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history: [], loop: {}, buildAssistantToolUseMessage })
  await assert.rejects(prepare(pending, 'next', sources(pending.threadId)), error => error.contextCompaction?.reason === 'incomplete_tool_batch')
})

test('automatic local compaction mid tool activity reaches the final socket with the turn as recent text', async () => {
  const fixture = seed('automatic-round')
  const writer = createCanonicalRootEventWriter({ ...fixture, turnId: 'next', providerId, model })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'CURRENT_USER_ONCE' })
  const history = sources(fixture.threadId), tc = { id: 'auto-current-call', name: 'read_file', input: { path: 'AUTO_CURRENT_PATH' } }
  finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [tc], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: fixture.threadId, activeTurnId: 'next',
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: 'AUTO_CURRENT_RESULT', decision: 'approved', history, threadId: fixture.threadId, turnId: 'next',
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage, stepId: 'auto-step',
    toolResultMedia: { type: 'image', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS9kAAAAASUVORK5CYII=', mediaType: 'image/png' } })
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens, configuredTriggerTokens: 15000,
    compactionTriggerTokens: 15000, persistTimelineEvent: writer.persistTimelineEvent })
  const prepared = await prepare(fixture, 'next', history, {}, { round: 2, continuityRuntime: runtime,
    providerRuntimeSettings: { openai: { ...openai, usePreviousResponseId: true, store: true, autoCompactTokenLimit: 15000 } },
    resolveOpenAIThreadContinuation: () => ({ previousResponseId: 'resp_before_local_checkpoint', conversationId: '' }) })
  const checkpoint = loadContextCheckpoint({ threadId: fixture.threadId })
  assert.ok(checkpoint, 'an automatic local checkpoint must actually commit')
  assert.equal(checkpoint.trigger, 'automatic')
  const final = await sendFinal(fixture, prepared)
  assert.ok(!final.body.previous_response_id, 'a new local checkpoint must replace the old server response chain')
  assert.ok(final.serialized.includes(checkpoint.summaryText.split('\n')[0]))
  assert.ok(!final.serialized.includes('COVERED_OLD_PROSE_0'))
  assert.ok(final.serialized.includes('AUTO_CURRENT_RESULT'))
  // The checkpoint: the compacted current call is recent text; its image bytes are not carried.
  assert.ok(final.serialized.includes('Tool call: read_file('))
  assert.ok(!final.serialized.includes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS9kAAAAASUVORK5CYII='))
  assert.equal(final.envelope.checkpointSelection?.checkpointId, checkpoint.id)
})

test('bootstrap prices and returns the same authoritative checkpoint history', async () => {
  const fixture = seed('estimate-alignment'), checkpoint = await manualCheckpoint(fixture)
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  const events = []
  const history = await bootstrapTurnHistory({ history: sources(fixture.threadId), modelContext, providerId, model,
    providerRuntimeSettings: { openai }, activeThreadId: fixture.threadId, activeTurnId: 'next', activeToolDefinitions: tools,
    modeSystemPrompt: 'You are ADDOM. Synthetic integrity fixture.', send: (channel, payload) => events.push({ channel, payload }) })
  assert.ok(history.some(row => row.addomContext?.summaryText === checkpoint.summaryText), 'returned history must be the priced checkpoint selection')
  const estimate = events.find(event => event.channel === 'chat:cost-estimate').payload
  assert.equal(estimate.estimatedInputTokens, countContextEnvelope(history, tools, { providerId, model }))
  const prepared = await prepare(fixture, 'next', history), final = await sendFinal(fixture, prepared)
  assert.equal(final.envelope.inputTokens, estimate.estimatedInputTokens)
})

test('bootstrap and precall project without a checkpoint under the same refreshed destination budget', async () => {
  const fixture = seed('bootstrap-budget'), history = sources(fixture.threadId), diagnostics = {}, calls = []
  const route = { providerId: 'anthropic', model: 'claude-sonnet-4-6', apiKey: 'synthetic', authMethod: 'api_key',
    providerRuntimeSettings: { anthropic: {} },
    modelContext: { limitTokens: 200000, maxOutputTokens: 2000 }, activeThreadId: fixture.threadId, activeTurnId: 'next',
    activeToolDefinitions: tools,
    resolveLearnedBudgetProfile: async args => { calls.push(args); return { inputTpmLimit: 30000, lastObservedAt: Date.now(),
      profileSource: 'observed_headers', confidence: 'observed_stable' } } }
  const bootstrapped = await bootstrapTurnHistory({ ...route, history, errorDiagnostics: diagnostics })
  const roundHistory = structuredClone(bootstrapped), roundDiagnostics = {}
  const round = await preparePreCallDispatchSelection({ ...route, history: roundHistory, turnOptions: {}, round: 1,
    rollingUsage: {}, buildPreCallContinuityInput, errorDiagnostics: roundDiagnostics })
  assert.equal(calls.length, 2, 'both boundaries refresh the credential-scoped budget')
  assert.deepEqual(calls[0], calls[1])
  assert.equal(round.destinationContextBudget.inputCeilingTokens, 20000)
  assert.deepEqual(diagnostics.dispatchContextBudget, round.destinationContextBudget)
  assert.deepEqual(bootstrapped, roundHistory, 'the same tools and budget produce the same projected history')
})

test('three consecutive checkpoints remain selected after a clean process restart', async () => {
  const fixture = seed('three-and-restart'), ids = []
  for (let generation = 1; generation <= 3; generation++) {
    if (generation > 1) for (let n = 0; n < 10; n++) {
      const turnId = `generation-${generation}-${n}`
      appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId, content: `Keep generation ${generation} decision ${n}` })
      appendEvent(fixture.threadId, { kind: 'assistant_message', role: 'assistant', turnId,
        content: `GENERATION_${generation}_OLD_${n} ` + 'Recorded implementation observations. '.repeat(300) })
    }
    installSummaryFixture()
    const checkpoint = await manualCheckpoint(fixture)
    ids.push(checkpoint.id)
    const prepared = await prepare(fixture, 'next', [...sources(fixture.threadId), { role: 'user', content: 'CURRENT_USER_ONCE' }])
    const final = await sendFinal(fixture, prepared)
    assert.equal(final.envelope.checkpointSelection?.checkpointId, checkpoint.id)
    assert.ok(!final.serialized.includes('COVERED_OLD_PROSE_0'))
    if (generation > 1) assert.ok(!final.serialized.includes(`GENERATION_${generation}_OLD_0`))
  }
  assert.equal(new Set(ids).size, 3)
  closeDb()
  const child = JSON.parse(execFileSync(process.execPath, ['tests/helpers/checkpoint-restart-probe.mjs', fixture.threadId],
    { cwd: process.cwd(), env: { ...process.env, ADDOM_USER_DATA_PATH: scratch }, encoding: 'utf8' }))
  assert.equal(child.checkpointId, ids[2])
  assert.equal(child.oldSentinelPresent, false)
  assert.equal(child.summaryPresent, true)
  assert.equal(child.currentInputOccurrences, 1)
})

test('an invalid checkpoint is never sent: dispatch rebuilds it from saved sources first', async () => {
  const fixture = seed('invalid'), checkpoint = await manualCheckpoint(fixture)
  getDb().prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(checkpoint.id)
  await prepare(fixture, 'next', sources(fixture.threadId))
  const head = loadContextCheckpoint({ threadId: fixture.threadId })
  assert.notEqual(head.id, checkpoint.id)
  assert.equal(head.replacesCheckpointId, checkpoint.id)
})

test('canonical selection distinguishes missing, restored and intentional usable-budget expansion', async () => {
  const fixture = seed('selection-states')
  const budget = { modelWindowTokens: 400000, outputReserveTokens: 80000, inputCeilingTokens: 231000 }
  assert.equal(checkpointRestore(sources(fixture.threadId), { threadId: fixture.threadId, contextBudget: budget }).status, 'unavailable')
  // Built on a smaller window (gate 231k), so Luna's usual 272k gate below is a deliberate upshift.
  await manualCheckpoint(fixture, { modelContext: { ...modelContext, limitTokens: 300000 } })
  const restore = inputCeilingTokens => checkpointRestore(sources(fixture.threadId), { threadId: fixture.threadId,
    providerId, model, contextBudget: { ...budget, inputCeilingTokens } })
  assert.equal(restore(231000).selectionStatus, 'restored')
  const wider = restore(240000)
  assert.equal(wider.selectionStatus, 'rebased')
  assert.ok(wider.messages.some(row => String(row.content).includes('COVERED_OLD_PROSE_0')))
  for (const route of [{ providerId, model }, { providerId: 'deepseek', model: 'deepseek-chat' }]) {
    const same = checkpointRestore(sources(fixture.threadId), { threadId: fixture.threadId, ...route,
      contextBudget: { ...budget, inputCeilingTokens: 400000, outputReserveTokens: 169000 } })
    assert.equal(same.selectionStatus, 'restored', 'provider changes at the same usable window reuse checked coverage')
    const smaller = checkpointRestore(sources(fixture.threadId), { threadId: fixture.threadId, ...route,
      contextBudget: { ...budget, outputReserveTokens: 250000 } })
    assert.equal(smaller.selectionStatus, 'restored', 'a larger output reserve must not recover covered raw sources')
  }
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  const rebased = await prepare(fixture, 'next', sources(fixture.threadId))
  const final = await sendFinal(fixture, rebased)
  assert.equal(final.envelope.checkpointSelection.status, 'rebased')
  assert.ok(final.serialized.includes('COVERED_OLD_PROSE_0'), 'the deliberate upshift is explicit at the final boundary')
})

test('a post-checkpoint current native tool batch survives round-two dispatch', async () => {
  const fixture = seed('current-tools')
  await manualCheckpoint(fixture)
  const writer = createCanonicalRootEventWriter({ projectId: fixture.projectId, threadId: fixture.threadId, turnId: 'next', providerId, model })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'CURRENT_USER_ONCE' })
  const history = [], tc = { id: 'current-call', name: 'read_file', input: { path: 'CURRENT_TOOL_PATH' } }
  finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [tc], usage: {}, reasoning: 'Current round reasoning.' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: fixture.threadId, activeTurnId: 'next',
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  recordToolStepOutcome({ tc, result: 'CURRENT_TOOL_RESULT', decision: 'approved', history, threadId: fixture.threadId, turnId: 'next',
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  const prepared = await prepare(fixture, 'next', sources(fixture.threadId), {}, { round: 2 })
  const final = await sendFinal(fixture, prepared)
  assert.ok(final.body.input.some(row => row.type === 'function_call' && row.call_id === 'current-call'))
  assert.ok(final.body.input.some(row => row.type === 'function_call_output' && row.call_id === 'current-call'))
  assert.ok(final.serialized.includes('CURRENT_TOOL_RESULT'))
  assert.ok(!final.serialized.includes('COVERED_OLD_TOOL_BODY'))
})

test('changed schemas are revalidated and counter capture matches the final socket input', async t => {
  const fixture = seed('changed-tools'), checkpoint = await manualCheckpoint(fixture)
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  const changedTools = { read_file: { ...tools.read_file, description: 'A new schema description after the checkpoint' } }
  const prepared = await prepare(fixture, 'next', sources(fixture.threadId), {}, { activeToolDefinitions: changedTools })
  const final = await sendFinal(fixture, prepared)
  const captured = await captureProviderRequest({ providerId, model, apiKey: 'synthetic', messages: prepared.args.history,
    tools: changedTools, providerRuntimeSettings: openai,
    requestContext: { openai: prepared.result.currentOpenAIRequestContext } })
  assert.ok(captured, 'the real SDK count probe is captured without a network send')
  assert.deepEqual(captured.body.input, final.body.input)
  assert.deepEqual(captured.body.tools, final.body.tools)
  assert.equal(captured.body.instructions, final.body.instructions)
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  t.diagnostic(JSON.stringify({ checkpointId: checkpoint.id, requestId: final.envelope.requestId,
    finalInputHash: hash(final.body.input), counterInputHash: hash(captured.body.input), toolsHash: hash(final.body.tools),
    envelopeHash: final.envelope.envelopeHash, preparedSelection: prepared.args.errorDiagnostics.contextSelection.status }))
  assert.equal(final.body.tools[0].description, changedTools.read_file.description)
  assert.equal(final.envelope.checkpointSelection.checkpointId, checkpoint.id)
})

test('execution evidence is covered source data and grows only with the uncovered tail in final WebSocket requests', async t => {
  const fixture = seed('execution-growth'), summaryRequests = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => { summaryRequests.push(JSON.stringify(messages)); return fixtureResponse(messages) })
  const checkpoint = await manualCheckpoint(fixture, { history: executionHistory(fixture) })
  assert.ok(summaryRequests.some(text => text.includes('COVERED_OLD_TOOL_BODY')), 'the summary job receives canonical model-visible tool outcomes')
  assert.ok(summaryRequests.some(text => text.includes('COVERED_OLD_TOOL_PATH')), 'the summary job receives the captured tool action')
  let initial
  for (let k = 0; k < 4; k++) {
    if (k) {
      const writer = createCanonicalRootEventWriter({ ...fixture, turnId: `growth-${k}`, providerId, model })
      writer.persistTimelineEvent('user_message', { role: 'user', content: `Growth request ${k}` })
      writer.commitFinalTurn({ donePayload: { full: `Growth answer ${k}` } })
    }
    appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
    const history = executionHistory(fixture), prepared = await prepare(fixture, 'next', structuredClone(history))
    const captured = await captureProviderRequest({ providerId, model, apiKey: 'synthetic', messages: prepared.args.history,
      tools, providerRuntimeSettings: openai, requestContext: { openai: prepared.result.currentOpenAIRequestContext } })
    const final = await sendFinal(fixture, prepared)
    const kept = assertExecutionRows(final.serialized, history, checkpoint, final.envelope.manifest)
    assert.equal(final.serialized.split('ADDOM prior-turn context').length - 1, kept)
    initial ??= kept
    assert.equal(kept, initial + k)
    assert.equal(loadContextCheckpoint({ threadId: fixture.threadId }).id, checkpoint.id)
    assert.deepEqual(captured.body.input, final.body.input)
    assert.equal(captured.body.instructions, final.body.instructions)
    assert.equal(final.envelope.envelopeHash, measureDispatchEnvelope({ messages: prepared.args.history, tools, providerId, model }).envelopeHash)
    const meter = estimateDispatchedPromptOccupancy({ history: prepared.args.history, activeToolDefinitions: tools, providerId, model })
    assert.equal(meter.tokenEstimate, final.envelope.inputTokens)
    t.diagnostic(JSON.stringify({ scenario: 'execution-context-growth', k, checkpointId: checkpoint.id, throughEventId: checkpoint.throughEventId,
      requestId: final.envelope.requestId, keptExecutionRows: kept, envelopeHash: final.envelope.envelopeHash,
      finalInputHash: createHash('sha256').update(JSON.stringify(final.body.input)).digest('hex'),
      counterInputHash: createHash('sha256').update(JSON.stringify(captured.body.input)).digest('hex'), meterTokens: meter.tokenEstimate }))
    for (const note of prepared.args.history.filter(isHistoryExecutionContext)) assert.ok(prepared.args.history.some(row =>
      !isHistoryExecutionContext(row) && row.addomHistory?.turnId === note.addomHistory.turnId
      && row.addomHistory?.sourceEventId === note.addomHistory.sourceEventId), 'uncovered note keeps its source and turn attachment')
  }
})

for (const repair of [false, true]) test(`a fresh current-turn tool image stays live after restoration until a rebuild covers it, repair=${repair}`, async () => {
  const fixture = seed(`live-image-${repair}`)
  const checkpoint = await manualCheckpoint(fixture)
  const writer = createCanonicalRootEventWriter({ ...fixture, turnId: 'next', providerId, model })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'CURRENT_USER_ONCE' })
  const history = sources(fixture.threadId), tc = { id: 'fresh-image', name: 'read_file', input: { path: 'synthetic.png' } }
  finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [tc], usage: {} },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: fixture.threadId, activeTurnId: 'next',
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS9kAAAAASUVORK5CYII='
  recordToolStepOutcome({ tc, result: 'FRESH_IMAGE_TEXT', decision: 'approved', history, threadId: fixture.threadId, turnId: 'next',
    stepId: 'fresh-image-step', sequence: 1,
    providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage,
    toolResultMedia: { type: 'image', data: image, mediaType: 'image/png' } })
  const overrides = { round: 2 }
  if (repair) {
    getDb().prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(checkpoint.id)
    overrides.continuityRuntime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
      modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens,
      onCompactionChoice: async state => ({ jobId: state.id, action: 'rebuild_from_saved_sources' }) })
  }
  const prepared = await prepare(fixture, 'next', history, {}, overrides)
  const final = await sendFinal(fixture, prepared)
  // A rebuild covers the current turn too, so its image becomes recent text.
  assert.equal(final.serialized.includes(image), !repair, 'the model sees fresh live media until a checkpoint covers it')
  assert.ok(final.serialized.includes('FRESH_IMAGE_TEXT'))
  assert.ok(!final.serialized.includes('COVERED_OLD_PROSE_0'))
})

test('an archived current-turn tool image stays in every later round of the turn', async () => {
  const fixture = seed('live-image-rounds')
  await manualCheckpoint(fixture)
  const writer = createCanonicalRootEventWriter({ ...fixture, turnId: 'next', providerId, model })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'CURRENT_USER_ONCE' })
  const step = (history, tc, sequence, extra) => {
    finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [tc], usage: {} },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: fixture.threadId, activeTurnId: 'next',
      providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history, loop: {}, buildAssistantToolUseMessage })
    recordToolStepOutcome({ tc, result: `${tc.id}_TEXT`, decision: 'approved', history, threadId: fixture.threadId, turnId: 'next',
      stepId: `${tc.id}-step`, sequence, providerId, model, persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage, ...extra })
  }
  const image = 'A'.repeat(70000)
  // The recorded pointer is normalized (field order, extra fields), so the
  // assembled part no longer carries the live pointers that built its text.
  let history = sources(fixture.threadId)
  step(history, { id: 'shot', name: 'read_file', input: { path: 'synthetic.png' } }, 1, {
    toolResultMedia: { type: 'image', data: image, mediaType: 'image/png' },
    executionFacts: [{ version: 1, type: 'source_archive', payload: { kind: 'image', sourceId: 'attachment:att_x', attachmentId: 'att_x',
      mediaType: 'image/png', description: 'Recorded tool capture', originTurn: 'next', sizeBytes: 52000, contentHash: 'abc' } }] })
  for (const round of [2, 3, 4]) {
    const prepared = await prepare(fixture, 'next', history, {}, { round })
    assert.ok((await sendFinal(fixture, prepared)).serialized.includes(image), `round ${round} still sends the image`)
    history = prepared.args.history
    step(history, { id: `read-${round}`, name: 'read_file', input: { path: `${round}.txt` } }, round, {})
  }
})

for (const switched of [false, true]) {
  test(`checkpoint tail overflow remains usable, smaller window=${switched}`, async () => {
    const smaller = { limitTokens: 20000, maxOutputTokens: 2000, source: 'synthetic' }
    const fixture = seed(`overflow-${switched}`)
    const original = await manualCheckpoint(fixture, switched ? {} : { modelContext: smaller })
    const summaryRequests = []
    __setCreateStreamWithToolsForTests(async (_p, _key, messages) => {
      summaryRequests.push(JSON.stringify(messages))
      return fixtureResponse(messages)
    })
    for (let n = 0; n < 6; n++) {
      const writer = createCanonicalRootEventWriter({ ...fixture, turnId: `tail-${n}`, providerId, model })
      writer.persistTimelineEvent('user_message', { role: 'user', content: `Retain tail decision ${n}` })
      writer.commitFinalTurn({ donePayload: { full: `UNCOVERED_TAIL_${n} ` + 'Additional implementation observations. '.repeat(300) } })
    }
    appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
    const selected = selectCheckpointDispatch(sources(fixture.threadId), { providerId, model, authMethod: 'api_key',
      threadId: fixture.threadId, activeTurnId: 'next', tools, contextBudget: { modelWindowTokens: 20000, inputCeilingTokens: 15000 } })
    assert.equal(selected.selection.status, 'needs_reduction')
    assert.ok(selected.history.some(row => row.addomContext?.checkpointId === original.id), 'the reduction input keeps the checkpoint')
    assert.ok(!JSON.stringify(selected.history).includes('COVERED_OLD_PROSE_0'), 'oversized selection must never fall back to covered originals')
    const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
      modelLimit: smaller.limitTokens, modelMaxOutputTokens: smaller.maxOutputTokens })
    const prepared = await prepare(fixture, 'next', sources(fixture.threadId), {}, { modelContext: smaller, continuityRuntime: runtime })
    const final = await sendFinal(fixture, prepared)
    assert.ok(final.envelope.checkpointSelection?.checkpointId)
    assert.ok(!final.serialized.includes('COVERED_OLD_PROSE_0'))
    assert.ok(final.envelope.inputTokens <= prepared.args.errorDiagnostics.dispatchContextBudget.inputCeilingTokens)
    assert.equal(final.serialized.split('CURRENT_USER_ONCE').length - 1, 1)
    const child = loadContextCheckpoint({ threadId: fixture.threadId })
    assert.notEqual(child.id, original.id, 'overflow must get a safe new checkpoint')
    assert.equal(child.parentId, original.id)
    // The earlier summary stays as the first section, as written; the new section is written
    // without it in view.
    assert.ok(!summaryRequests.some(request => request.includes(JSON.stringify(original.summaryText).slice(1, -1))), 'the segment request leaves the earlier summary out')
    assert.deepEqual(child.sections.map(section => section.text), [original.summaryText, child.sections[1].text])
    assert.ok(final.serialized.includes(JSON.stringify(child.summaryText).slice(1, -1)))
    assert.ok(child.preparedCounts?.before && child.preparedCounts?.after, 'the regular compaction notice retains the prepared pair')
  })
}

// A failed automatic compaction is the turn's error. The checkpoint head and every saved source
// stay exactly as they were.
test('failed checkpoint safety reduction preserves the head and saved sources and fails the turn', async () => {
  const fixture = seed('overflow-failure'), original = await manualCheckpoint(fixture)
  for (let n = 0; n < 6; n++) {
    const writer = createCanonicalRootEventWriter({ ...fixture, turnId: `tail-${n}`, providerId, model })
    writer.persistTimelineEvent('user_message', { role: 'user', content: `Retain tail decision ${n}` })
    writer.commitFinalTurn({ donePayload: { full: 'UNCOVERED_FAILURE_EVIDENCE ' + 'Additional implementation observations. '.repeat(300) } })
  }
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  const sourcesBefore = getDb().prepare('SELECT event_id,source_json FROM continuity_event_sources WHERE thread_id=?').all(fixture.threadId)
  __setCreateStreamWithToolsForTests(async () => { throw Object.assign(new Error('Synthetic authentication failure'), { status: 401 }) })
  const smaller = { limitTokens: 20000, maxOutputTokens: 2000 }
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: 20000, modelMaxOutputTokens: 2000 })
  const notices = []
  await assert.rejects(prepare(fixture, 'next', sources(fixture.threadId), {}, { modelContext: smaller, continuityRuntime: runtime,
    persistTimelineEvent: (kind, row) => { notices.push({ kind, row }); return {} } }), error => error.contextCompaction?.state === 'failed')
  assert.equal(notices.some(e => e.kind === 'context_compacted'), false, 'a failed summary is never a checkpoint')
  assert.equal(loadContextCheckpoint({ threadId: fixture.threadId }).id, original.id)
  for (const source of sourcesBefore) assert.equal(getDb().prepare('SELECT source_json FROM continuity_event_sources WHERE thread_id=? AND event_id=?')
    .get(fixture.threadId, source.event_id).source_json, source.source_json)
})

test('an invalid checkpoint is rebuilt in the same conversation without deleting evidence', async () => {
  const fixture = seed('checkpoint-repair'), damaged = await manualCheckpoint(fixture)
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  getDb().prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(damaged.id)
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens })
  const diagnostics = {}, history = await bootstrapTurnHistory({ history: sources(fixture.threadId), providerId, model,
    authMethod: 'api_key', apiKey: 'synthetic', modelContext, providerRuntimeSettings: { openai },
    activeThreadId: fixture.threadId, activeTurnId: 'next', activeToolDefinitions: tools, continuityRuntime: runtime,
    errorDiagnostics: diagnostics })
  const repaired = loadContextCheckpoint({ threadId: fixture.threadId })
  assert.notEqual(repaired.id, damaged.id)
  assert.equal(repaired.parentId, null, 'a repaired head never depends on an invalid parent')
  assert.equal(repaired.replacesCheckpointId, damaged.id)
  assert.equal(getDb().prepare('SELECT checkpoint_json FROM continuity_checkpoints WHERE id=?').get(damaged.id).checkpoint_json, '{}')
  const prepared = await prepare(fixture, 'next', history, {}, { continuityRuntime: runtime })
  const final = await sendFinal(fixture, prepared)
  assert.equal(final.envelope.checkpointSelection.checkpointId, repaired.id)
  assert.ok(!final.serialized.includes('COVERED_OLD_PROSE_0'))
  assert.equal(final.serialized.split('CURRENT_USER_ONCE').length - 1, 1)
})

for (const problem of ['budget', 'pending', 'mandatory']) test(`${problem} restore block is the turn's error without a paid checkpoint rebuild`, async () => {
  const fixture = seed(`checkpoint-not-damaged-${problem}`), checkpoint = await manualCheckpoint(fixture)
  if (problem === 'pending') {
    const writer = createCanonicalRootEventWriter({ projectId: fixture.projectId, threadId: fixture.threadId, turnId: 'next', providerId, model })
    finalizeProviderModelRound({ streamResult: { text: '', toolCalls: [{ id: 'still-pending', name: 'read_file', input: { path: 'pending.txt' } }], usage: {} },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: fixture.threadId, activeTurnId: 'next',
      providerId, model, persistTimelineEvent: writer.persistTimelineEvent, history: [], loop: {}, buildAssistantToolUseMessage })
  }
  const history = sources(fixture.threadId)
  const contextBudget = { modelWindowTokens: problem === 'budget' ? 0 : 20000, outputReserveTokens: 2000 }
  if (problem === 'mandatory') history[0].content = 'Required system instructions. '.repeat(10000)
  const reason = { budget: 'context_budget_unavailable', pending: 'incomplete_tool_batch', mandatory: 'required_context_exceeds_window' }[problem]
  assert.throws(() => selectCheckpointDispatch(history, { ...routeForRepair(fixture), contextBudget }),
    error => error.contextCompaction?.reason === reason, 'the real selector must produce this non-damage reason')
  const saved = JSON.stringify(history)
  let summaryCalls = 0
  __setCreateStreamWithToolsForTests(async () => { summaryCalls++; assert.fail('no summary request may be made for a non-damage restore block') })
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: 20000, modelMaxOutputTokens: 2000 })
  await assert.rejects(prepareLocalDispatchHistory(history, { providerId, model, authMethod: 'api_key', providerRuntimeSettings: { openai },
    activeToolDefinitions: tools, destinationContextBudget: contextBudget, activeThreadId: fixture.threadId, activeTurnId: 'next', continuityRuntime: runtime }), error => {
    assert.equal(error.contextCompaction?.reason, reason)
    return true
  })
  assert.equal(summaryCalls, 0)
  assert.equal(JSON.stringify(history), saved)
  assert.equal(loadContextCheckpoint({ threadId: fixture.threadId }).id, checkpoint.id)
})

function routeForRepair(fixture) {
  return { threadId: fixture.threadId, activeTurnId: 'next', providerId, model, authMethod: 'api_key', providerRuntimeSettings: { openai }, tools }
}

for (const reason of ['context_budget_unavailable', 'incomplete_tool_batch', 'context_source_pending',
  'tool_result_projection_requires_reassembly', 'unknown_restore_reason']) test(`repair eligibility rejects ${reason} even when saved sources now assemble`, async () => {
  const fixture = seed(`repair-eligibility-${reason}`), checkpoint = await manualCheckpoint(fixture)
  // Exercise the recovery boundary independently: source availability or the
  // route budget can change after selection fails. Reassembly is not evidence
  // that the checkpoint itself is damaged, even when it succeeds now.
  const failure = contextCompactionFailure({ status: 'blocked', reason })
  await assert.rejects(recoverInvalidCheckpoint(sources(fixture.threadId), failure, { ...routeForRepair(fixture),
    contextBudget: { modelWindowTokens: 1050000, outputReserveTokens: 128000 } },
  async () => assert.fail('non-damage failures cannot authorize a paid rebuild')), error => error.contextCompaction?.reason === reason)
  assert.equal(loadContextCheckpoint({ threadId: fixture.threadId }).id, checkpoint.id)
})

test('missing saved tool evidence fails the turn with its gaps instead of a rebuild', async () => {
  const fixture = seed('irretrievable-saved-source'), checkpoint = await manualCheckpoint(fixture)
  getDb().prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(checkpoint.id)
  appendEvent(fixture.threadId, { kind: 'tool_result', role: 'tool', turnId: 'lost-tool', content: 'Display text is not model-visible evidence',
    meta: { toolName: 'read_file' } })
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens })
  __setCreateStreamWithToolsForTests(async () => assert.fail('missing evidence cannot be reconstructed by a summary request'))
  await assert.rejects(prepare(fixture, 'next', sources(fixture.threadId), {}, { continuityRuntime: runtime }), error => {
    assert.equal(error.contextCompaction?.reason, 'context_source_gaps')
    assert.ok(error.contextCompaction.gaps.some(gap => gap.code === 'model_visible_evidence_unavailable'))
    return true
  })
  assert.equal(getDb().prepare('SELECT id AS checkpoint_id FROM continuity_checkpoints WHERE thread_id=? ORDER BY rowid DESC LIMIT 1').get(fixture.threadId).checkpoint_id, checkpoint.id)
})

test('later-round checkpoint repair uses the resolved summary request ceiling', async () => {
  const fixture = seed('repair-summary-ceiling'), checkpoint = await manualCheckpoint(fixture)
  getDb().prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(checkpoint.id)
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens })
  const recover = runtime.recoverCheckpoint, summarySizes = []
  runtime.recoverCheckpoint = (history, error, options) => {
    assert.equal(options.summaryInputCeilingTokens, 20000)
    return recover(history, error, options)
  }
  __setCreateStreamWithToolsForTests(async (_provider, _key, messages) => {
    summarySizes.push(countContextEnvelope(messages, {}))
    return fixtureResponse(messages)
  })
  await prepare(fixture, 'next', sources(fixture.threadId), {}, { round: 2, continuityRuntime: runtime,
    promptBudgetProfile: { localPreflightInputCeilingTokens: 20000 } })
  assert.ok(summarySizes.length > 0)
  assert.ok(summarySizes.every(size => size <= 20000), JSON.stringify(summarySizes))
})

for (const [label, limits, apiKey, reason] of [
  ['no room for a summary reply', { modelLimit: modelContext.limitTokens, modelMaxOutputTokens: 32 }, 'synthetic', 'summary_limits_unavailable'],
  ['a window the conversation to summarize cannot fit', { modelLimit: 900, modelMaxOutputTokens: 300 }, 'synthetic', 'summary_input_exceeds_window'],
  ['no usable route', { modelLimit: modelContext.limitTokens, modelMaxOutputTokens: modelContext.maxOutputTokens }, '', 'summary_route_unavailable'],
]) test(`a rebuild with ${label} is the turn's error and the damaged head is never sent`, async () => {
  const fixture = seed(`repair-infeasible-${reason}`), damaged = await manualCheckpoint(fixture)
  getDb().prepare("UPDATE continuity_checkpoints SET checkpoint_json='{}' WHERE id=?").run(damaged.id)
  __setCreateStreamWithToolsForTests(async () => assert.fail('an impossible rebuild sends nothing'))
  const runtime = createContinuityRuntime({ providerId, authMethod: 'api_key', threadId: fixture.threadId, turnId: 'next',
    modelLimit: limits.modelLimit, modelMaxOutputTokens: limits.modelMaxOutputTokens })
  const failure = contextCompactionFailure({ status: 'blocked', reason: 'context_checkpoint_read_failed' })
  await assert.rejects(runtime.recoverCheckpoint(sources(fixture.threadId), failure, { ...routeForRepair(fixture), apiKey, activeToolDefinitions: tools,
    contextBudget: { modelWindowTokens: limits.modelLimit, outputReserveTokens: Math.min(limits.modelMaxOutputTokens, 128000) } }),
  error => error.contextCompaction?.reason === reason)
  assert.equal(getDb().prepare('SELECT id AS checkpoint_id FROM continuity_checkpoints WHERE thread_id=? ORDER BY rowid DESC LIMIT 1').get(fixture.threadId).checkpoint_id, damaged.id)
})

// The checkpoint is built on Luna, whose gate is OpenAI's 272k cap. These routes get a window whose
// gate is the same 272k (less 20% output and 3% safety reserve), so they reuse the checkpoint as is.
const PARITY_WINDOW = 353_246
const localProviderRoutes = [
  { providerId: 'gemini', model: 'gemini-3.1-pro-preview' },
  { providerId: 'deepseek', model: 'deepseek-chat' },
  { providerId: 'mistral', model: 'mistral-large-latest' },
  { providerId: 'anthropic', model: 'claude-sonnet-4-6', providerRuntimeSettings: { anthropic: {} } },
]
for (const route of localProviderRoutes) test(`provider parity: ${route.providerId} sends the selected checkpoint in its real HTTP body`, async t => {
  const fixture = seed(`parity-${route.providerId}`), checkpoint = await manualCheckpoint(fixture, { history: executionHistory(fixture) })
  appendEvent(fixture.threadId, { kind: 'user_message', role: 'user', turnId: 'next', content: 'CURRENT_USER_ONCE' })
  const runtime = createContinuityRuntime({ providerId: route.providerId, authMethod: 'api_key', threadId: fixture.threadId,
    turnId: 'next', modelLimit: PARITY_WINDOW, modelMaxOutputTokens: modelContext.maxOutputTokens })
  const original = executionHistory(fixture)
  const prepared = await prepare(fixture, 'next', structuredClone(original), {},
    { ...route, continuityRuntime: runtime, modelContext: { ...modelContext, limitTokens: PARITY_WINDOW } })
  resetSummaryFixture()
  const bodies = [], receipts = []
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    let frames
    if (route.providerId === 'gemini') frames = [JSON.stringify({ candidates: [{ index: 0,
      content: { role: 'model', parts: [{ text: 'Done.' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 2, totalTokenCount: 102 } })]
    else if (route.providerId === 'anthropic') frames = [
      { type: 'message_start', message: { id: 'msg_synthetic', type: 'message', role: 'assistant', content: [], model: route.model,
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done.' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ].map(value => `event: ${value.type}\ndata: ${JSON.stringify(value)}`)
    else frames = [JSON.stringify({ id: 'chatcmpl_synthetic', model: route.model, created: 1,
      choices: [{ index: 0, delta: { role: 'assistant', content: 'Done.' }, finish_reason: null }] }),
      JSON.stringify({ id: 'chatcmpl_synthetic', model: route.model, created: 1, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 100, completion_tokens: 2, total_tokens: 102 } }), '[DONE]']
    const stream = route.providerId === 'anthropic' ? frames.join('\n\n') : frames.map(frame => `data: ${frame}`).join('\n\n')
    return new Response(stream + '\n\n', { headers: { 'content-type': 'text/event-stream' } })
  }
  const response = await createStreamWithTools(route.providerId, 'synthetic-only', prepared.args.history, {
    model: route.model, tools, providerRuntimeSettings: route.providerRuntimeSettings?.[route.providerId] || {},
    contextBudget: prepared.args.errorDiagnostics.dispatchContextBudget, contextOwner: { threadId: fixture.threadId, turnId: 'next' },
    requestContext: { threadId: fixture.threadId, turnId: 'next' }, onDispatchEnvelope: receipt => receipts.push(receipt),
  }, () => {}, () => {})
  assert.equal(bodies.length, 1)
  const serialized = JSON.stringify(bodies[0])
  assertExecutionRows(serialized, original, checkpoint, receipts[0].manifest)
  assert.ok(serialized.includes(JSON.stringify(checkpoint.summaryText).slice(1, -1)))
  assert.ok(!serialized.includes('COVERED_OLD_PROSE_0'))
  assert.ok(!serialized.includes('COVERED_OLD_TOOL_BODY'))
  assert.equal(serialized.split('CURRENT_USER_ONCE').length - 1, 1)
  assert.equal(receipts[0].checkpointSelection.checkpointId, checkpoint.id)
  assert.ok(response.usage.inputTokens > 0, 'the same request receives synthetic provider usage')
  t.diagnostic(JSON.stringify({ providerId: route.providerId, model: route.model, checkpointId: checkpoint.id,
    requestId: receipts[0].requestId, bodyHash: createHash('sha256').update(serialized).digest('hex'), responseInputTokens: response.usage.inputTokens }))
})
