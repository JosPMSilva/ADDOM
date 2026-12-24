import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { recordToolStepOutcome } from '../../src/main/chat/chat-turn-events.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { createChatRunRegistry } from '../../src/main/chat/chat-run-registry.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { fixtureResponse } from '../../tests/integration/context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tool-terminal-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { contextSourcesToHistory, pendingSourceEventIds, completedSourceCuts } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const budget = { modelWindowTokens: 32000, inputCeilingTokens: 30000, outputReserveTokens: 2000 }

async function setup(name, calls = [{ id: 'call-a', name: 'read_file', input: { path: 'fixture' } }]) {
  const registration = registerProject(path.join(scratch, name)), threadId = registration.activeThread.id
  for (let n = 0; n < 6; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `seed-${n}`, content: `Fixture question ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `seed-${n}`, content: `Fixture answer ${n}. `.repeat(800) })
  }
  const first = await compactHistoryForContextWindow(contextSourcesToHistory(readContinuitySources({ threadId }).sources),
    { threadId, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
      summaryModelLimits: { inputTokens: 32000, outputTokens: 2000 }, summarizer: async (_p, _k, rows) => fixtureResponse(rows) })
  assert.equal(first.checkpointCommitted, true, first.reason)
  const writer = createCanonicalRootEventWriter({ projectId: registration.project.id, threadId, turnId: 'open', providerId: 'deepseek' })
  writer.commitTurnState('started')
  finalizeProviderModelRound({ streamResult: { text: '', toolCalls: calls, usage: {}, reasoning: '' },
    errorDiagnostics: { usedTools: [], toolCallCount: 0 }, rollingUsage: {}, activeThreadId: threadId, activeTurnId: 'open',
    providerId: 'deepseek', model: 'fixture', persistTimelineEvent: writer.persistTimelineEvent, history: [], loop: {}, buildAssistantToolUseMessage })
  return { ...registration, threadId, writer, calls, checkpointId: first.checkpointId }
}

for (const terminal of ['completed', 'cancelled', 'interrupted']) test(`terminal ${terminal} atomically closes a mixed batch after a checkpoint`, async () => {
  const calls = ['read_file', 'mcp_fixture_tool', 'browser_action', 'delegate_tasks'].map((name, n) => ({ id: `id-${n}`, name, input: {} }))
  const { writer, threadId } = await setup(terminal, calls)
  writer.commitTurnState(terminal)
  writer.commitTurnState(terminal)
  closeDb()
  const { sources, gaps } = readContinuitySources({ threadId })
  assert.deepEqual(gaps, [])
  assert.deepEqual(pendingSourceEventIds(sources), [])
  const closures = sources.filter(s => s.meta?.toolClosure)
  assert.equal(closures.length, calls.length)
  assert.ok(closures.every(s => s.meta.toolClosure.status === 'interrupted_unknown_outcome'))
  const restored = assembleFromCheckpoint({ threadId, assembly: { budget, activeTurnId: 'next' } })
  assert.equal(restored.status, 'ready', restored.reason)
  assert.ok(completedSourceCuts(sources).length)
  assert.equal(restored.messages.flatMap(m => Array.isArray(m.content) ? m.content : []).filter(p => p.type === 'tool-result').length, calls.length)
})

test('a failed closure rolls back the terminal event and can be retried', async () => {
  const { writer, threadId } = await setup('rollback')
  const db = getDb()
  db.exec(`CREATE TEMP TRIGGER reject_closure BEFORE INSERT ON continuity_event_sources
    WHEN json_extract(NEW.source_json, '$.meta.toolClosure') IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'fixture closure failure'); END`)
  assert.throws(() => writer.commitTurnState('cancelled'), /fixture closure failure/)
  assert.ok(!readContinuitySources({ threadId }).sources.some(s => s.kind === 'turn_cancelled'))
  db.exec('DROP TRIGGER reject_closure')
  writer.commitTurnState('cancelled')
  assert.deepEqual(pendingSourceEventIds(readContinuitySources({ threadId }).sources), [])
})


test('Stop during actual executor admission preserves its receipt and records the late completion once', async () => {
  const { writer, threadId, calls } = await setup('stop-during', [{ id: 'inflight', name: 'read_file', input: { path: 'fixture' } }])
  let complete, admitted
  const started = new Promise(resolve => { admitted = resolve })
  const pending = executeApprovedToolStep({ tc: calls[0], toolInput: calls[0].input, providerId: 'deepseek',
    activeThreadId: threadId, activeTurnId: 'open', loop: { abortController: new AbortController() },
    persistTimelineEvent: writer.persistTimelineEvent, helpers: {
      executeTool: () => new Promise(resolve => { complete = resolve; admitted() }),
      resolveToolWriteArtifactMeta: async () => null, isAbortError: () => false,
    } })
  await started
  writer.commitTurnState('cancelled')
  const closure = readContinuitySources({ threadId }).sources.find(s => s.meta?.toolClosure)
  assert.equal(JSON.parse(closure.content).executionStarted, true)
  complete({ result: 'ACTION_COMPLETED_AFTER_STOP' })
  const outcome = await pending
  recordToolStepOutcome({ ...outcome, tc: calls[0], decision: 'approved', threadId, turnId: 'open',
    providerId: 'deepseek', model: 'fixture', persistTimelineEvent: writer.persistTimelineEvent, buildToolResultMessage })
  writer.commitTurnState('cancelled')
  closeDb()
  const sources = readContinuitySources({ threadId }).sources
  assert.equal(sources.filter(s => s.meta?.toolClosure).length, 1)
  assert.equal(sources.filter(s => s.kind === 'tool_result_late').length, 1)
  assert.deepEqual(pendingSourceEventIds(sources), [])
  const restored = assembleFromCheckpoint({ threadId, assembly: { budget } })
  assert.equal(restored.status, 'ready', restored.reason)
})

test('startup reconciliation closes a crashed batch, and settlement covers a missing terminal writer', async () => {
  const { threadId } = await setup('restart')
  closeDb()
  const { reconcileInterruptedWorkspaceTurns } = await import('../../src/main/workspace/workspace-turn-recovery.mjs')
  await reconcileInterruptedWorkspaceTurns({ db: getDb(), appendEvent, listRecoverableJobs: () => [] })
  assert.deepEqual(pendingSourceEventIds(readContinuitySources({ threadId }).sources), [])
  const another = await setup('registry')
  const registry = createChatRunRegistry({ appendEvent })
  const run = { loopKey: 'fixture', threadId: another.threadId, turnId: 'open' }
  registry.register(run)
  registry.settle(run.loopKey, run)
  assert.deepEqual(pendingSourceEventIds(readContinuitySources({ threadId: another.threadId }).sources), [])
})

test('provider error completion remains the only durable terminal when registry flags are unset', async () => {
  const { threadId, writer } = await setup('provider-error')
  const registry = createChatRunRegistry({ appendEvent })
  const run = { loopKey: 'provider-error', threadId, turnId: 'open', turnStateFinalized: false, cancellationLogged: false }
  registry.register(run)
  // The actual provider-error path commits through this writer, independently
  // of createTurnLifecycle's in-memory flags.
  writer.commitFailureTurn({ message: 'Fixture provider rejected the request.', reason: 'provider_error' })
  closeDb()
  registry.settle(run.loopKey, run)
  registry.settle(run.loopKey, run)
  const sources = readContinuitySources({ threadId }).sources
  const terminals = sources.filter(s => ['turn_completed', 'turn_cancelled', 'turn_interrupted'].includes(s.kind))
  assert.deepEqual(terminals.map(s => [s.kind, s.meta.status]), [['turn_completed', 'error']])
  assert.equal(run.settled, true)
  assert.deepEqual(pendingSourceEventIds(sources), [])
  assert.equal(sources.filter(s => s.meta?.toolClosure).length, 1)
})

test('settlement repairs a missing durable terminal even if lifecycle flags claim finalization', async () => {
  const { threadId } = await setup('stale-terminal-flags')
  const registry = createChatRunRegistry({ appendEvent })
  const run = { loopKey: 'stale-flags', threadId, turnId: 'open', turnStateFinalized: true, cancellationLogged: true }
  registry.register(run)
  registry.settle(run.loopKey, run)
  registry.settle(run.loopKey, run)
  const sources = readContinuitySources({ threadId }).sources
  assert.equal(sources.filter(s => s.kind === 'turn_interrupted').length, 1)
  assert.deepEqual(pendingSourceEventIds(sources), [])
})

test('worker finalization uses the same closure and records late actual outcome data', async () => {
  const { threadId, project } = await setup('worker-root')
  const db = getDb(), conversationId = 'closure-conversation'
  db.prepare(`INSERT INTO agent_conversations(id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
    VALUES(?,?,?,'root_thread',?,'helper','{}','task','active','{}',1,1)`).run(conversationId, project.id, threadId, threadId)
  const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
  const { createWorkerContextSources } = await import('../../src/main/chat/continuity/worker-context-sources.mjs')
  const owner = registerAgentContextOwner({ conversationId, rootThreadId: threadId, db })
  const journal = createWorkerContextSources({ ownerId: owner.id, turnId: 'worker', db, providerId: 'deepseek', model: 'fixture' })
  journal.capture([buildAssistantToolUseMessage('', [{ id: 'worker-call', name: 'read_file', input: {} }])])
  // Authoritative attempt/restart settlement may finalize through another
  // journal while the original executor is still waiting for its outcome.
  createWorkerContextSources({ ownerId: owner.id, turnId: 'worker', db }).finish({ status: 'cancelled' })
  assert.deepEqual(pendingSourceEventIds(readContinuitySources({ threadId: owner.id }).sources), [])
  journal.captureToolResult({ toolCallId: 'worker-call', toolName: 'read_file', result: 'WORKER_LATE_ACTUAL', isError: false })
  const sources = readContinuitySources({ threadId: owner.id }).sources
  assert.ok(sources.some(s => s.kind === 'tool_result_late'))
  journal.finish({ status: 'cancelled' })
  assert.equal(readContinuitySources({ threadId: owner.id }).sources.filter(s => s.kind === 'turn_interrupted').length, 1)
})

test('a continued helper records its answer once, even when an earlier turn said the same words', async () => {
  const { threadId, project } = await setup('worker-answer')
  const db = getDb(), conversationId = 'answer-conversation'
  db.prepare(`INSERT INTO agent_conversations(id,project_id,root_thread_id,owner_kind,owner_id,role_id,provider_route_json,scope,status,contract_json,created_at,updated_at)
    VALUES(?,?,?,'root_thread',?,'helper','{}','task','active','{}',1,1)`).run(conversationId, project.id, threadId, threadId)
  const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
  const { createWorkerContextSources } = await import('../../src/main/chat/continuity/worker-context-sources.mjs')
  const owner = registerAgentContextOwner({ conversationId, rootThreadId: threadId, db })
  const answers = () => readContinuitySources({ threadId: owner.id }).sources.filter(s => s.kind === 'assistant_message' && /Done\./.test(s.content || ''))
  const first = createWorkerContextSources({ ownerId: owner.id, turnId: 'turn-1', db, providerId: 'deepseek', model: 'fixture' })
  const firstHistory = [{ role: 'user', content: 'Check it.' }, { role: 'assistant', content: 'Done.' }]
  first.capture(firstHistory)
  first.finish({ status: 'completed', rawOutput: 'Done.' })
  assert.equal(answers().length, 1)
  // Turn 2 replays turn 1 and ends with the same words, through a provider-owned tool run.
  const second = createWorkerContextSources({ ownerId: owner.id, turnId: 'turn-2', db, providerId: 'deepseek', model: 'fixture' })
  second.capture([...firstHistory, { role: 'user', content: 'Again.' }, { role: 'assistant', content: 'Done.' }])
  second.captureToolResult({ toolCallId: 'native-call', toolName: 'read_file', input: {}, result: 'ok', isError: false })
  second.finish({ status: 'completed', rawOutput: 'Done.' })
  assert.equal(answers().length, 2, 'each turn keeps its own answer, once')
})
