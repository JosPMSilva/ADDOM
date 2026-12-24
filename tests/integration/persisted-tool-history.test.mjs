import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tool-history-'))
process.env.ADDOM_USER_DATA_PATH = fixture
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { buildAssistantToolUseMessage, buildToolResultMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { recordToolStepOutcome } = await import('../../src/main/chat/chat-turn-events.mjs')
const { applyLocalCompactionHistory, buildLocalHistorySummary, restoreLocalCompactionHistory } = await import('../../src/main/chat/local-compaction-history.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')
const { finalizeProviderModelRound } = await import('../../src/main/chat/chat-stream-model-step.mjs')
const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
const { sanitizeHistoryMessageForModel } = await import('../../src/renderer/components/chat/chat-panel-attachment-utils.mjs')
const { applyPersistedToolHistory, snapshotModelToolMessage } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { withHistoryExecutionContext, isHistoryExecutionContext } = await import('../../src/common/chat/history-execution-context.mjs')

test.after(() => { closeDb(); fs.rmSync(fixture, { recursive: true, force: true }) })
const options = { providerId: 'openai', model: 'gpt-6-luna', authMethod: 'api_key' }
const call = { id: 'call_read', name: 'read_file', input: { filePath: 'src/invoice.js' } }
const assistant = buildAssistantToolUseMessage('Reading the invoice.', [call], { includeReasoningPart: false })
const result = buildToolResultMessage(call.id, call.name, 'export const invoice = 101;')
const history = [
  { role: 'user', content: 'Read invoice', addomHistory: { turnId: 'old' } },
  { role: 'assistant', content: 'I read it.', addomHistory: { turnId: 'old' } },
  { role: 'user', content: 'What number did you find?', addomHistory: { turnId: 'new' } },
]
function events() {
  return [
    { kind: 'tool_pending', meta: { turnId: 'old', modelHistorySnapshot: snapshotModelToolMessage(assistant, options) } },
    { kind: 'tool_result', content: 'export const invoice = 101;', meta: { turnId: 'old', stepId: 'old:1', toolName: 'read_file', modelHistorySnapshot: snapshotModelToolMessage(result, options) } },
  ]
}

test('a saved follow-up restores original call IDs, raw inputs and actual model results', () => {
  const restored = applyPersistedToolHistory(history, events(), options)
  assert.equal(restored.length, 5)
  assert.deepEqual(restored[1].content, assistant.content)
  assert.deepEqual(restored[2].content, result.content)
  assert.equal(restored[3], history[1])
  assert.deepEqual(applyPersistedToolHistory(restored, events(), options), restored)
})

test('restored results keep their durable source id instead of depending on an old turn spillover handle', () => {
  const restored = applyPersistedToolHistory(history, events().map((row, index) => ({ ...row, eventId: index + 1 })), options)
  assert.equal(restored.find(row => row.role === 'tool').addomHistory.sourceEventId, 2)
})

test('restored tool batches use their pending event identity instead of the final reply identity', () => {
  const submitted = history.map(message => message.role === 'assistant'
    ? { ...message, addomHistory: { ...message.addomHistory, sourceEventId: 700 } } : message)
  const rows = events().map((event, index) => ({ ...event, eventId: 100 + index }))
  const restored = applyPersistedToolHistory(submitted, rows, options)
  assert.equal(restored[1].addomHistory.sourceEventId, 100)
  assert.equal(restored[2].addomHistory.sourceEventId, 101)
  assert.equal(restored[3].addomHistory.sourceEventId, 700)
  assert.deepEqual(applyPersistedToolHistory(submitted, structuredClone(rows), options), restored,
    'reloading the same durable captures preserves source provenance')
  const legacy = applyPersistedToolHistory(submitted, events(), options)
  assert.equal(legacy[1].addomHistory.sourceEventId, undefined, 'missing pending provenance cannot borrow the final answer ID')
  assert.equal(legacy[2].addomHistory.sourceEventId, undefined, 'missing result provenance cannot borrow the final answer ID')
})

test('eight restored tool batches retain independent source identities across repeated hydration', () => {
  const submitted = history.map(message => message.role === 'assistant'
    ? { ...message, addomHistory: { ...message.addomHistory, sourceEventId: 900 } } : message)
  const rows = Array.from({ length: 8 }, (_, n) => {
    const tc = { ...call, id: `old-call-${n}` }, pendingId = 100 + n * 2
    return [{ kind: 'tool_pending', eventId: pendingId, meta: { turnId: 'old',
      modelHistorySnapshot: snapshotModelToolMessage(buildAssistantToolUseMessage('', [tc]), options) } },
    { kind: 'tool_result', eventId: pendingId + 1, meta: { turnId: 'old', stepId: `old:${n}`,
      modelHistorySnapshot: snapshotModelToolMessage(buildToolResultMessage(tc.id, tc.name, `old-body-${n}`), options) } }]
  }).flat()
  const restored = applyPersistedToolHistory(submitted, rows, options)
  const batches = restored.filter(message => Array.isArray(message.content) && message.content.some(part => part.type === 'tool-call'))
  assert.deepEqual(batches.map(message => message.addomHistory.sourceEventId), Array.from({ length: 8 }, (_, n) => 100 + n * 2))
  assert.deepEqual(batches.map(message => message.content[0].toolCallId), Array.from({ length: 8 }, (_, n) => `old-call-${n}`))
  assert.deepEqual(applyPersistedToolHistory(restored, rows, options), restored, 'repeated hydration does not duplicate or relabel calls')
})

test('only prior assistant turns actually submitted are restored; no current or excluded history', () => {
  assert.deepEqual(applyPersistedToolHistory([history[2]], events(), options), [history[2]])
  const unrelated = events().map(event => ({ ...event, meta: { ...event.meta, turnId: 'excluded' } }))
  assert.deepEqual(applyPersistedToolHistory(history, unrelated, options), history)
})

test('a turn that failed before replying restores its tool batch as authored rows, not as its execution note', () => {
  const failed = sanitizeHistoryMessageForModel({ role: 'assistant', content: '', status: 'error', streamMeta: { turnId: 'old' } })
  const submitted = withHistoryExecutionContext([history[0], failed, history[2]])
  assert.equal(submitted.filter(isHistoryExecutionContext).length, 1)
  const rows = events().map((event, index) => ({ ...event, eventId: 100 + index }))
  const restored = applyPersistedToolHistory(submitted, rows, options)
  const batch = restored.filter(message => Array.isArray(message.content)
    && message.content.some(part => ['tool-call', 'tool-result'].includes(part.type)))
  assert.deepEqual(batch.map(message => message.addomHistory), [{ turnId: 'old', sourceEventId: 100 },
    { turnId: 'old', sourceEventId: 101, toolEvidenceIds: ['old:1'] }])
  assert.equal(restored.filter(isHistoryExecutionContext).length, 1, 'the note stays the only execution context row')
})

test('duplicate persisted events and already-present calls/results are not replayed twice', () => {
  const rows = events()
  const restored = applyPersistedToolHistory(history, [...rows, ...rows], options)
  assert.equal(restored.filter(message => message.role === 'tool').length, 1)
  assert.equal(restored.filter(message => Array.isArray(message.content) && message.content.some(part => part.type === 'tool-call')).length, 1)
  const existing = [history[0], { ...assistant, addomHistory: history[1].addomHistory },
    { ...result, addomHistory: history[1].addomHistory }, history[1], history[2]]
  assert.deepEqual(applyPersistedToolHistory(existing, rows, options), existing)
})

test('duplicate call IDs inside one stored batch replay only the first matching call', () => {
  const rows = events()
  const pending = buildAssistantToolUseMessage('', [call, { ...call, input: { filePath: 'other.js' } }])
  rows[0].meta.modelHistorySnapshot = snapshotModelToolMessage(pending, options)
  const restored = applyPersistedToolHistory(history, rows, options)
  assert.equal(restored[1].content.length, 1)
  assert.deepEqual(restored[1].content[0].input, call.input)
  assert.equal(restored.filter(message => message.role === 'tool').length, 1)
})

test('attachment references survive hydration untouched and provider compaction carriers stay on the final row', () => {
  const user = { ...history[0], content: [
    { type: 'text', text: 'Check the file and screenshot.' },
    { type: 'file', attachmentId: 'saved-text', fileName: 'invoice.txt', mediaType: 'text/plain' },
    { type: 'image', attachmentId: 'saved-image', mediaType: 'image/png' },
  ] }
  const providerHistoryParts = [{ type: 'text', text: '', providerOptions: { openai: { type: 'compaction', compactedWindow: [{ type: 'compaction', encrypted_content: 'opaque' }] } } }]
  const final = { ...history[1], providerHistoryParts }
  const restored = applyPersistedToolHistory([user, final, history[2]], events(), options)
  assert.equal(restored[0], user)
  assert.equal(restored[3], final)
  assert.equal(restored[3].providerHistoryParts, providerHistoryParts)
})

test('local compaction cuts restored calls and results with their durable turn', () => {
  const restored = applyPersistedToolHistory(history, events(), options)
  const compacted = applyLocalCompactionHistory(restored, [{ kind: 'context_compacted', meta: {
    localHistorySummary: { text: 'Invoice value 101', boundary: { turnId: 'old', role: 'assistant', phase: '' } },
  } }])
  assert.deepEqual(compacted, [{ role: 'user', content: 'Invoice value 101' }, history[2]])
})

test('incomplete parallel calls are not replayed as orphaned native calls', () => {
  const pending = buildAssistantToolUseMessage('', [call, { id: 'unfinished', name: 'read_file', input: { filePath: 'other' } }])
  const rows = events()
  rows[0].meta.modelHistorySnapshot = snapshotModelToolMessage(pending, options)
  const restored = applyPersistedToolHistory(history, rows, options)
  assert.deepEqual(restored[1].content, assistant.content.filter(part => part.type === 'tool-call'))
  assert.deepEqual(restored[2].content, result.content)
})

test('a saved tool boundary survives model, provider and account transitions', () => {
  const original = applyPersistedToolHistory(history, events(), options)
  const checkpoint = { role: 'user', content: 'Invoice value 101', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'Invoice value 101' } }
  const summary = buildLocalHistorySummary({ removedMessages: original.slice(0, 3), history: [checkpoint] })
  for (const target of [{ ...options, model: 'different-model' }, { ...options, providerId: 'anthropic' }, { ...options, authMethod: 'account' }]) {
    const changed = applyPersistedToolHistory(history, events(), target)
    assert.deepEqual(applyLocalCompactionHistory(changed, [{ kind: 'context_compacted', meta: { localHistorySummary: summary } }]),
      [checkpoint, ...history.slice(1)])
  }
})

test('snapshots omit opaque reasoning and binary screenshot output, retain explicit media caveat', () => {
  const snapshot = snapshotModelToolMessage({ ...assistant, content: [
    { type: 'reasoning', text: 'private', providerOptions: { openai: { itemId: 'rs_fixture', reasoningEncryptedContent: 'opaque' } } },
    ...assistant.content,
  ] }, options)
  assert.doesNotMatch(JSON.stringify(snapshot), /private|opaque/)
  const image = buildToolResultMessage(call.id, call.name, 'Screenshot captured.', false, {
    toolResultMedia: { type: 'image', data: 'aW1hZ2UtYnl0ZXM=', mediaType: 'image/png' },
  })
  const imageSnapshot = snapshotModelToolMessage(image, options)
  assert.doesNotMatch(JSON.stringify(imageSnapshot), /aW1hZ2UtYnl0ZXM=/)
  assert.match(imageSnapshot.message.content[0].output.value, /not persisted/)
  assert.equal(snapshotModelToolMessage(buildAssistantToolUseMessage('', [{ ...call, input: { data: 'data:image/png;base64,abc' } }]), options).message.content[0].input.data, 'data:image/png;base64,abc')
  assert.equal(snapshotModelToolMessage(buildAssistantToolUseMessage('', [{ ...call, input: { content: 'x'.repeat(300_000) } }]), options), null)
})

test('metadata truncation fails integrity validation and falls back to labelled evidence', () => {
  const rows = events()
  rows[0].meta.modelHistorySnapshot.message.content[1].input.filePath = 'a shortened preview'
  const restored = applyPersistedToolHistory(history, rows, options)
  assert.equal(restored.some(message => message.role === 'tool'), false)
  assert.match(restored[1].content, /Recorded tool evidence/)
})

test('production round context restores canonical tool snapshots after database reload', async () => {
  const project = registerProject(path.join(fixture, 'project'))
  const threadId = project.activeThread.id
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId: 'old', source: { providerId: 'openai' } })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  persist('user_message', { role: 'user', content: history[0].content, meta: { turnId: 'old' } })
  finalizeProviderModelRound({
    streamResult: { text: 'Reading the invoice.', toolCalls: [call], usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: 'old', ...options, persistTimelineEvent: persist,
    history: [], loop: {}, buildAssistantToolUseMessage,
  })
  recordToolStepOutcome({
    turnToolResults: [], history: [], persistTimelineEvent: persist, buildToolResultMessage,
    tc: call, toolInput: call.input, toolEventInput: { filePath: 'src/invoice.js' },
    result: 'export const invoice = 101;', decision: 'approved',
    threadId, turnId: 'old', stepId: 'old:1', ...options,
  })
  persist('assistant_message', { role: 'assistant', content: history[1].content, meta: {
    turnId: 'old', providerId: 'openai', model: options.model, authMethod: 'api_key', stopReason: 'stop',
  } })
  closeDb()
  const hydrated = mapTimelineFromPersistedEvents(listTimeline(threadId)).messages
  const submittedHistory = hydrated.map(message => ({
    ...sanitizeHistoryMessageForModel(message),
    addomHistory: { turnId: message.streamMeta?.turnId || message.id, providerId: message.streamMeta?.providerId || '', authMethod: message.streamMeta?.authMethod || '' },
  }))
  assert.equal(submittedHistory.length, 2)
  assert.equal(submittedHistory.some(message => message.role === 'tool'), false)
  const round = await buildChatStreamRoundContext({
    ...options, sourceHistoryMessages: [...submittedHistory, history[2]],
    activeProjectId: project.project.id, activeThreadId: threadId, activeTurnId: 'new',
    openAIExecutionAuth: { authMethod: 'api_key' }, settings: {},
  })
  assert.ok(round.history.some(message => message.role === 'tool' && message.content[0]?.output?.value === 'export const invoice = 101;'))
  assert.ok(round.history.some(message => Array.isArray(message.content) && message.content.some(part => part.toolCallId === 'call_read' && part.input?.filePath === 'src/invoice.js')))
  const pendingSourceId = listTimeline(threadId).find(event => event.kind === 'tool_pending').eventId
  const restoredBatch = round.history.find(message => Array.isArray(message.content) && message.content.some(part => part.type === 'tool-call'))
  assert.equal(restoredBatch.addomHistory.sourceEventId, pendingSourceId, 'database reload retains the original tool-batch source identity')
  const original = applyPersistedToolHistory(submittedHistory, events(), options)
  const checkpoint = { role: 'user', content: 'Invoice value 101', addomContext: { kind: 'checkpoint_summary', version: 1, summaryText: 'Invoice value 101' } }
  const summary = buildLocalHistorySummary({ removedMessages: original.slice(0, 3), history: [checkpoint] })
  persist('context_compacted', { role: 'system', meta: { localHistorySummary: summary } })
  persist('context_compacted', { role: 'system', meta: { strategy: 'provider_truncation' } })
  const restored = restoreLocalCompactionHistory(threadId, submittedHistory)
  assert.equal(restored[0].content, 'Invoice value 101')
  assert.equal(restored[1].content, history[1].content)
})

test('card-started implement_plan turn and mid-turn steering replay chronologically on later turns and in continuity sources', async () => {
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { TURN_USER_MESSAGE_MODEL_LABEL } = await import('../../src/common/chat/turn-user-message.mjs')
  const project = registerProject(path.join(fixture, 'project-r24'))
  const threadId = project.activeThread.id
  const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId: 'impl-turn', source: { providerId: 'openai' } })
  const persist = writer.persistTimelineEvent
  persist.commitAndProject = writer.commitAndProject
  const call1 = { id: 'call_m1', name: 'read_file', input: { filePath: 'src/a.js' } }
  const call2 = { id: 'call_m2', name: 'read_file', input: { filePath: 'src/b.js' } }

  persist('user_action', { role: 'user', content: 'Implement plan M1 through M4.', meta: { timelineAction: 'implement_plan', threadId, turnId: 'impl-turn' }, turn: 'impl-turn' })
  finalizeProviderModelRound({
    streamResult: { text: 'Reading a.js.', toolCalls: [call1], usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: 'impl-turn', ...options, persistTimelineEvent: persist,
    history: [], loop: {}, buildAssistantToolUseMessage,
  })
  recordToolStepOutcome({
    turnToolResults: [], history: [], persistTimelineEvent: persist, buildToolResultMessage,
    tc: call1, toolInput: call1.input, toolEventInput: call1.input, result: 'export const a = 1;', decision: 'approved',
    threadId, turnId: 'impl-turn', stepId: 'impl-turn:1', ...options,
  })
  persist('midturn_user_message', { role: 'user', content: 'Fix the reducer bug before moving on.',
    meta: { threadId, turnId: 'impl-turn', clientMessageId: 'steer-1', delivery: 'next_step', round: 2, emittedAt: Date.now() }, turn: 'impl-turn' })
  finalizeProviderModelRound({
    streamResult: { text: 'Reading b.js.', toolCalls: [call2], usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: 'impl-turn', ...options, persistTimelineEvent: persist,
    history: [], loop: {}, buildAssistantToolUseMessage,
  })
  recordToolStepOutcome({
    turnToolResults: [], history: [], persistTimelineEvent: persist, buildToolResultMessage,
    tc: call2, toolInput: call2.input, toolEventInput: call2.input, result: 'export const b = 2;', decision: 'approved',
    threadId, turnId: 'impl-turn', stepId: 'impl-turn:2', ...options,
  })
  persist('assistant_message', { role: 'assistant', content: 'M1 finished with the reducer fix.', meta: {
    turnId: 'impl-turn', providerId: 'openai', model: options.model, authMethod: 'api_key', stopReason: 'stop',
  }, turn: 'impl-turn' })

  // Quiet Turn-State-only plan turn with a mid-turn steering message and no user/assistant rows.
  const planWriter = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId: 'draft-turn', source: { providerId: 'openai' } })
  planWriter.persistTimelineEvent('user_action', { role: 'system', meta: { timelineAction: 'draft_plan', threadId, turnId: 'draft-turn' }, turn: 'draft-turn' })
  planWriter.persistTimelineEvent('midturn_user_message', { role: 'user', content: 'Keep SQLite migrations forward-only.',
    meta: { threadId, turnId: 'draft-turn', clientMessageId: 'steer-plan', delivery: 'next_step', round: 1, emittedAt: Date.now() }, turn: 'draft-turn' })

  closeDb()
  const hydrated = mapTimelineFromPersistedEvents(listTimeline(threadId)).messages
  const submittedHistory = hydrated.map((message) => {
    const sanitized = sanitizeHistoryMessageForModel(message)
    return sanitized ? { ...sanitized, addomHistory: { ...sanitized.addomHistory, turnId: message.streamMeta?.turnId || message.id } } : null
  }).filter(Boolean)
  const nextTurn = { role: 'user', content: 'Start M2 now.', addomHistory: { turnId: 'm2-turn' } }
  const round = await buildChatStreamRoundContext({
    ...options, sourceHistoryMessages: [...submittedHistory, nextTurn],
    activeProjectId: project.project.id, activeThreadId: threadId, activeTurnId: 'm2-turn',
    openAIExecutionAuth: { authMethod: 'api_key' }, settings: {},
  })
  const nonSystem = round.history.filter((row) => row.role !== 'system')
  assert.equal(nonSystem[0].role, 'user')
  assert.equal(nonSystem[0].content, 'Implement plan M1 through M4.', 'implement_plan prompt survives into next turn')
  assert.equal(nonSystem[1].role, 'assistant')
  assert.equal(nonSystem[2].role, 'tool')
  assert.equal(nonSystem[2].content[0].toolCallId, 'call_m1')
  assert.equal(nonSystem[3].role, 'user')
  assert.equal(nonSystem[3].content, `${TURN_USER_MESSAGE_MODEL_LABEL}\nFix the reducer bug before moving on.`,
    'mid-turn steering replays chronologically between call_m1 and call_m2')
  assert.equal(nonSystem[4].role, 'assistant')
  assert.equal(nonSystem[5].role, 'tool')
  assert.equal(nonSystem[5].content[0].toolCallId, 'call_m2')
  assert.equal(nonSystem[6].role, 'assistant')
  assert.equal(nonSystem[6].content, 'M1 finished with the reducer fix.')
  assert.equal(nonSystem[7].role, 'user')
  assert.equal(nonSystem[7].content, `${TURN_USER_MESSAGE_MODEL_LABEL}\nKeep SQLite migrations forward-only.`,
    'mid-turn steering on a quiet plan turn survives before the next turn')
  assert.equal(nonSystem[8].addomHistory.requestContent, 'Start M2 now.')
  assert.equal(nonSystem[8].content[0].text, 'Start M2 now.')

  // Recorded continuity replay matches live/persisted replay format and order.
  const recorded = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  assert.equal(recorded[0].role, 'user')
  assert.equal(recorded[0].content, 'Implement plan M1 through M4.')
  assert.equal(recorded[3].role, 'user')
  assert.equal(recorded[3].content, `${TURN_USER_MESSAGE_MODEL_LABEL}\nFix the reducer bug before moving on.`)
  assert.equal(recorded[3].addomHistory.requestContent, 'Fix the reducer bug before moving on.')
  assert.ok(!recorded.some((row) => !String(row.content || '').trim()), 'empty quiet user_action emits no blank row')
})

test('quiet plan-lifecycle turns keep their tool batches chronologically across subsequent plan and user turns', async () => {
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
  const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const { appendTurnStateMessage, __resetChainTurnStatesForTests } = await import('../../src/main/api-clients/provider-turn-state.mjs')
  const project = registerProject(path.join(fixture, 'project-quiet-plan-cache'))
  const threadId = project.activeThread.id

  const makeWriter = (turnId) => {
    const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, source: { providerId: 'anthropic' } })
    const persist = writer.persistTimelineEvent
    persist.commitAndProject = writer.commitAndProject
    return persist
  }
  const routeOpts = { providerId: 'anthropic', model: 'claude-haiku-5-5', authMethod: 'api_key' }
  const recordToolRound = (persist, turnId, call, resultText, stepId) => {
    finalizeProviderModelRound({
      streamResult: { text: '', toolCalls: [call], usage: {}, reasoning: '' },
      errorDiagnostics: { usedTools: [], toolCallCount: 0 },
      rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
      activeThreadId: threadId, activeTurnId: turnId, ...routeOpts, persistTimelineEvent: persist,
      history: [], loop: {}, buildAssistantToolUseMessage,
    })
    recordToolStepOutcome({
      turnToolResults: [], history: [], persistTimelineEvent: persist, buildToolResultMessage,
      tc: call, toolInput: call.input, toolEventInput: call.input, result: resultText, decision: 'approved',
      threadId, turnId, stepId, ...routeOpts,
    })
  }

  // Turn 1: initial user prompt + assistant answer.
  const t1 = makeWriter('turn-1')
  t1('user_message', { role: 'user', content: 'Plan Bosun.', meta: { threadId, turnId: 'turn-1' }, turn: 'turn-1' })
  t1('assistant_message', { role: 'assistant', content: 'Please answer the direction card.', meta: { turnId: 'turn-1', ...routeOpts, stopReason: 'stop' }, turn: 'turn-1' })

  // Turn 2: quiet synthesize_direction (empty user_action, tool call/result, no assistant_message).
  const t2 = makeWriter('turn-2-synth')
  t2('user_action', { role: 'system', meta: { timelineAction: 'synthesize_direction', threadId, turnId: 'turn-2-synth' }, turn: 'turn-2-synth' })
  recordToolRound(t2, 'turn-2-synth', { id: 'toolu_synth_1', name: 'plan_direction_finalize', input: { summary: 'Node 24' } }, '{"revision":7}', 'turn-2:1')

  const hydrateSubmitted = () => mapTimelineFromPersistedEvents(listTimeline(threadId)).messages.map((message) => {
    const sanitized = sanitizeHistoryMessageForModel(message)
    return sanitized ? { ...sanitized, addomHistory: { ...sanitized.addomHistory, turnId: message.streamMeta?.turnId || message.id } } : null
  }).filter(Boolean)

  // Turn 3 (draft_plan) starts quietly with no new user row in renderer history:
  // Turn 2's tool batch must append AFTER Turn 1's assistant answer, preserving Turn 2's Turn State prefix.
  const beforeDraft = restorePersistedToolHistory(threadId, hydrateSubmitted(), { ...routeOpts, activeTurnId: 'turn-3-draft' })
  assert.deepEqual(beforeDraft.map((row) => row.role), ['user', 'assistant', 'assistant', 'tool'])
  assert.equal(beforeDraft[3].content[0].toolCallId, 'toolu_synth_1')

  // Turn 3 finishes quietly with plan_document_write.
  const t3 = makeWriter('turn-3-draft')
  t3('user_action', { role: 'system', meta: { timelineAction: 'draft_plan', threadId, turnId: 'turn-3-draft' }, turn: 'turn-3-draft' })
  recordToolRound(t3, 'turn-3-draft', { id: 'toolu_draft_1', name: 'plan_document_write', input: { content: '# Plan v8' } }, '{"revision":8}', 'turn-3:1')

  // Turn 4: user asks for revisions. Both quiet turns must appear chronologically before Turn 4's user message.
  const reviseUser = { role: 'user', content: 'Revise these 9 points.', addomHistory: { turnId: 'turn-4-revise' } }
  const beforeRevise = restorePersistedToolHistory(threadId, [...hydrateSubmitted(), reviseUser], { ...routeOpts, activeTurnId: 'turn-4-revise' })
  assert.deepEqual(beforeRevise.map((row) => row.role), ['user', 'assistant', 'assistant', 'tool', 'assistant', 'tool', 'user'])
  assert.equal(beforeRevise[3].content[0].toolCallId, 'toolu_synth_1')
  assert.equal(beforeRevise[5].content[0].toolCallId, 'toolu_draft_1')
  assert.equal(beforeRevise[6].content, 'Revise these 9 points.')

  // Simulate Turn 2 -> Turn 3 -> Turn 4 wire prefixes through Turn State ledger on Anthropic & Gemini.
  for (const [providerId, model] of [['anthropic', 'claude-haiku-5-5'], ['gemini', 'gemini-4-hydrogen']]) {
    __resetChainTurnStatesForTests()
    const sys = { role: 'system', content: 'Stable system.' }
    const baseCtx = (turnId) => ({ threadId: `${threadId}-${providerId}`, turnId })
    const prep = (rows, turnId, state) => {
      const prepared = prepareDispatchRequest({ providerId, model, messages: [sys, ...rows], tools: {}, requestContext: baseCtx(turnId) })
      return appendTurnStateMessage(prepared.messages, state, providerId, null,
        { requestContext: { ...baseCtx(turnId), turnState: state, turnStateChangeKey: state }, record: true })
    }
    const stripOpts = (rows) => JSON.parse(JSON.stringify(rows, (key, value) => (key === 'providerOptions' ? undefined : value)))
    const t1Rows = hydrateSubmitted()
    const afterDraft = beforeRevise.slice(0, -1)
    const synthR1 = prep(t1Rows, 'turn-2-synth', '[ADDOM Turn State]\nsynth\n[ADDOM Turn State END]')
    const synthR2 = prep(beforeDraft, 'turn-2-synth', '[ADDOM Turn State]\nsynth-ready\n[ADDOM Turn State END]')
    const draftR1 = prep(beforeDraft, 'turn-3-draft', '[ADDOM Turn State]\ndraft\n[ADDOM Turn State END]')
    const draftR2 = prep(afterDraft, 'turn-3-draft', '[ADDOM Turn State]\ndraft-ready\n[ADDOM Turn State END]')
    const reviseR1 = prep(beforeRevise, 'turn-4-revise', '[ADDOM Turn State]\nrevise\n[ADDOM Turn State END]')
    // The first draft_plan request preserves Turn 2 up through its tool result (before the tail Turn
    // State replacement).
    assert.deepEqual(stripOpts(draftR1.slice(0, synthR2.length - 1)), stripOpts(synthR2.slice(0, -1)), `${providerId}: draft_plan keeps synthesize_direction prefix`)
    // The first revise request preserves Turn 3 up through its tool result (on Anthropic the tail Turn
    // State also stays intact; on Gemini it joins the new user row).
    assert.deepEqual(stripOpts(reviseR1.slice(0, draftR2.length - 1)), stripOpts(draftR2.slice(0, -1)), `${providerId}: user revision turn keeps draft_plan prefix`)
    if (providerId === 'anthropic') {
      assert.deepEqual(stripOpts(reviseR1.slice(0, draftR2.length)), stripOpts(draftR2), 'anthropic: full draft_plan R2 prefix including tail Turn State stays byte-identical')
    }
    assert.ok(synthR1.length < synthR2.length)
  }

  // Persist Turn 4 and start Turn 5: Turn 2 and Turn 3 must stay anchored BETWEEN Turn 1 and Turn 4.
  const t4 = makeWriter('turn-4-revise')
  t4('user_message', { role: 'user', content: 'Revise these 9 points.', meta: { threadId, turnId: 'turn-4-revise' }, turn: 'turn-4-revise' })
  t4('assistant_message', { role: 'assistant', content: 'Updated to revision 9.', meta: { turnId: 'turn-4-revise', ...routeOpts, stopReason: 'stop' }, turn: 'turn-4-revise' })
  const implUser = { role: 'user', content: 'Implement M1.', addomHistory: { turnId: 'turn-5-impl' } }
  const beforeImpl = restorePersistedToolHistory(threadId, [...hydrateSubmitted(), implUser], { ...routeOpts, activeTurnId: 'turn-5-impl' })
  assert.deepEqual(beforeImpl.map((row) => row.role), ['user', 'assistant', 'assistant', 'tool', 'assistant', 'tool', 'user', 'assistant', 'user'])
  assert.equal(beforeImpl[3].content[0].toolCallId, 'toolu_synth_1')
  assert.equal(beforeImpl[5].content[0].toolCallId, 'toolu_draft_1')
  assert.equal(beforeImpl[6].content, 'Revise these 9 points.')
  assert.equal(beforeImpl[7].content, 'Updated to revision 9.')
  assert.equal(beforeImpl[8].content, 'Implement M1.')

  // Matches continuity source replay order.
  const recorded = contextSourcesToHistory(readContinuitySources({ threadId }).sources)
  assert.deepEqual(recorded.map((row) => row.role), beforeImpl.slice(0, -1).map((row) => row.role))
})

test('mid-turn background job notices replay chronologically across turns and preserve Turn State cache prefix', async () => {
  const { EventEmitter } = await import('node:events')
  const { restorePersistedToolHistory } = await import('../../src/main/chat/persisted-tool-history.mjs')
  const { prepareDispatchRequest } = await import('../../src/main/api-clients/ai-provider-adapter-core.mjs')
  const { appendTurnStateMessage, __resetChainTurnStatesForTests } = await import('../../src/main/api-clients/provider-turn-state.mjs')
  const { formatBackgroundJobNotices } = await import('../../src/main/chat/background-job-notices.mjs')
  const { runStreamRounds } = await import('../../src/main/chat/chat-stream-turn-rounds.mjs')
  const { markBackgroundJobStarted, registerBackgroundJob, takeBackgroundJobNotices } = await import('../../src/main/tools/command-tools-background.mjs')
  const { APPLICATION_NOTICE_KIND } = await import('../../src/common/chat/turn-user-message.mjs')
  const project = registerProject(path.join(fixture, 'project-bg-notice-replay'))
  const threadId = project.activeThread.id

  const makeWriter = (turnId) => {
    const writer = createCanonicalRootEventWriter({ projectId: project.project.id, threadId, turnId, source: { providerId: 'openai' } })
    const persist = writer.persistTimelineEvent
    persist.commitAndProject = writer.commitAndProject
    return persist
  }
  const t1 = makeWriter('turn-bg-1')
  const call1 = { id: 'call_bg_1', name: 'run_command', input: { command: 'npm test', wake_on_exit: true } }
  const call2 = { id: 'call_bg_2', name: 'read_file', input: { path: 'src/app.mjs' } }
  const bg1 = { id: 'bg-100-1', command: 'npm test', exitCode: 0, signal: null, wakeOnExit: true }
  const bg2 = { id: 'bg-100-2', command: 'npm run lint', exitCode: 0, signal: null, wakeOnExit: true }
  const bgIdle = { id: 'bg-100-3', command: 'npm run build', exitCode: 0, signal: null, wakeOnExit: true }
  const mergedMidTurnContent = formatBackgroundJobNotices([bg1, bg2])

  // Simulate live Turn 1: background_job_ended arrives asynchronously (even before Round 1 tool_result),
  // while mid-turn delivery happens after Round 1 and before Round 2.
  t1('user_message', { role: 'user', content: 'Implement M2.', meta: { threadId, turnId: 'turn-bg-1' }, turn: 'turn-bg-1' })
  makeWriter(`job-end:${bg1.id}`)('background_job_ended', {
    role: 'system', content: formatBackgroundJobNotices([bg1]),
    meta: { threadId, notice: bg1 }, turn: `job-end:${bg1.id}`,
  })
  finalizeProviderModelRound({
    streamResult: { text: 'Running tests.', toolCalls: [call1], usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: 'turn-bg-1', ...options, persistTimelineEvent: t1,
    history: [], loop: {}, buildAssistantToolUseMessage,
  })
  recordToolStepOutcome({
    turnToolResults: [], history: [], persistTimelineEvent: t1, buildToolResultMessage,
    tc: call1, toolInput: call1.input, toolEventInput: call1.input, result: 'Started bg-100-1', decision: 'approved',
    threadId, turnId: 'turn-bg-1', stepId: 'turn-bg-1:1', ...options,
  })
  makeWriter(`job-end:${bg2.id}`)('background_job_ended', {
    role: 'system', content: formatBackgroundJobNotices([bg2]),
    meta: { threadId, notice: bg2 }, turn: `job-end:${bg2.id}`,
  })
  t1('background_job_notice_delivered', {
    role: 'system', content: mergedMidTurnContent,
    meta: { threadId, turnId: 'turn-bg-1', round: 2, backgroundJobIds: [bg1.id, bg2.id] }, turn: 'turn-bg-1',
  })
  finalizeProviderModelRound({
    streamResult: { text: 'Inspecting app.', toolCalls: [call2], usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: { inputTokens: 0, outputTokens: 0, reasoningTokens: 0, totalTokens: 0 },
    activeThreadId: threadId, activeTurnId: 'turn-bg-1', ...options, persistTimelineEvent: t1,
    history: [], loop: {}, buildAssistantToolUseMessage,
  })
  recordToolStepOutcome({
    turnToolResults: [], history: [], persistTimelineEvent: t1, buildToolResultMessage,
    tc: call2, toolInput: call2.input, toolEventInput: call2.input, result: 'export const ok = true', decision: 'approved',
    threadId, turnId: 'turn-bg-1', stepId: 'turn-bg-1:2', ...options,
  })
  t1('assistant_message', {
    role: 'assistant', content: 'M2 complete.',
    meta: { turnId: 'turn-bg-1', ...options, stopReason: 'stop' }, turn: 'turn-bg-1',
  })
  // A job that finished while idle between Turn 1 and Turn 2 has no mid-turn delivery marker.
  makeWriter(`job-end:${bgIdle.id}`)('background_job_ended', {
    role: 'system', content: formatBackgroundJobNotices([bgIdle]),
    meta: { threadId, notice: bgIdle }, turn: `job-end:${bgIdle.id}`,
  })

  // Renderer submission matches chat-panel-helpers.mjs: backgroundJobNotice rows carry no turnId.
  const hydrated = mapTimelineFromPersistedEvents(listTimeline(threadId)).messages
  const submitted = hydrated.map((message) => {
    const sanitized = sanitizeHistoryMessageForModel(message)
    const turnId = String(message.streamMeta?.turnId || (message.role === 'user' ? message.id : '') || '').trim()
    return sanitized && turnId ? { ...sanitized, addomHistory: { ...sanitized.addomHistory, turnId } } : sanitized
  }).filter(Boolean)
  const turn2User = { role: 'user', content: 'Proceed to M3.', addomHistory: { turnId: 'turn-bg-2' } }
  const restored = restorePersistedToolHistory(threadId, [...submitted, turn2User], { ...options, activeTurnId: 'turn-bg-2' })

  assert.deepEqual(restored.map((row) => row.role), ['user', 'assistant', 'tool', 'user', 'assistant', 'tool', 'assistant', 'user', 'user'])
  assert.equal(restored[2].content[0].toolCallId, 'call_bg_1')
  assert.equal(restored[3].content, mergedMidTurnContent, 'merged mid-turn notice replays chronologically between Round 1 and Round 2')
  assert.deepEqual(restored[3].addomHistory, { kind: APPLICATION_NOTICE_KIND, backgroundJobIds: [bg1.id, bg2.id], turnId: 'turn-bg-1' })
  assert.equal(restored[5].content[0].toolCallId, 'call_bg_2')
  assert.equal(restored[6].content, 'M2 complete.')
  assert.deepEqual(restored[7].addomHistory, { kind: APPLICATION_NOTICE_KIND, backgroundJobIds: [bgIdle.id] }, 'between-turn idle notice stays before Turn 2 user request')
  assert.equal(restored[8].content, 'Proceed to M3.')
  assert.deepEqual(restorePersistedToolHistory(threadId, restored, { ...options, activeTurnId: 'turn-bg-2' }), restored, 'repeated restoration is idempotent')

  // Verify OpenAI Turn State ledger keeps every Turn 1 anchor aligned across Turn 1 -> Turn 2.
  __resetChainTurnStatesForTests()
  const sys = { role: 'system', content: 'Stable system.' }
  const prep = (rows, turnId, state) => {
    const prepared = prepareDispatchRequest({ providerId: 'openai', model: options.model, messages: [sys, ...rows], tools: {}, requestContext: { threadId, turnId } })
    return appendTurnStateMessage(prepared.messages, state, 'openai', null,
      { requestContext: { threadId, turnId, turnState: state, turnStateChangeKey: state }, record: true })
  }
  const liveTurn1R1 = [restored[0]]
  const liveTurn1R2 = [restored[0], restored[1], restored[2], { role: 'user', content: mergedMidTurnContent, addomHistory: { kind: APPLICATION_NOTICE_KIND, backgroundJobIds: [bg1.id, bg2.id], turnId: 'turn-bg-1' } }]
  const liveTurn1R3 = [...liveTurn1R2, restored[4], restored[5]]
  prep(liveTurn1R1, 'turn-bg-1', '[ADDOM Turn State]\nrunning: 1\n[ADDOM Turn State END]')
  prep(liveTurn1R2, 'turn-bg-1', '[ADDOM Turn State]\nrunning: 0\n[ADDOM Turn State END]')
  const turn1FinalWire = prep(liveTurn1R3, 'turn-bg-1', '[ADDOM Turn State]\nrunning: 0\n[ADDOM Turn State END]')
  const turn2Wire = prep(restored, 'turn-bg-2', '[ADDOM Turn State]\nturn: 2\n[ADDOM Turn State END]')
  assert.deepEqual(turn2Wire.slice(0, turn1FinalWire.length), turn1FinalWire,
    'OpenAI Turn 2 preserves the entire Turn 1 wire prefix including all Turn State copies after mid-turn background notices')

  // Verify runStreamRounds persists background_job_notice_delivered on round > 1 only (not round 1).
  const recordedEvents = []
  const loopThreadId = `${threadId}-rounds`
  const makeCloseableJob = (command) => {
    const child = new EventEmitter()
    child.exitCode = null
    child.pid = 0
    const job = registerBackgroundJob({ child, projectRoot: fixture, command, cwd: fixture, shell: 'auto', threadId: loopThreadId })
    markBackgroundJobStarted(job.id)
    return { job, close: () => { child.exitCode = 0; child.emit('close', 0, null) } }
  }
  const startJob = makeCloseableJob('echo before-turn')
  const midJob = makeCloseableJob('echo mid-turn')
  startJob.close()
  const liveHistory = [{ role: 'user', content: 'Go.', addomHistory: { turnId: 'live-t1' } }]
  await runStreamRounds({
    loop: { cancelled: false },
    history: liveHistory,
    activeThreadId: loopThreadId,
    activeTurnId: 'live-t1',
    maxToolRounds: 4,
    persistTimelineEvent: (kind, payload) => recordedEvents.push({ kind, payload }),
    runRound: async ({ round, history: roundHistory }) => {
      if (round === 1) {
        roundHistory.push(
          buildAssistantToolUseMessage('', [call1], { includeReasoningPart: false }),
          buildToolResultMessage(call1.id, call1.name, 'ok'),
        )
        midJob.close()
        return { shouldBreakRoundLoop: false }
      }
      return { shouldBreakRoundLoop: true }
    },
  })
  takeBackgroundJobNotices(loopThreadId)
  const deliveryEvents = recordedEvents.filter((entry) => entry.kind === 'background_job_notice_delivered')
  assert.equal(deliveryEvents.length, 1, 'only round > 1 mid-turn notices persist a delivery marker')
  assert.equal(deliveryEvents[0].payload.meta.round, 2)
  assert.deepEqual(deliveryEvents[0].payload.meta.backgroundJobIds, [midJob.job.id])
})
