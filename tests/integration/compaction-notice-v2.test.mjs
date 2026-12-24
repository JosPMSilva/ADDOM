// Gate 2, contract 0a: compact checkpoint notices and latest-only local replay.
// The checkpoint row keeps the full lists; the notice keeps a reference and
// counts, so its size stays flat as history grows.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fixtureSummary, segmentCommit } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-notice-v2-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline, exportThread, importThread } = await import('../../src/main/workspace/workspace-store.mjs')
const { mapEventRow } = await import('../../src/main/workspace/workspace-store-utils.mjs')
const { buildToolResultMessage, buildAssistantToolUseMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { checkpointNoticeGaps, checkpointNoticeUserRetention } = await import('../../src/main/chat/continuity/checkpoint-notice-meta.mjs')
const { contextNoticeWriter } = await import('../../src/main/chat/continuity/context-notice-writer.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { isOperationalSource } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { restoreLocalCompactionHistory, applyLocalCompactionHistory } = await import('../../src/main/chat/local-compaction-history.mjs')
const { mapTimelineFromPersistedEvents } = await import('../../src/renderer/store/chat/timeline-hydration.mjs')
const { buildCompactionNotice } = await import('../../src/renderer/components/chat/compaction-notice-model.mjs')
const { createRendererTranslator } = await import('../../src/renderer/i18n/index.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const t = createRendererTranslator({ locale: 'en' })
const SYSTEM = { role: 'system', content: 'You are ADDOM. Notice v2 fixture.' }
const BUDGET = { modelWindowTokens: 1_000_000, outputReserveTokens: 8000 }
// Fields bounded by the job's window, not by thread length.
const PER_JOB = ['summaryText', 'reductionTree', 'summaryUsage', 'factProjection', 'attributedUserRequests']
const LIST_KEYS = new Set(['archive', 'archivedSources', 'gaps', 'userRetention', 'noticeVersion'])

let threads = 0
function thread() {
  const root = path.join(scratch, 'projects', `p${++threads}`)
  fs.mkdirSync(root, { recursive: true })
  const registration = registerProject(root)
  return { threadId: registration.activeThread.id, projectId: registration.project.id, history: [] }
}
function user(s, turnId, content) {
  const event = appendEvent(s.threadId, { kind: 'user_message', role: 'user', turnId, content })
  s.history.push({ role: 'user', content, addomHistory: { turnId, sourceEventId: event.eventId } })
}
function assistant(s, turnId, content) {
  const event = appendEvent(s.threadId, { kind: 'assistant_message', role: 'assistant', turnId, content })
  s.history.push({ role: 'assistant', content, addomHistory: { turnId, sourceEventId: event.eventId } })
}
function toolResult(s, turnId, archives) {
  const call = { id: `call_${turnId}`, name: 'read_file', input: { path: 'batch' } }
  const pending = buildAssistantToolUseMessage('', [call])
  appendEvent(s.threadId, { kind: 'tool_pending', turnId, role: 'assistant', content: '', meta: { contextEvidence: modelToolEvidence(pending) } })
  const result = `read ${archives.length} files\n`
  const message = buildToolResultMessage(call.id, call.name, result, false, { archivedSources: archives })
  const event = appendEvent(s.threadId, { kind: 'tool_result', role: 'tool', turnId, content: result, meta: {
    toolName: call.name, toolInput: call.input, isError: false, decision: 'approved',
    executionFacts: archives.map(payload => ({ version: 1, type: 'source_archive', payload })),
    originalToolResult: captureOriginalToolResult(result, call.id, result), contextEvidence: modelToolEvidence(message) } })
  message.addomHistory = { sourceEventId: event.eventId, turnId }
  pending.addomHistory = { turnId }
  s.history.push(pending, message)
}
const file = (name, size = 10) => ({ kind: 'project_file', sourceId: `project_file:${name}`, path: name, sizeBytes: size })
// `batches` tool results of `perBatch` distinct files each, then one plain turn.
function archiveThread(batches, perBatch, extra = () => []) {
  const s = thread()
  for (let b = 0; b < batches; b++) {
    user(s, `t${b}`, `Read batch ${b}`)
    toolResult(s, `t${b}`, [...Array.from({ length: perBatch }, (_, i) => file(`b${b}/f${i}.txt`)), ...extra(b)])
    assistant(s, `t${b}`, `Batch ${b} read. ` + 'Finding. '.repeat(20))
  }
  user(s, 'tail', 'Keep going')
  assistant(s, 'tail', 'Continuing.')
  return s
}
function commit(s) {
  const plan = prepareContextCheckpoint({ threadId: s.threadId })
  assert.ok(plan.coverage, JSON.stringify(plan).slice(0, 400))
  const summaryText = fixtureSummary(`Summary through ${plan.throughEventId}.`)
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop', turnId: 'compaction',
    assembly: { systemMessages: [SYSTEM], currentMessages: [], budget: BUDGET } })
  assert.equal(result.status, 'committed', JSON.stringify({ status: result.status, reason: result.reason }))
  return result
}
const noticeEvent = (threadId, checkpointId) => listTimeline(threadId, { limit: 10000 })
  .find(e => e.kind === 'context_compacted' && e.meta?.checkpointId === checkpointId)
const omit = (value, keys) => Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)))
const withoutLists = value => JSON.parse(JSON.stringify(value, (k, v) => LIST_KEYS.has(k) ? undefined : v))
// The meta an older writer stored: the same payload with the full lists.
const v1Meta = (meta, checkpoint) => ({ ...omit(meta, ['noticeVersion']),
  userRetention: checkpoint.userRetention || null, gaps: checkpoint.gaps })

test('0a-1: notice size is flat at 1k, 5k and 10k recorded sources', () => {
  const rows = []
  for (const total of [1000, 5000, 10000]) {
    const s = archiveThread(100, total / 100)
    const committed = commit(s)
    const event = noticeEvent(s.threadId, committed.checkpoint.id)
    const meta = event.meta
    assert.equal(meta.noticeVersion, 2)
    assert.equal(meta.archivedSources, undefined)
    assert.equal(meta.archive, undefined)
    const bounded = Buffer.byteLength(JSON.stringify(omit(meta, PER_JOB)))
    const db = getDb()
    const sourceCopy = db.prepare('SELECT length(source_json) AS n FROM continuity_event_sources WHERE thread_id=? AND event_id=?').get(s.threadId, event.eventId)?.n
    const row = db.prepare('SELECT length(checkpoint_json) AS n FROM continuity_checkpoints WHERE id=?').get(committed.checkpoint.id).n
    const perJob = Object.fromEntries(PER_JOB.map(k => [k, Buffer.byteLength(JSON.stringify(meta[k] ?? null))]))
    rows.push({ total, bounded, notice: Buffer.byteLength(JSON.stringify(meta)), sourceCopy, checkpointRow: row, perJob })
    assert.ok(bounded <= 64 * 1024, `bounded notice ${bounded} B at ${total} sources`)
  }
  console.log('[0a-1]', JSON.stringify(rows))
  const spread = Math.max(...rows.map(r => r.bounded)) - Math.min(...rows.map(r => r.bounded))
  assert.ok(spread <= 128, `bounded size varies by ${spread} B across 1k..10k sources`)
})

test('0a-1: retention ids and gaps become counts that stay flat', () => {
  const ids = n => Array.from({ length: n }, (_, i) => i + 1)
  const sizes = [1000, 10000].map(n => {
    const retention = checkpointNoticeUserRetention({ version: 3, budgetTokens: 20000, optionalTokens: 5, selectedSourceIds: ids(n),
      omittedSourceIds: ids(n), deferredSourceIds: ids(3), summarizedSourceIds: ids(n), coveredSourceIds: ids(n) })
    assert.deepEqual(retention.counts, { selectedSourceIds: n, omittedSourceIds: n, deferredSourceIds: 3, summarizedSourceIds: n, coveredSourceIds: n })
    assert.equal(retention.budgetTokens, 20000)
    const gaps = checkpointNoticeGaps(ids(n).map(i => ({ code: i % 3 ? 'legacy_source_completeness_unverified' : 'source_archive_bytes_unavailable', eventId: i, severity: 'disclosed' })))
    assert.equal(gaps.count, n)
    assert.equal(gaps.first.length, 20)
    assert.equal(gaps.codes.legacy_source_completeness_unverified + gaps.codes.source_archive_bytes_unavailable, n)
    return JSON.stringify(retention).length + JSON.stringify(gaps).length
  })
  assert.ok(sizes[1] - sizes[0] <= 32, `retention+gaps grew ${sizes[1] - sizes[0]} B from 1k to 10k ids`)
  assert.equal(checkpointNoticeUserRetention(null), null)
})

test('0a-2/0a-4: commit, restart and hydrate give the same timeline and notice card as a full-list notice', () => {
  const s = archiveThread(6, 20)
  const committed = commit(s)
  closeDb()
  const events = listTimeline(s.threadId, { limit: 1000 })
  const event = events.find(e => e.kind === 'context_compacted')
  assert.equal(event.meta.noticeVersion, 2)
  const checkpoint = loadContextCheckpoint({ threadId: s.threadId, checkpointId: committed.checkpoint.id })
  const legacy = events.map(e => e === event ? { ...e, meta: v1Meta(e.meta, checkpoint) } : e)
  const hydrated = mapTimelineFromPersistedEvents(events, { threadId: s.threadId })
  const hydratedLegacy = mapTimelineFromPersistedEvents(legacy, { threadId: s.threadId })
  assert.deepEqual(withoutLists(hydrated), withoutLists(hydratedLegacy))
  const card = buildCompactionNotice(hydrated.toolActivity.find(row => row.compactionResult), { t })
  const legacyCard = buildCompactionNotice(hydratedLegacy.toolActivity.find(row => row.compactionResult), { t })
  assert.ok(card?.title)
  assert.deepEqual(card, legacyCard)
  // Source policy: the notice stays operational, so it is never summarized.
  const source = readContinuitySources({ threadId: s.threadId }).sources.find(row => row.eventId === event.eventId)
  assert.ok(source && isOperationalSource(source))
})

test('0a-5: export and import round-trip the v2 notice without list fields', async () => {
  const s = archiveThread(4, 10)
  const committed = commit(s)
  const original = noticeEvent(s.threadId, committed.checkpoint.id)
  const exported = await exportThread(s.threadId)
  const exportedNotice = exported.events.find(e => e.kind === 'context_compacted')
  assert.equal(exportedNotice.meta.archivedSources, undefined)
  const imported = await importThread(s.projectId, exported)
  const copy = listTimeline(imported.thread.id, { limit: 1000 }).find(e => e.kind === 'context_compacted')
  for (const key of ['noticeVersion', 'gaps', 'userRetention', 'checkpointId', 'summaryText', 'counts', 'tokens', 'historyVerification'])
    assert.deepEqual(copy.meta[key], original.meta[key], key)
})

// Today's replay before 0a: every notice parsed, newest local summary applied.
function replayAllNotices(threadId, history) {
  const events = getDb().prepare("SELECT * FROM chat_events WHERE thread_id = ? AND kind = 'context_compacted' ORDER BY event_id ASC").all(threadId).map(mapEventRow)
  return applyLocalCompactionHistory(history, events)
}
function replayChain(K, { localEvery = 10, newestLocalAt = null, payloadBytes = 50_000 } = {}) {
  const s = thread()
  const db = getDb()
  const history = [SYSTEM]
  const pad = 'x'.repeat(payloadBytes)
  for (let i = 0; i < K; i++) {
    const turnId = `h${i}`
    history.push({ role: 'user', content: `q${i}`, addomHistory: { turnId } }, { role: 'assistant', content: `a${i}`, phase: '', addomHistory: { turnId } })
    const writer = contextNoticeWriter({ threadId: s.threadId, turnId, db })
    const local = newestLocalAt == null ? i % localEvery === 0 : i === newestLocalAt
    if (local) writer.persistTimelineEvent('context_compacted', { role: 'system', content: 'Context compacted.', meta: { status: 'applied', compactionStrategy: 'local_summary',
      localHistorySummary: { text: `Local summary ${i}`, boundary: { turnId, role: 'assistant', phase: '' } } } })
    else writer.persistTimelineEvent('context_compacted', { role: 'system', canonicalEventId: `checkpoint:sim_${s.threadId}_${i}:committed`,
      content: 'Context checkpoint committed.', meta: { checkpointId: `sim_${i}`, state: 'committed', summaryText: `cp ${i}`, archivedSources: [{ sourceId: 'x', description: pad }] } })
  }
  return { ...s, history }
}
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const timeIt = (fn, runs = 7) => median(Array.from({ length: runs }, () => { const t0 = performance.now(); fn(); return performance.now() - t0 }))

test('0a-6: latest-only local replay equals the all-notices parse, and its cost is flat in K', () => {
  const cases = [replayChain(300), replayChain(300, { newestLocalAt: 0 }), replayChain(300, { newestLocalAt: -1 }), replayChain(30)]
  for (const s of cases) assert.deepEqual(restoreLocalCompactionHistory(s.threadId, s.history), replayAllNotices(s.threadId, s.history))
  const [k300, , , k30] = cases
  const latest300 = timeIt(() => restoreLocalCompactionHistory(k300.threadId, k300.history))
  const latest30 = timeIt(() => restoreLocalCompactionHistory(k30.threadId, k30.history))
  const all300 = timeIt(() => replayAllNotices(k300.threadId, k300.history), 3)
  console.log('[0a-6]', JSON.stringify({ latestOnlyMsK30: +latest30.toFixed(2), latestOnlyMsK300: +latest300.toFixed(2), allNoticesMsK300: +all300.toFixed(2) }))
  assert.ok(latest300 <= 4 * latest30 + 5, `latest-only ${latest300.toFixed(2)} ms at K=300 vs ${latest30.toFixed(2)} ms at K=30`)
  assert.ok(latest300 < all300, 'latest-only is cheaper than parsing every notice')
})
