import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildAssistantToolUseMessage, buildToolResultMessage } from '../../src/main/api-clients/ai-provider.mjs'
import { modelToolEvidence, applyPersistedToolHistory } from '../../src/main/chat/persisted-tool-history.mjs'
import { emitDelegationToolResult } from '../../src/main/moa/delegation-tool-result.mjs'
import { declineDisabledDelegation } from '../../src/main/chat/delegation-disabled.mjs'
import { contextSourcesToHistory, completedSourceCuts } from '../../src/main/chat/continuity/context-source-policy.mjs'
import { fixtureResponse, fixtureSummary } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-delegation-context-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

function delegation(threadId, turnId, history, n, { mixed = false,
  status = 'completed', decision = 'approved', isError = false, disabled = false } = {}) {
  const tc = { id: `delegate-${n}`, name: 'delegate_tasks', input: { tasks: [{ task: 'Report the fixture fact', context: 'Fixture only.' }] } }
  const calls = mixed ? [tc, { id: `read-${n}`, name: 'read_file', input: { path: 'fixture' } }] : [tc]
  const message = buildAssistantToolUseMessage('', calls, { includeReasoningPart: false })
  const call = appendEvent(threadId, { kind: 'tool_pending', turnId, role: 'assistant', content: 'Preparing delegation',
    meta: { contextEvidence: modelToolEvidence(message, { providerId: 'openai', model: 'gpt-test' }),
      modelHistorySnapshot: modelToolEvidence(message, { providerId: 'openai', model: 'gpt-test' }) } })
  history.push({ ...message, addomHistory: { turnId, sourceEventId: call.eventId } })
  const text = `Delegated fixture finding ${n}.`
  if (disabled) declineDisabledDelegation({ tc, toolInput: tc.input, moaPolicy: {}, providerId: 'openai', model: 'gpt-test',
    activeThreadId: threadId, activeTurnId: turnId, stepId: `${turnId}:step:1`, stepSequence: 1, stepStartedAt: 1,
    history, turnToolResults: [], send: () => {}, persistTimelineEvent: (kind, options) => appendEvent(threadId, { kind, turnId, ...options }) })
  else emitDelegationToolResult({ tc, toolInput: tc.input, delegationInput: tc.input, providerId: 'openai', model: 'gpt-test', decision,
    delegationEnvelope: { text, status, delegationId: `delegation-${n}`, agents: [], errors: [] }, delegationIsError: isError,
    activeThreadId: threadId, activeTurnId: turnId, stepId: `${turnId}:step:1`, stepSequence: 1, stepStartedAt: 1,
    history, turnToolResults: [], send: () => {}, persistTimelineEvent: (kind, options) => appendEvent(threadId, { kind, turnId, ...options }), trimText: text => text })
  if (mixed) {
    const result = buildToolResultMessage(`read-${n}`, 'read_file', 'Exact read evidence', false)
    const row = appendEvent(threadId, { kind: 'tool_result', turnId, role: 'assistant', content: 'Exact read evidence',
      meta: { toolName: 'read_file', isError: false, contextEvidence: modelToolEvidence(result) } })
    history.push({ ...result, addomHistory: { turnId, sourceEventId: row.eventId } })
  }
}

const compact = (threadId, history, seen = []) => compactHistoryForContextWindow(history, { threadId, force: true, modelLimit: 16000,
  providerId: 'anthropic', model: 'synthetic', apiKey: 'synthetic', summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 },
  summarizer: async (_p, _k, messages) => { seen.push(messages); return fixtureResponse(messages, fixtureSummary('Returned fixture findings remain attributed.')) } })

for (const outcome of [{}, { status: 'failed', isError: true }, { status: 'declined', decision: 'denied' },
  { status: 'cancelled', decision: 'cancelled' }, { disabled: true }, { mixed: true }]) {
  test(`delegation after a checkpoint closes its batch and stays in the next checkpoint's recent context (${JSON.stringify(outcome)})`, async () => {
    const threadId = registerProject(path.join(scratch, `after-${JSON.stringify(outcome)}`.replace(/[^a-z0-9-]/gi, '_'))).activeThread.id
    for (let n = 0; n < 6; n++) {
      appendEvent(threadId, { kind: 'user_message', turnId: `initial-${n}`, role: 'user', content: `Fixture request ${n}` })
      appendEvent(threadId, { kind: 'assistant_message', turnId: `initial-${n}`, role: 'assistant', content: `Fixture answer ${n}. `.repeat(200) })
    }
    const first = await compact(threadId, contextSourcesToHistory(readContinuitySources({ threadId }).sources))
    assert.equal(first.checkpointCommitted, true, first.reason)
    const history = [], turnId = 'later'
    appendEvent(threadId, { kind: 'user_message', turnId, role: 'user', content: 'Later delegation request' })
    delegation(threadId, turnId, history, 77, outcome)
    appendEvent(threadId, { kind: 'assistant_message', turnId, role: 'assistant', content: 'Later answer' })
    const page = readContinuitySources({ threadId })
    assert.equal(page.gaps.filter(g => g.code === 'model_visible_evidence_unavailable').length, 0)
    const resultSource = page.sources.find(s => s.meta?.toolCallId === 'delegate-77')
    assert.equal(resultSource.meta.modelHistorySnapshot.providerId, 'openai')
    assert.equal(resultSource.meta.contextEvidence.model, 'gpt-test')
    const replay = applyPersistedToolHistory([{ role: 'user', content: 'Later delegation request', addomHistory: { turnId } },
      { role: 'assistant', content: 'Later answer', addomHistory: { turnId } }], page.sources, { providerId: 'openai', model: 'gpt-test', authMethod: 'api_key' })
    assert.ok(replay.some(m => Array.isArray(m.content) && m.content.some(p => p.type === 'tool-result' && p.toolCallId === 'delegate-77')))
    const seen = []
    const result = await compact(threadId, contextSourcesToHistory(page.sources), seen)
    // The next section summarizes the exchange since the first one, with the delegation's call and result whole.
    assert.equal(result.checkpointCommitted, true, result.reason)
    assert.notEqual(result.checkpointId, first.checkpointId)
    const parts = seen[0].flatMap(m => Array.isArray(m.content) ? m.content : [])
    assert.ok(parts.some(p => p.type === 'tool-call' && p.toolCallId === 'delegate-77'))
    assert.ok(parts.some(p => p.type === 'tool-result' && p.toolCallId === 'delegate-77'))
  })
}

test('a pending synchronous delegation cannot be cut in the middle', () => {
  const call = buildAssistantToolUseMessage('', [{ id: 'active', name: 'delegate_tasks', input: {} }], { includeReasoningPart: false })
  const sources = [{ eventId: 1, turnId: 'one', kind: 'assistant_message', content: 'Earlier completed step' },
    { eventId: 2, turnId: 'one', kind: 'tool_pending', meta: { contextEvidence: modelToolEvidence(call) } },
    { eventId: 3, turnId: 'one', kind: 'provider_tool_status', lifecycle: 'active', content: 'Waiting for agents' }]
  assert.deepEqual(completedSourceCuts(sources), [1])
})

test('a delegating thread compacts with matched captured call/results', async () => {
  const threadId = registerProject(path.join(scratch, 'thread')).activeThread.id
  const history = [{ role: 'system', content: 'Fixture system' }]
  for (let n = 0; n < 8; n++) {
    const turnId = `turn-${n}`
    appendEvent(threadId, { kind: 'user_message', turnId, role: 'user', content: `Request ${n}` })
    delegation(threadId, turnId, history, n)
    appendEvent(threadId, { kind: 'assistant_message', turnId, role: 'assistant', content: `Agent returned fixture finding ${n}. `.repeat(160) })
  }
  const db = getDb(), originals = db.prepare('SELECT event_id,payload_json,meta_json,content FROM chat_events WHERE thread_id=? ORDER BY event_id').all(threadId)
  const page = readContinuitySources({ threadId }), rows = contextSourcesToHistory(page.sources)
  const calls = rows.flatMap(row => Array.isArray(row.content) ? row.content.filter(p => p.type === 'tool-call') : [])
  const results = rows.flatMap(row => Array.isArray(row.content) ? row.content.filter(p => p.type === 'tool-result') : [])
  assert.equal(results.length, calls.length)
  assert.deepEqual(results.map(p => p.toolCallId), calls.map(p => p.toolCallId))
  assert.equal(page.gaps.filter(g => g.code === 'model_visible_evidence_unavailable').length, 0)
  assert.deepEqual(db.prepare('SELECT event_id,payload_json,meta_json,content FROM chat_events WHERE thread_id=? ORDER BY event_id').all(threadId), originals)
  const result = await compactHistoryForContextWindow(rows, { threadId, force: true, modelLimit: 16000,
    providerId: 'anthropic', model: 'synthetic', apiKey: 'synthetic', summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 },
    summarizer: async (_p, _k, messages) => fixtureResponse(messages, fixtureSummary('Delegated fixture findings 0–7 were returned.')) })
  assert.equal(result.status, 'applied', result.reason)
  assert.equal(result.checkpointCommitted, true)
  assert.deepEqual(readContinuitySources({ threadId }).sources.filter(s => s.kind === 'tool_result').map(s => s.eventId),
    page.sources.filter(s => s.kind === 'tool_result').map(s => s.eventId), 'no duplicate tool results')
})
