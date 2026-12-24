import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { segmentCommit } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-review-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { assembleContext } = await import('../../src/main/chat/continuity/context-assembly.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const assembly = { systemMessages: [{ role: 'system', content: 'Runtime' }], budget: { modelWindowTokens: 100000, outputReserveTokens: 1000 } }
function thread(name) { return registerProject(path.join(scratch, name)).activeThread.id }
function commit(plan) {
  return commitContextCheckpoint({ plan, turnId: 'compaction', ...segmentCommit(plan, 'Previous attributed findings.'), completion: 'stop', assembly,
    })
}
function turn(id, n, size = 30) {
  appendEvent(id, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `User ${n}\n  exact\n- list` })
  appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: `Answer ${n} ` + 'text '.repeat(size) })
}
// The kept tail: when everything fits, only the latest exchange stays, as checkpoint text.
test('a checkpoint keeps the latest exchange as text, then three new turns remain verbatim beside it', () => {
  const id = thread('tail')
  for (let n = 0; n < 7; n++) turn(id, n)
  const plan = prepareContextCheckpoint({ threadId: id })
  assert.ok(plan.sources.every(s => s.turnId !== 't6'))
  assert.ok(plan.tailSources.every(s => s.turnId === 't6'))
  assert.equal(commit(plan).status, 'committed')
  for (let n = 7; n < 10; n++) turn(id, n)
  const result = assembleFromCheckpoint({ threadId: id, assembly })
  assert.equal(result.status, 'ready')
  const checkpoint = result.messages.find(m => m.addomContext?.kind === 'checkpoint_summary').content
  assert.ok(checkpoint.includes(`User: User 6\n  exact\n- list\n\nAssistant: Answer 6 `))
  for (let n = 7; n < 10; n++) {
    assert.ok(result.messages.some(m => m.role === 'assistant' && m.content === `Answer ${n} ` + 'text '.repeat(30)))
    assert.ok(result.messages.some(m => m.role === 'user' && m.content === `User ${n}\n  exact\n- list`))
  }
  turn(id, 10, 10000)
  assert.equal(assembleFromCheckpoint({ threadId: id, assembly: { ...assembly, budget: { modelWindowTokens: 3000 } } }).status, 'needs_compaction')
})
test('legacy completeness is disclosed while genuinely missing model evidence blocks', () => {
  const id = thread('legacy'), db = getDb()
  db.prepare("INSERT INTO chat_events(thread_id,turn_id,kind,role,content,created_at) VALUES (?,'t','assistant_message','assistant','Old findings',1)").run(id)
  const result = commit(prepareContextCheckpoint({ threadId: id, cutEventId: Infinity }))
  assert.equal(result.status, 'committed')
  assert.ok(result.checkpoint.gaps.some(g => g.code === 'legacy_source_completeness_unverified' && g.severity === 'disclosed'))
  // The notice keeps counts and the first gaps, not the whole list.
  assert.equal(result.payload.gaps.count, result.checkpoint.gaps.length)
  assert.ok(result.payload.gaps.codes.legacy_source_completeness_unverified >= 1)
  assert.ok(result.payload.gaps.first.some(g => g.code === 'legacy_source_completeness_unverified' && g.severity === 'disclosed'))
  assert.equal(result.payload.historyVerification, 'older_history_unverified')
  const missing = thread('missing')
  db.prepare("INSERT INTO chat_events(thread_id,turn_id,kind,role,content,created_at) VALUES (?,'t','tool_result','assistant','Only an excerpt',1)").run(missing)
  assert.equal(commit(prepareContextCheckpoint({ threadId: missing, cutEventId: Infinity })).reason, 'context_source_gaps')
})
test('tool batches are contiguous, role correct, ordered and cannot reuse a completed call id', () => {
  const call = { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'a', toolName: 'read_file', input: {} }] }
  const result = { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a', output: 'ok' }] }
  for (const rows of [[call, { role: 'user', content: 'interrupt' }, result], [{ ...call, role: 'user' }, result],
    [call, { ...result, role: 'assistant' }], [call, result, call, result]]) {
    assert.equal(assembleContext({ ...assembly, recentMessages: rows }).reason, 'incomplete_tool_batch')
  }
  assert.equal(assembleContext({ ...assembly, recentMessages: [call, result] }).status, 'ready')
})
test('a mutable tool result is never summarized before it finalizes, and cuts keep batches complete', () => {
  const id = thread('active-tool')
  for (let n = 0; n < 4; n++) turn(id, n)
  createCanonicalRootEventWriter({ threadId: id, turnId: 't0' }).persistTimelineEvent('tool_result', { lifecycle: 'active',
    meta: { contextEvidence: { version: 1, message: { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a', toolName: 'read_file', output: 'partial' }] } } } })
  const plan = prepareContextCheckpoint({ threadId: id, cutEventId: Infinity })
  // The cut snaps to completed batches, so the live result stays after it.
  assert.ok(!plan.sources.some(s => s.kind === 'tool_result'), 'the active result is not summarized')
  assert.ok(plan.tailSources.some(s => s.kind === 'tool_result'))
  const cutId = plan.sources.find(s => s.kind === 'assistant_message' && s.turnId === 't2').eventId - 1
  const cut = prepareContextCheckpoint({ threadId: id, cutEventId: cutId })
  assert.ok(!cut.sources.some(s => s.turnId === 't2'))
  assert.ok(!cut.sources.some(s => s.kind === 'assistant_message' && s.turnId === 't2'))
})
