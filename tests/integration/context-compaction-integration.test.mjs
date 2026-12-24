import { fixtureResponse } from './context-summary-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-compaction-job-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { applyCompactionIfNeeded } = await import('../../src/main/chat/chat-turn-events.mjs')
const { emitStreamFailure } = await import('../../src/main/chat/chat-stream-error-output.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { createRootEventRepository } = await import('../../src/main/workspace/root-event-repository.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
const { resolveProviderModelTransform } = await import('../../src/main/api-clients/provider-model-transform.mjs')
const { runCompactedWorkerPhase } = await import('../../src/main/chat/continuity/worker-context-compaction.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.afterEach(__resetCreateStreamWithToolsForTests)
const options = { modelLimit: 30000, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic',
  activeTurnId: 'compact',
  summaryModelLimits: { inputTokens: 12000, outputTokens: 3000 }, retryWait: async () => {} }

test('a transient 429 followed by success commits a recorded checkpoint after typed backoff', async () => {
  const id = registerProject(path.join(scratch, 'transient-rate-limit')).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `rate-${n}`, content: `Request ${n}` })
    appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `rate-${n}`, content: `Finding ${n}. `.repeat(600) })
  }
  let calls = 0
  const waits = []
  const result = await prepareRecordedContextRequest({ ...options, threadId: id,
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Continue' }],
    retryWait: async ms => { waits.push(ms) },
    summarizer: async (_p, _k, messages) => {
      if (++calls === 1) throw Object.assign(new Error('Private response'), { statusCode: 429, responseHeaders: { 'retry-after': '2' } })
      return fixtureResponse(messages)
    } })
  assert.equal(result.status, 'ready', result.compaction.reason)
  assert.equal(result.compaction.status, 'applied')
  assert.ok(loadContextCheckpoint({ threadId: id }))
  assert.deepEqual(waits, [2000])
  assert.ok(result.outgoingRequest.messages.some(m => m.role === 'user' && m.content === 'Continue'))
})
test('normal compaction reads the full durable source, commits a checkpoint and keeps the latest exchange as text', async () => {
  const id = registerProject(path.join(scratch, 'thread')).activeThread.id, live = []
  for (let n = 0; n < 8; n++) {
    const rows = [{ role: 'user', content: `Exact user ${n}\n- rule` }, { role: 'assistant', content: `Original durable finding ${n}. `.repeat(200) }]
    for (const row of rows) appendEvent(id, { kind: `${row.role}_message`, role: row.role, turnId: `t${n}`, content: row.content })
    live.push(...rows.map(row => ({ ...row, addomHistory: { turnId: `t${n}` } })))
  }
  appendEvent(id, { kind: 'plan_updated', turnId: 't7', meta: { planId: 'p', revision: 2, lifecycle: 'in_progress', plan: { tasks: [{ id: 'todo1', content: 'Keep this exact todo', status: 'pending' }] } } })
  const submitted = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    submitted.push(JSON.stringify(messages))
    return fixtureResponse(messages)
  })
  // The summary reads the conversation as the chat dispatches it.
  const result = await compactHistoryForContextWindow([{ role: 'system', content: 'Runtime' }, ...live, { role: 'user', content: 'Continue' }],
    { ...options, threadId: id, summaryModelLimits: { inputTokens: 30000, outputTokens: 3000 } })
  assert.equal(result.compacted, true)
  assert.ok(loadContextCheckpoint({ threadId: id }))
  assert.ok(submitted.join('\n').includes('Original durable finding 0'), submitted.join('\n').slice(0, 6000))
  // The plan reaches every request through the Turn State block, not the checkpoint.
  // The checkpoint: the latest exchange is recent text.
  assert.ok(result.history.find(m => m.addomContext?.kind === 'checkpoint_summary').content.includes('User: Exact user 7\n- rule'))
  assert.ok(result.history.some(m => m.role === 'user' && m.content === 'Continue'))
  const restored = await compactHistoryForContextWindow([{ role: 'system', content: 'Runtime' },
    { role: 'user', content: 'Exact user 7\n- rule', addomHistory: { turnId: 't7' } }],
  { ...options, force: false, activeTurnId: 't7', threadId: id })
  assert.equal(restored.status, 'restored')
  assert.equal(JSON.stringify(restored.history).split('Exact user 7').length - 1, 1, 'the request is sent once, in the checkpoint text')
})
test('a failed compaction cannot mutate history or fall through to model dispatch and has a clear typed chat error', () => {
  const history = [{ role: 'user', content: 'Keep all of this' }], original = structuredClone(history)
  let caught
  assert.throws(() => applyCompactionIfNeeded({ history, preparedHistory: [], compaction: {
    status: 'blocked', reason: 'summary_route_unavailable', compacted: false, history: original } }), error => {
    caught = error
    return error.code === 'context_compaction_blocked'
  })
  assert.deepEqual(history, original)
  let meta, message
  emitStreamFailure({ outerErr: caught, persistTimelineEvent: (_kind, event) => { meta = event.meta },
    send: (channel, payload) => { if (channel === 'chat:error') message = payload.message } })
  assert.equal(meta.contextCompaction.reason, 'summary_route_unavailable')
  assert.match(message, /route/i)
  const id = registerProject(path.join(scratch, 'failed')).activeThread.id
  const repository = createRootEventRepository(getDb())
  const writer = createCanonicalRootEventWriter({ threadId: id, turnId: 'failed-turn',
    appendOne: (threadId, draft) => repository.append({ ...draft, threadId }),
    appendMany: (threadId, drafts) => repository.appendMany(drafts.map(draft => ({ ...draft, threadId }))) })
  let terminal
  emitStreamFailure({ outerErr: caught, persistTimelineEvent: writer.persistTimelineEvent,
    sendTurnState: (_state, payload) => { terminal = payload } })
  assert.equal(terminal.status, 'error')
  assert.equal(getDb().prepare("SELECT count(*) n FROM chat_events WHERE thread_id=? AND kind='chat_error'").get(id).n, 1)
})
test('a correction arriving during summary generation stays after the current request in the committed assembly', async () => {
  const id = registerProject(path.join(scratch, 'steering')).activeThread.id
  for (let n = 0; n < 7; n++) {
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `s${n}`, content: `Request ${n}` })
    appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `s${n}`, content: `Finding ${n}. `.repeat(600) })
  }
  let inserted = false
  __setCreateStreamWithToolsForTests(async (_p, _k, messages) => {
    if (!inserted) {
      inserted = true
      appendEvent(id, { kind: 'midturn_user_message', role: 'user', turnId: 'compact', content: 'Correction: keep the original filename.' })
    }
    return fixtureResponse(messages)
  })
  const request = await prepareRecordedContextRequest({ ...options, threadId: id,
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Current request' }],
    serializeRequest: request => JSON.stringify({ model: request.model,
      messages: resolveProviderModelTransform({ providerId: 'anthropic', modelId: 'claude-haiku-5-5' }).normalizeMessages({ messages: request.messages }) }) })
  assert.equal(request.status, 'ready')
  const dispatched = JSON.parse(request.outgoingRequest)
  assert.equal(dispatched.messages.at(-1).content, '[Message from the user, sent while you were working on this turn]\nCorrection: keep the original filename.')
  assert.equal(dispatched.messages.at(-2).content, 'Current request')
})
test('mid-task background phases stop and report failed compaction, then continue on a successful retry', async () => {
  const id = registerProject(path.join(scratch, 'background')).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `b${n}`, content: `Request ${n}` })
    appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `b${n}`, content: `Recorded finding ${n}. `.repeat(200) })
  }
  const history = [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Current background phase' }]
  let dispatched = 0, report
  const args = { ...options, origin: 'background', threadId: id, history,
    continuePhase: async () => { dispatched++; return 'continued' }, reportToParent: value => { report = value } }
  const failed = await runCompactedWorkerPhase({ ...args, summarizer: async () => { throw new Error('unavailable') } })
  assert.equal(failed.shouldContinue, false); assert.equal(dispatched, 0)
  assert.equal(report.reportToParent, true)
  assert.equal(getDb().prepare("SELECT count(*) n FROM chat_events WHERE thread_id=? AND kind='context_compaction_failed'").get(id).n, 1)
  const success = await runCompactedWorkerPhase({ ...args, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(success.shouldContinue, true); assert.equal(dispatched, 1)
  assert.equal(success.phaseResult, 'continued')
  assert.ok(loadContextCheckpoint({ threadId: id }).summaryUsage.elapsedMs >= 0)
})
test('steering that arrives during generation must fit before a checkpoint or success notice commits', async () => {
  const id = registerProject(path.join(scratch, 'late-oversized')).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(id, { kind: 'user_message', role: 'user', turnId: `o${n}`, content: `Request ${n}` })
    appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `o${n}`, content: `Finding ${n}. `.repeat(600) })
  }
  let inserted = false
  const history = [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Current request' }]
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages) => {
      if (!inserted) { inserted = true; appendEvent(id, { kind: 'midturn_user_message', role: 'user', turnId: 'compact', content: 'Exact late request '.repeat(30000) }) }
      return fixtureResponse(messages)
    } })
  assert.equal(result.status, 'blocked')
  assert.equal(result.reason, 'assembled_context_exceeds_window')
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
  assert.deepEqual(result.history, history)
  assert.ok(result.summaryLedger.calls > 0)
  assert.ok(result.summaryLedger.wallTimeMs >= 0)
  assert.equal(getDb().prepare("SELECT count(*) n FROM chat_events WHERE thread_id=? AND kind='context_compacted'").get(id).n, 0)
})
