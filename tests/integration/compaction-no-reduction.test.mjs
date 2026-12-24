import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { handleManualLocalCompactionCommand } from '../../src/main/chat/chat-stream-manual-local-compaction.mjs'
import { applyCompactionIfNeeded } from '../../src/main/chat/chat-compaction-events.mjs'
import { fixtureResponse, fixtureSummary, segmentCommit } from './context-summary-fixture.mjs'
import { assembleContext, countContextEnvelope } from '../../src/main/chat/continuity/context-assembly.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-compact-no-op-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent, listTimeline } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const summaryOptions = { providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelLimit: 32000,
  summaryModelLimits: { inputTokens: 32000, outputTokens: 4000 }, retryWait: async () => {} }
const historyFor = threadId => contextSourcesToHistory(readContinuitySources({ threadId }).sources)
function seed(name, words = 5, turns = 8) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < turns; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: 'Observation. '.repeat(Array.isArray(words) ? words[n] : words) })
  }
  return threadId
}
async function command(threadId, summarizer, { modelLimit = 32000 } = {}) {
  const history = historyFor(threadId), original = structuredClone(history), sent = []
  let compaction
  const writer = createCanonicalRootEventWriter({ threadId, turnId: 'compact', send: (channel, payload) => sent.push({ channel, payload }) })
  writer.persistTimelineEvent.commitAndProject = writer.commitAndProject
  await handleManualLocalCompactionCommand({ history, activeThreadId: threadId, activeTurnId: 'compact',
    providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic', modelContext: { limitTokens: modelLimit },
    applyCompactionIfNeeded, persistTimelineEvent: writer.persistTimelineEvent,
    send: (channel, payload) => sent.push({ channel, payload }),
    compactHistoryForContextWindow: async (rows, options) => {
      compaction = await compactHistoryForContextWindow(rows, { ...summaryOptions, ...options, summarizer })
      return compaction
    } })
  return { compaction, history, original, sent }
}

// The kept tail: a manual compaction has no minimum. Older turns are summarized
// wherever the long answers sit; the latest exchange stays verbatim.
for (const modelLimit of [32000, 1000000]) for (const older of [false, true]) test(`manual compaction summarizes older turns at ${modelLimit} tokens (${older ? 'long older answers' : 'long recent answers'})`, async () => {
  const long = modelLimit === 1000000 ? 4000 : 2000
  const words = older ? [long, long, 5, 5, 5, 5, 5, 5] : [5, 5, 5, 5, 5, 5, long, long]
  const threadId = seed(`placement-${modelLimit}-${older}`, words)
  let calls = 0
  const outcome = await command(threadId, async (_p, _k, rows) => { calls++; return fixtureResponse(rows) }, { modelLimit })
  const events = listTimeline(threadId).filter(row => row.kind === 'context_compacted')
  assert.equal(events.length, 1)
  assert.equal(outcome.sent.filter(row => ['chat:context-compacted', 'chat:notice'].includes(row.channel)).length, 1)
  assert.ok(calls > 0)
  assert.ok(loadContextCheckpoint({ threadId }), outcome.compaction.reason)
})

for (const older of [false, true]) test(`unrecorded manual compaction keeps the latest exchange (${older ? 'long older answers' : 'long recent answers'})`, async () => {
  const history = Array.from({ length: 8 }, (_, n) => [
    { role: 'user', content: `Request ${n}`, addomHistory: { turnId: `old-${n}` } },
    { role: 'assistant', content: 'Observation. '.repeat((older ? n < 2 : n >= 6) ? 4000 : 5), addomHistory: { turnId: `old-${n}` } },
  ]).flat()
  let calls = 0
  const result = await compactHistoryForContextWindow(history, { ...summaryOptions, modelLimit: 1000000, force: true,
    summarizer: async (_p, _k, rows) => { calls++; return fixtureResponse(rows) } })
  assert.ok(calls > 0)
  assert.equal(result.compacted, true, result.reason)
  // The checkpoint: the latest exchange is recent text inside the checkpoint message.
  const checkpoint = result.history.at(-1)
  assert.equal(checkpoint.addomContext?.kind, 'checkpoint_summary')
  // Long recent answers leave only the latest exchange; short ones keep several within 15k.
  const recent = checkpoint.content.split('<latest-messages>')[1]
  assert.ok(recent.includes('User: Request 7'))
  assert.equal(recent.includes('User: Request 6'), older)
  assert.ok(!recent.includes('User: Request 0'))
})

// The kept tail: one exchange with nothing older is summarized whole and nothing is kept.
test('a one-turn context is summarized whole', async () => {
  const threadId = seed('protected', 4000, 1)
  let calls = 0
  const result = await compactHistoryForContextWindow(historyFor(threadId), { ...summaryOptions, threadId, force: true,
    summarizer: async (_p, _k, rows) => { calls++; return fixtureResponse(rows) } })
  assert.equal(calls, 1)
  assert.equal(result.checkpointCommitted, true, result.reason)
  assert.ok(!result.history.find(row => row.addomContext?.kind === 'checkpoint_summary').content.includes('<latest-messages>'))
})

for (const equal of [false, true]) test(`a checked ${equal ? 'equal-sized' : 'growing'} summary is rejected inside publication before any checkpoint, head or committed notice`, () => {
  const threadId = seed(`publication-${equal}`, 5)
  const plan = prepareContextCheckpoint({ threadId, cutEventId: Infinity })
  const summaryText = fixtureSummary('Oversized candidate. '.repeat(300))
  const assembly = { budget: { modelWindowTokens: 32000 } }
  const candidate = assembleContext({ ...assembly, facts: plan.facts, summaryText })
  assert.equal(candidate.status, 'ready')
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop',
    progress: { version: 1, beforeTokens: equal ? candidate.inputTokens : 300 }, assembly, turnId: 'compact' })
  assert.equal(result.committed, false)
  assert.equal(result.reason, 'no_reduction')
  assert.equal(loadContextCheckpoint({ threadId }), null)
  assert.equal(getDb().prepare('SELECT count(*) n FROM continuity_checkpoints WHERE thread_id=?').get(threadId).n, 0)
  assert.equal(listTimeline(threadId).some(row => row.kind === 'context_compacted'), false)
})

test('publication refuses empty coverage before any head or committed notice', () => {
  const threadId = seed('empty-publication', 100), plan = prepareContextCheckpoint({ threadId, cutEventId: 0 })
  assert.equal(plan.coverage.length, 0)
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, fixtureSummary()), summaryMethod: 'llm', completion: 'stop' })
  assert.equal(result.committed, false)
  assert.equal(result.reason, 'no_reducible_sources')
  assert.equal(loadContextCheckpoint({ threadId }), null)
  assert.equal(listTimeline(threadId).some(row => row.kind === 'context_compacted'), false)
})

function edgeHistory(name, tailRepeats, olderTurns = 4) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < olderTurns + 3; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `edge-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `edge-${n}`,
      content: n < olderTurns ? 'old body '.repeat(220) : 'recent tail body '.repeat(tailRepeats) })
  }
  return { threadId, history: [{ role: 'system', content: 'Runtime' }, ...historyFor(threadId),
    { role: 'user', content: 'Current request', addomHistory: { turnId: 'current' } }] }
}

for (const tail of [2200, 2300, 2350]) test(`hard-window recovery compacts a conversation just over the window with tail=${tail}`, async t => {
  const { threadId, history } = edgeHistory(`edge-${tail}`, tail)
  const before = countContextEnvelope(history, {}, { providerId: summaryOptions.providerId, model: summaryOptions.model })
  assert.ok(before > 32000 && before < 35200, `the fixture must exceed U by less than the floor: ${before}`)
  let calls = 0
  const result = await compactHistoryForContextWindow(history, { ...summaryOptions, threadId, activeTurnId: 'current',
    summarizer: async (_p, _k, rows) => { calls++; return fixtureResponse(rows) } })
  t.diagnostic(JSON.stringify({ tail, before, status: result.status, reason: result.reason,
    reducibleSourceTokens: result.progress?.reducibleSourceTokens, maxReductionTokens: result.progress?.maxReductionTokens }))
  assert.equal(result.checkpointCommitted, true, result.reason)
  const saved = loadContextCheckpoint({ threadId })
  assert.ok(saved.progress.reductionTokens > 0)
  const after = countContextEnvelope(result.history, {}, { providerId: summaryOptions.providerId, model: summaryOptions.model })
  assert.ok(after <= 32000, `the final dispatch must fit: ${after}`)
  assert.equal(calls, 1, 'one summary call is sufficient')
  // The kept tail is a share of the compaction point (about 3.4k here), so the ~7k latest reply is
  // summarized rather than kept as recent text.
  const latest = history.filter(row => row.role === 'assistant').at(-1).content
  assert.ok(!result.history.find(row => row.addomContext?.kind === 'checkpoint_summary').content.includes(`Assistant: ${latest}`))
  t.diagnostic(JSON.stringify({ tail, before, after, calls, reductionTokens: saved.progress.reductionTokens,
    reducibleSourceTokens: saved.progress.reducibleSourceTokens, minimumProgressTokens: saved.progress.minimumProgressTokens }))
})

// The kept tail: a share of the compaction point stays as text beside the summary, so an
// over-window recent tail compacts on both paths instead of stopping.
for (const olderTurns of [0, 4]) test(`an over-window recent tail compacts automatically and on /compact, with olderTurns=${olderTurns}`, async () => {
  const { threadId, history } = edgeHistory(`no-fit-${olderTurns}`, 2500, olderTurns)
  let calls = 0
  const summarizer = async (_p, _k, rows) => { calls++; return fixtureResponse(rows) }
  const automatic = await compactHistoryForContextWindow(history, { ...summaryOptions, threadId, activeTurnId: 'current', summarizer })
  assert.equal(automatic.checkpointCommitted, true, automatic.reason)
  assert.ok(countContextEnvelope(automatic.history) <= summaryOptions.modelLimit)
  appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 'edge-late', content: 'recent tail body '.repeat(2500) })
  const manual = await compactHistoryForContextWindow(historyFor(threadId), { ...summaryOptions, threadId, summarizer, force: true })
  assert.equal(manual.checkpointCommitted, true, manual.reason)
  assert.equal(calls, 2)
})

for (const providerCount of [false, true]) test(`publication accepts a positive below-floor hard-window reduction (provider count=${providerCount})`, () => {
  const threadId = seed(`minimum-over-window-publication-${providerCount}`, 800), plan = prepareContextCheckpoint({ threadId, cutEventId: Infinity })
  const summaryText = fixtureSummary('Checked concise summary.'), assembly = { budget: { modelWindowTokens: 32000 },
    systemMessages: [{ role: 'system', content: 'recent tail body '.repeat(6600) }] }
  const candidate = assembleContext({ ...assembly, facts: plan.facts, summaryText })
  assert.equal(candidate.status, 'ready')
  const beforeTokens = providerCount ? candidate.inputTokens + 100 : Math.max(32001, candidate.inputTokens + 100)
  const minimumProgressTokens = 3200
  assert.ok(beforeTokens - candidate.inputTokens < minimumProgressTokens)
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop',
    ...(providerCount ? { beforeCount: { tokens: 32001, countSource: 'provider_count' } } : {}),
    progress: { version: 1, beforeTokens, minimumProgressTokens }, assembly, turnId: 'compact' })
  assert.equal(result.committed, true, result.reason)
})

test('an unexpectedly growing generated candidate yields one skipped command outcome and retains original history', async () => {
  const threadId = seed('generated', 1150, 4)
  let calls = 0
  // Enough new source qualifies for generation, but the checked output is
  // larger than the removed span. Exercise the real engine and command notice.
  const outcome = await command(threadId, async (_p, _k, rows) => {
    calls++; return fixtureResponse(rows, fixtureSummary('Large checked summary. '.repeat(4000)))
  })
  assert.ok(calls > 0)
  assert.equal(outcome.compaction.compacted, false)
  assert.deepEqual(outcome.history, outcome.original)
  assert.equal(loadContextCheckpoint({ threadId }), null)
  const notices = outcome.sent.filter(row => ['chat:context-compacted', 'chat:notice'].includes(row.channel))
  assert.equal(notices.length, 1)
  assert.equal(notices[0].payload.skipReason, 'no_reduction')
  const events = listTimeline(threadId).filter(row => row.kind === 'context_compacted')
  assert.equal(events.length, 1)
  assert.equal(events[0].meta.status, 'skipped')
})
