// There is no total time cap. A job ends only when it shows no activity for the stall time (300 s);
// a job that keeps producing runs as long as it needs, and the check call always runs. The tests
// below make one silent stretch reach the stall time.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureResponse, fixtureSummary, segmentCommit } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-compaction-deadline-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { compactHistoryForContextWindow } = await import('../../src/main/chat/context-compaction.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { resetProviderCountCacheForTests } = await import('../../src/main/chat/context-provider-count.mjs')
const { resetProviderCountCooldownsForTests } = await import('../../src/main/api-clients/provider-token-count.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.beforeEach(t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('network disabled') })
  resetProviderCountCacheForTests(); resetProviderCountCooldownsForTests()
})
const options = { modelLimit: 30000, force: true, providerId: 'anthropic', model: 'fixture', apiKey: 'synthetic',
  activeTurnId: 'compact', summaryModelLimits: { inputTokens: 12000, outputTokens: 3000 }, retryWait: async () => {} }
const history = [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Continue' }]
function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  t.mock.method(performance, 'now', () => Date.now())
  return ms => t.mock.timers.tick(ms)
}
function thread(name) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < 8; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `old-${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `old-${n}`, content: `Recorded finding ${n}. `.repeat(200) })
  }
  return threadId
}
const flush = () => new Promise(resolve => setImmediate(resolve))
const notices = id => getDb().prepare("SELECT count(*) n FROM chat_events WHERE thread_id=? AND kind='context_compacted'").get(id).n
function expired(result, id, previous = null) {
  assert.equal(result.status, 'failed')
  assert.equal(result.reason, 'compaction_stalled')
  assert.equal(result.compacted, false)
  assert.deepEqual(result.history, history)
  assert.equal(loadContextCheckpoint({ threadId: id })?.id || null, previous?.id || null)
}

test('a 60 s rate-limit wait and a 130 s call each stay under the stall time, and the job commits', async t => {
  const id = thread('retry'), tick = clock(t)
  let calls = 0
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    retryWait: async ms => { assert.equal(ms, 60000); tick(ms) },
    summarizer: async (_p, _k, messages) => {
      if (++calls === 1) throw Object.assign(new Error('rate limited'), { statusCode: 429, responseHeaders: { 'retry-after': '60' } })
      tick(130000); return fixtureResponse(messages)
    } })
  assert.equal(result.status, 'applied', result.reason)
  assert.equal(calls, 2, 'the rate-limited call and its retry')
  assert.equal(notices(id), 1)
})

test('streamed output keeps a long call alive, and the call record keeps its timing', async t => {
  const id = thread('streaming'), tick = clock(t)
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages, _settings, onChunk) => {
      tick(30000); onChunk('first')
      for (let n = 0; n < 6; n++) { tick(100000); onChunk('more') }
      return fixtureResponse(messages)
    } })
  assert.equal(result.status, 'applied', result.reason)
  const draft = result.summaryLedger.attempts[0]
  assert.equal(draft.firstOutputMs, 30000)
  assert.equal(draft.outputChunks, 7)
  assert.equal(draft.longestSilenceMs, 100000)
  assert.ok(draft.elapsedMs >= 630000, 'a working call may run past the old 180 s cap')
})

test('one silent call of 250 s is not a stall: the job commits', async t => {
  const id = thread('silent-250'), tick = clock(t)
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages) => { tick(250000); return fixtureResponse(messages) } })
  assert.equal(result.status, 'applied', result.reason)
})

test('silence after streamed output is still a stall', async t => {
  const id = thread('stream-then-silent'), tick = clock(t)
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages, _settings, onChunk) => { onChunk('start'); tick(300001); return fixtureResponse(messages) } })
  expired(result, id)
  assert.equal(result.summaryLedger.stallMs, 300000)
})

test('an abort-ignoring model is raced and cannot commit its late result', async t => {
  const id = thread('late-provider'), tick = clock(t)
  let release, entered = false, observed, calls = 0, signal
  const gate = new Promise(resolve => { release = resolve })
  const pending = compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages, settings) => {
      calls++; signal = settings.abortSignal; entered = true
      if (calls === 1) await gate
      return fixtureResponse(messages)
    } }).then(value => { observed = value; return value })
  try {
    for (let n = 0; n < 20 && !entered; n++) await flush()
    assert.equal(entered, true)
    tick(300000); await flush()
    assert.ok(observed, 'the stall must settle even when a provider ignores its abort signal')
    expired(observed, id)
    assert.equal(observed.summaryLedger.costUsd, null, 'an unanswered paid call has unknown cost, not zero')
    assert.equal(observed.summaryLedger.usageIncomplete, true)
    assert.equal(signal.aborted, true)
  } finally { release(); await pending; await flush() }
  assert.equal(calls, 1, 'no quality-check call may follow a late map')
  assert.equal(notices(id), 0)
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
})

test('the after-envelope counter cannot cause a late checkpoint commit', async t => {
  const id = thread('after-count'), tick = clock(t)
  let counts = 0
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    providerId: 'openai', model: 'gpt-6-luna', countAnchor: null,
    providerCount: { fetchImpl: async () => {
      if (++counts === 2) tick(300001)
      return new Response(JSON.stringify({ input_tokens: counts === 1 ? 25000 : 1000 }), { status: 200 })
    } }, summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(counts, 2)
  expired(result, id)
  assert.equal(notices(id), 0)
})

test('a later timed-out job preserves the previous authoritative checkpoint', async t => {
  const id = thread('previous-head')
  const first = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(first.status, 'applied', first.reason)
  const previous = loadContextCheckpoint({ threadId: id })
  for (let n = 0; n < 8; n++) appendEvent(id, { kind: 'assistant_message', role: 'assistant', turnId: `new-${n}`,
    content: `New uncached finding ${n}. `.repeat(200) })
  const tick = clock(t)
  const result = await compactHistoryForContextWindow(history, { ...options, threadId: id,
    summarizer: async (_p, _k, messages) => { tick(300001); return fixtureResponse(messages) } })
  expired(result, id, previous)
  assert.deepEqual(loadContextCheckpoint({ threadId: id }), previous)
  assert.equal(notices(id), 1)
})

test('transaction stall checks roll back checkpoint, notice and head together', () => {
  const id = thread('transaction'), plan = prepareContextCheckpoint({ threadId: id, cutEventId: Infinity })
  const text = fixtureSummary('Verified recorded findings.')
  const failure = Object.assign(new Error('stalled'), { code: 'compaction_stalled', name: 'CompactionStallError' })
  let checkedAfterWrite = false
  const compactionJob = { assertActive() {
    if (getDb().prepare('SELECT 1 FROM continuity_checkpoints WHERE thread_id=?').get(id)) {
      checkedAfterWrite = true; throw failure
    }
  } }
  assert.throws(() => commitContextCheckpoint({ plan, ...segmentCommit(plan, text), summaryMethod: 'llm', completion: 'stop', compactionJob,
    turnId: 'seed', route: { providerId: 'anthropic', model: 'fixture' },
    assembly: { budget: { modelWindowTokens: 1000000 }, currentMessages: [], systemMessages: [] } }), failure)
  assert.equal(checkedAfterWrite, true)
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
  assert.equal(notices(id), 0)
  assert.equal(getDb().prepare('SELECT count(*) n FROM continuity_checkpoints WHERE thread_id=?').get(id).n, 0)
})

test('a caller abort remains an abort rather than a recoverable stall', async () => {
  const id = thread('caller-abort'), controller = new AbortController()
  controller.abort()
  await assert.rejects(compactHistoryForContextWindow(history, { ...options, threadId: id, abortSignal: controller.signal,
    summarizer: async () => assert.fail('no provider call after cancellation') }), { name: 'AbortError' })
  assert.equal(loadContextCheckpoint({ threadId: id }), null)
})

test('the stall time stays 300 s unless a test run sets a valid override, and no time box remains', async () => {
  const { compactionStallMs, createCompactionJobDeadline } = await import('../../src/main/chat/continuity/compaction-job-deadline.mjs')
  const previous = process.env.ADDOM_COMPACTION_STALL_MS
  try {
    delete process.env.ADDOM_COMPACTION_STALL_MS
    assert.equal(compactionStallMs(), 300000)
    for (const bad of ['abc', '1000', '5000000', '600000.5']) {
      process.env.ADDOM_COMPACTION_STALL_MS = bad
      assert.equal(compactionStallMs(), 300000, bad)
    }
    process.env.ADDOM_COMPACTION_STALL_MS = '600000'
    assert.equal(compactionStallMs(), 600000)
    const job = createCompactionJobDeadline()
    assert.equal('remainingMs' in job, false)
    assert.equal(job.failureLedger().stallMs, 600000)
    job.dispose()
  } finally {
    if (previous === undefined) delete process.env.ADDOM_COMPACTION_STALL_MS
    else process.env.ADDOM_COMPACTION_STALL_MS = previous
  }
})
