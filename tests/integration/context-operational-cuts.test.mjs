import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureResponse } from './context-summary-fixture.mjs'
import { completedSourceCuts, olderSourceCut, pendingSourceEventIds } from '../../src/main/chat/continuity/context-source-policy.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-operational-cuts-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { readContinuitySources, recordContinuitySource } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { loadContextCheckpoint, assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const kinds = ['approval_countdown', 'provider_tool_status']
const options = { activeTurnId: 'current', modelLimit: 16000, providerId: 'anthropic', model: 'fixture', apiKey: 'fixture',
  force: true, retryWait: async () => {}, summaryModelLimits: { inputTokens: 16000, outputTokens: 2000 } }
function sources({ status = true, finished = false } = {}) {
  return Array.from({ length: 6 }, (_, n) => [
    { eventId: n * 10 + 1, turnId: `t${n}`, kind: 'user_message', role: 'user', content: 'Request' },
    ...(status ? kinds.map((kind, i) => ({ eventId: n * 10 + 2 + i, turnId: `t${n}`, kind, lifecycle: 'active' })) : []),
    { eventId: n * 10 + 8, turnId: `t${n}`, kind: 'assistant_message', role: 'assistant', content: 'Work', lifecycle: finished ? 'active' : 'completed' },
    ...(finished ? [{ eventId: n * 10 + 9, turnId: `t${n}`, kind: 'turn_completed', lifecycle: 'completed' }] : []),
  ]).flat()
}
function fixture(name, finishTurns = false) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < 12; n++) {
    const writer = createCanonicalRootEventWriter({ threadId, turnId: `t${n}` })
    writer.persistTimelineEvent('user_message', { role: 'user', content: `Request ${n}` })
    for (const kind of kinds) writer.persistTimelineEvent(kind, { role: kind === 'provider_tool_status' ? 'assistant' : 'system', content: 'Operational activity', lifecycle: 'active', progressiveKey: `${kind}:${n}` })
    writer.persistTimelineEvent('assistant_message', { role: 'assistant', content: `Finding ${n}. ` + 'observation '.repeat(500) })
    if (finishTurns) writer.persistTimelineEvent('turn_completed', { role: 'system' })
  }
  const history = [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Continue', addomHistory: { turnId: 'current' } }]
  return { threadId, history }
}

test('active operational kinds never freeze completed batch cuts, even in legacy threads without terminal rows', () => {
  const clean = sources({ status: false }), active = sources()
  assert.deepEqual(completedSourceCuts(active), completedSourceCuts(clean))
  assert.equal(olderSourceCut(active, { cutEventId: 58 }), 58)
  assert.deepEqual(pendingSourceEventIds(active), [])
})

test('finished turns settle mutable substantive rows while genuinely live streams and tool batches stay protected', () => {
  const finished = sources({ finished: true })
  assert.equal(completedSourceCuts(finished).at(-1), 58)
  assert.deepEqual(pendingSourceEventIds(finished), [])
  const active = [{ eventId: 1, turnId: 'live', kind: 'assistant_message', lifecycle: 'active' }]
  assert.deepEqual(completedSourceCuts(active), [])
  assert.deepEqual(pendingSourceEventIds(active), [1])
  const call = { eventId: 2, turnId: 'live', kind: 'tool_pending', meta: { contextEvidence: { message: { role: 'assistant', content: [
    { type: 'tool-call', toolCallId: 'pending', toolName: 'read_file', input: { path: 'a' } }] } } } }
  assert.deepEqual(pendingSourceEventIds([call]), [2])
})

test('the real compaction entry advances past active countdowns and provider statuses', async () => {
  const f = fixture('legacy-active')
  const result = await compactHistoryForContextWindow(f.history, { ...options, threadId: f.threadId,
    summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(result.status, 'applied', result.reason)
  const saved = loadContextCheckpoint({ threadId: f.threadId })
  assert.ok(saved.throughEventId > 10)
  assert.ok(!JSON.stringify(result.history).includes('Operational activity'))
  const source = readContinuitySources({ threadId: f.threadId }).sources.find(s => s.kind === 'provider_tool_status')
  recordContinuitySource(getDb(), { ...source, content: 'Late operational update', lifecycle: 'completed' })
  const restored = assembleFromCheckpoint({ threadId: f.threadId, assembly: { budget: { modelWindowTokens: 16000 },
    systemMessages: [f.history[0]], currentMessages: [f.history[1]], activeTurnId: 'current' } })
  assert.equal(restored.status, 'ready', restored.reason)
})

test('canonical terminal events settle progressive operational sources without granting approval', () => {
  const f = fixture('settled', true)
  const rows = getDb().prepare("SELECT lifecycle,payload_json FROM chat_events WHERE thread_id=? AND kind IN ('approval_countdown','provider_tool_status')").all(f.threadId)
  assert.equal(rows.length, 24)
  assert.ok(rows.every(row => row.lifecycle === 'completed'))
  assert.ok(rows.every(row => !JSON.parse(row.payload_json).timeline.meta.decision))
  assert.ok(readContinuitySources({ threadId: f.threadId }).sources.filter(s => kinds.includes(s.kind)).every(s => s.lifecycle === 'completed'))
})

test('late operational deliveries cannot resurrect a settled turn or fail its producer', () => {
  const f = fixture('late-delivery', true)
  const writer = createCanonicalRootEventWriter({ threadId: f.threadId, turnId: 't0' })
  const result = writer.persistTimelineEvent('provider_tool_status', { role: 'assistant', content: 'Late status', lifecycle: 'active',
    progressiveKey: 'provider_tool_status:0' })
  assert.equal(result.advanced, false)
  const row = getDb().prepare("SELECT lifecycle FROM chat_events WHERE thread_id=? AND turn_id='t0' AND kind='provider_tool_status'").get(f.threadId)
  assert.equal(row.lifecycle, 'completed')
})
