import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-continuity-source-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

function thread(name) {
  return registerProject(path.join(scratch, name)).activeThread.id
}

test('source reads retain full user and model-visible tool text beyond display limits and survive reload', () => {
  const threadId = thread('full')
  const request = 'first\n' + 'é漢 '.repeat(8000) + '\nlast instruction'
  const visible = 'tool text '.repeat(30000) + ' LAST RESULT'
  appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: 'one', content: request })
  appendEvent(threadId, { kind: 'tool_result', role: 'assistant', turnId: 'one', content: visible,
    meta: { toolName: 'read_file', isError: false, contextEvidence: { version: 1,
      message: { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call', toolName: 'read_file', output: { type: 'text', value: visible } }] } } } })
  closeDb()
  const result = readContinuitySources({ threadId })
  assert.equal(result.sources[0].content, request)
  assert.equal(result.sources[1].meta.contextEvidence.message.content[0].output.value, visible)
  assert.equal(result.sources[1].content, visible)
  assert.deepEqual(result.gaps, [])
})

test('complete cursor reads include middle and archived legacy rows, with a frozen watermark and thread isolation', () => {
  const threadId = thread('pages'), foreign = thread('foreign')
  for (let i = 0; i < 1610; i++) appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${i}`, content: `request ${i}` })
  appendEvent(foreign, { kind: 'user_message', role: 'user', content: 'foreign secret' })
  const first = readContinuitySources({ threadId, limit: 200 })
  appendEvent(threadId, { kind: 'user_message', role: 'user', content: 'after watermark' })
  const sources = [...first.sources]
  let page = first
  while (page.hasMore) {
    page = readContinuitySources({ threadId, afterEventId: page.nextEventId, throughEventId: first.throughEventId, limit: 200 })
    sources.push(...page.sources)
  }
  assert.equal(sources.length, 1610)
  assert.equal(sources[0].content, 'request 0')
  assert.equal(sources[805].content, 'request 805')
  assert.equal(sources.at(-1).content, 'request 1609')
  assert.ok(sources.every(s => s.threadId === threadId))
  assert.equal(readContinuitySources({ threadId, afterEventId: first.throughEventId }).sources[0].content, 'after watermark')
})

test('backfill is idempotent and non-destructive; missing legacy evidence is explicit', () => {
  const threadId = thread('backfill'), db = getDb()
  const eventId = Number(db.prepare("INSERT INTO chat_events (thread_id, turn_id, kind, role, content, meta_json, created_at) VALUES (?, 'old', 'tool_result', 'assistant', 'Old excerpt', ?, 1)")
    .run(threadId, JSON.stringify({ toolName: 'git_commit', isError: false })).lastInsertRowid)
  const before = db.prepare('SELECT * FROM chat_events WHERE event_id = ?').get(eventId)
  const first = readContinuitySources({ threadId })
  assert.ok(first.gaps.some(g => g.eventId === eventId && g.code === 'model_visible_evidence_unavailable'))
  assert.deepEqual(readContinuitySources({ threadId }), first)
  assert.deepEqual(db.prepare('SELECT * FROM chat_events WHERE event_id = ?').get(eventId), before)
})

test('sources are atomic with event persistence and disappear on thread deletion', () => {
  const threadId = thread('atomic'), db = getDb()
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1)
  assert.throws(() => db.transaction(() => {
    appendEvent(threadId, { kind: 'user_message', role: 'user', content: 'must roll back' })
    throw new Error('rollback')
  })(), /rollback/)
  assert.deepEqual(readContinuitySources({ threadId }).sources, [])
  appendEvent(threadId, { kind: 'user_message', role: 'user', content: 'delete me' })
  assert.equal(readContinuitySources({ threadId }).sources.length, 1)
  db.prepare('DELETE FROM chat_events WHERE thread_id = ?').run(threadId)
  db.prepare('DELETE FROM chat_threads WHERE id = ?').run(threadId)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM continuity_event_sources WHERE thread_id = ?').get(threadId).n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM continuity_source_state WHERE thread_id = ?').get(threadId).n, 0)
})

test('progressive reasoning archives once at finalization while its live row remains recoverable', () => {
  const threadId = thread('stream-final'), db = getDb()
  const writer = createCanonicalRootEventWriter({ threadId, turnId: 'stream' })
  for (let n = 1; n <= 20; n++) writer.persistTimelineEvent('execution_reasoning_chunk', {
    content: 'a'.repeat(n * 10000), progressiveKey: 'reasoning', lifecycle: 'active' })
  assert.equal(db.prepare('SELECT count(*) n FROM continuity_event_sources WHERE thread_id=?').get(threadId).n, 0)
  assert.equal(listTimeline(threadId)[0].content.length, 200000)
  // A crash before settlement still leaves the full latest text in the canonical row.
  assert.equal(readContinuitySources({ threadId }).sources[0].content.length, 200000)
  writer.persistTimelineEvent('execution_reasoning_chunk', { content: 'a'.repeat(200000) + ' final', progressiveKey: 'reasoning', lifecycle: 'completed' })
  assert.equal(readContinuitySources({ threadId }).sources[0].content.length, 200006)
})

test('approval decisions stay in the source ledger but never consume timeline page slots', () => {
  const threadId = thread('approval-page'), writer = createCanonicalRootEventWriter({ threadId, turnId: 'one' })
  writer.persistTimelineEvent('user_message', { role: 'user', content: 'Request' })
  for (let n = 0; n < 12; n++) writer.persistTimelineEvent('approval_decision', {
    meta: { approvalId: `choice-${n}`, explicitUserDecision: true, decision: 'denied', scope: 'once' } })
  writer.persistTimelineEvent('assistant_message', { role: 'assistant', content: 'Response' })
  assert.deepEqual(listTimeline(threadId, { limit: 2 }).map(e => e.kind), ['user_message', 'assistant_message'])
  assert.equal(readContinuitySources({ threadId }).sources.filter(s => s.kind === 'approval_decision').length, 12)
})

test('new compaction events are not incorrectly reported as unverified legacy summaries', () => {
  const threadId = thread('new-summary')
  createCanonicalRootEventWriter({ threadId, turnId: 'summary' }).persistTimelineEvent('context_compacted', { content: 'Summary' })
  assert.deepEqual(readContinuitySources({ threadId }).gaps, [])
})

test('large progressive evidence is stored outside bounded canonical payloads and advances atomically', () => {
  const threadId = thread('large-progressive')
  const writer = createCanonicalRootEventWriter({ threadId, turnId: 'large' })
  const full = 'é'.repeat(2100000)
  const options = (text, lifecycle) => ({ role: 'assistant', content: 'display preview', lifecycle,
    progressiveKey: 'tool-evidence', meta: { toolName: 'read_file', isError: false, contextEvidence: {
      version: 1, message: { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'large',
        toolName: 'read_file', output: { type: 'text', value: text } }] } } } })
  writer.persistTimelineEvent('tool_result', options('partial', 'active'))
  writer.persistTimelineEvent('tool_result', options(full, 'succeeded'))
  const result = readContinuitySources({ threadId })
  assert.equal(result.sources.length, 1)
  assert.equal(result.sources[0].meta.contextEvidence.message.content[0].output.value, full)
  assert.deepEqual(result.gaps, [])
  const row = getDb().prepare('SELECT payload_json FROM chat_events WHERE thread_id = ?').get(threadId)
  assert.ok(row.payload_json.length < 10000)
  assert.ok(JSON.parse(row.payload_json).timeline.meta.contextEvidenceRef.sha256)
})

test('a source write failure rolls back its canonical event instead of acknowledging partial persistence', () => {
  const threadId = thread('source-failure'), db = getDb()
  db.exec("CREATE TRIGGER continuity_source_test_failure BEFORE INSERT ON continuity_event_sources BEGIN SELECT RAISE(ABORT, 'source unavailable'); END")
  try {
    const writer = createCanonicalRootEventWriter({ threadId, turnId: 'failed' })
    assert.throws(() => writer.persistTimelineEvent('user_message', { role: 'user', content: 'must not be partially saved' }), /source unavailable/)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_events WHERE thread_id = ?').get(threadId).n, 0)
  } finally { db.exec('DROP TRIGGER continuity_source_test_failure') }
})
