import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixtureResponse } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-upshift-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { prepareRecordedContextRequest } = await import('../../src/main/chat/continuity/recorded-context-request.mjs')
const { loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { checkpointRestore } = await import('../../src/main/chat/continuity/recorded-context-compaction.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const options = { providerId: 'anthropic', model: 'small-fixture', apiKey: 'synthetic', modelLimit: 128000,
  summaryModelLimits: { inputTokens: 16000, outputTokens: 3000 }, activeTurnId: 'now', retryWait: async () => {} }

async function checkpoint(name, { words = 1500, ...route } = {}) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  const originals = []
  for (let n = 0; n < 10; n++) {
    const content = `Original ${n}\n` + `unique source ${n} `.repeat(words)
    originals.push(content)
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content })
  }
  const first = await prepareRecordedContextRequest({ ...options, ...route, threadId, force: true,
    history: [{ role: 'system', content: 'Runtime' }, { role: 'user', content: 'Current request' }],
    summarizer: async (_p, _k, messages) => fixtureResponse(messages) })
  assert.equal(first.compaction.compacted, true)
  return { threadId, originals, first, head: loadContextCheckpoint({ threadId }) }
}

test('a 128k checkpoint does not replace fitting original sources on a 1M destination dispatch', async () => {
  const { threadId, originals, first, head } = await checkpoint('upshift')
  let calls = 0
  const next = await prepareRecordedContextRequest({ ...options, threadId, model: 'large-fixture', modelLimit: 1000000,
    history: first.outgoingRequest.messages, serializeRequest: request => JSON.stringify(request),
    summarizer: async () => { calls++; throw new Error('No paid work is necessary') } })
  assert.equal(next.status, 'ready')
  assert.equal(calls, 0)
  const outgoing = JSON.parse(next.outgoingRequest)
  for (const text of originals) assert.ok(outgoing.messages.some(m => m.content === text))
  assert.ok(!outgoing.messages.some(m => m.addomContext?.kind === 'checkpoint_summary'))
  assert.equal(outgoing.messages.filter(m => m.content === 'Current request').length, 1)
  assert.equal(loadContextCheckpoint({ threadId }).id, head.id, 'old receipts/head must not be rewritten')
  assert.equal(next.compaction.sourceReassembly.reason, 'checkpoint_policy_changed')
  assert.ok(next.compaction.sourceReassembly.inputTokens <= 1000000)
  const oldRoute = await prepareRecordedContextRequest({ ...options, threadId, history: first.outgoingRequest.messages })
  assert.equal(oldRoute.compaction.status, 'restored')
})

test('the pre-turn restore takes the same original-source path as the round after a window expansion', async () => {
  const { threadId, originals, first } = await checkpoint('upshift-restore')
  const restore = modelWindowTokens => checkpointRestore(first.outgoingRequest.messages, { threadId, activeTurnId: 'now',
    providerId: options.providerId, model: 'large-fixture', contextBudget: { modelWindowTokens } })
  const wider = restore(1000000)
  assert.equal(wider.status, 'ready')
  for (const text of originals) assert.ok(wider.messages.some(m => m.content === text), 'the 1M dispatch is priced from the originals')
  assert.ok(!wider.messages.some(m => m.addomContext?.kind === 'checkpoint_summary'))
  const same = restore(128000)
  assert.equal(same.status, 'ready')
  assert.ok(same.messages.some(m => m.addomContext?.kind === 'checkpoint_summary'), 'the same window restores the checkpoint')
})

for (const [name, original, destination] of [
  ['model', {}, { model: 'other-fixture' }],
  ['auth', { providerId: 'openai', model: 'fixture' }, { providerId: 'openai', model: 'fixture', authMethod: 'account' }],
]) test(`same-U ${name} switch keeps the checked checkpoint without a paid unanchored rebuild`, async () => {
  const { threadId, first, head } = await checkpoint(`same-U-${name}`, { words: 3000, ...original })
  let calls = 0
  const next = await prepareRecordedContextRequest({ ...options, ...original, ...destination, threadId,
    history: first.outgoingRequest.messages,
    summarizer: async () => { calls++; throw new Error('A same-window switch must reuse checked coverage') } })
  assert.equal(next.status, 'ready', next.compaction.reason)
  assert.equal(next.compaction.status, 'restored')
  assert.equal(calls, 0)
  assert.ok(next.outgoingRequest.messages.some(m => m.addomContext?.kind === 'checkpoint_summary'))
  assert.equal(next.compaction.sourceReassembly, undefined)
  assert.equal(loadContextCheckpoint({ threadId }).id, head.id)
})

test('source reassembly checks original source hashes and blocks corrupted history', async () => {
  const { threadId, first } = await checkpoint('corrupt')
  getDb().prepare(`UPDATE continuity_event_sources SET source_json='{}' WHERE thread_id=? AND event_id=(
    SELECT min(event_id) FROM continuity_event_sources WHERE thread_id=?)`).run(threadId, threadId)
  const next = await prepareRecordedContextRequest({ ...options, threadId, modelLimit: 1000000, history: first.outgoingRequest.messages })
  assert.equal(next.outgoingRequest, null)
  assert.ok(['failed', 'blocked'].includes(next.status))
})

test('a destination that still needs reduction rebuilds from original sources, not the smaller checkpoint anchor', async () => {
  const { threadId, first, head } = await checkpoint('rebase-reduction')
  const sent = []
  const next = await prepareRecordedContextRequest({ ...options, threadId, model: 'large-fixture', modelLimit: 1000000,
    summaryModelLimits: { inputTokens: 1000000, outputTokens: 3000 },
    configuredTriggerTokens: 1000, history: first.outgoingRequest.messages,
    summarizer: async (_p, _k, messages) => { sent.push(JSON.stringify(messages)); return fixtureResponse(messages) } })
  assert.equal(next.status, 'ready', next.compaction.reason)
  assert.equal(next.compaction.compacted, true)
  assert.ok(sent.some(request => request.includes('unique source 0')))
  const rebuilt = loadContextCheckpoint({ threadId })
  assert.equal(rebuilt.parentId, head.id)
  assert.ok(rebuilt.throughEventId >= head.throughEventId, 'the rebuild covers what the anchor covered')
  assert.equal(rebuilt.compactionPolicy.inputLimitTokens, 1000000)
})

test('repeated large-window source restorations reuse verified DB bodies and report assembly cost', async t => {
  const { threadId, first, head } = await checkpoint('large-upshift-cost', { words: 14000, modelLimit: 256000 })
  let summaryCalls = 0
  const args = { ...options, threadId, model: 'large-fixture', modelLimit: 1000000, history: first.outgoingRequest.messages,
    summarizer: async () => { summaryCalls++; throw new Error('Full sources fit') } }
  const warm = await prepareRecordedContextRequest(args)
  assert.equal(warm.status, 'ready', warm.compaction.reason)
  const db = getDb(), prepare = db.prepare.bind(db)
  let sourceReads = 0
  t.mock.method(db, 'prepare', sql => {
    if (/SELECT (?:\*|source_json)/.test(sql) && sql.includes('FROM continuity_event_sources')) sourceReads++
    return prepare(sql)
  })
  const stringify = JSON.stringify
  let originalEnvelopeSerializations = 0
  t.mock.method(JSON, 'stringify', (value, ...args) => {
    if (value?.messages?.some(m => typeof m.content === 'string' && m.content.startsWith('Original 0\n'))) originalEnvelopeSerializations++
    return stringify(value, ...args)
  })
  const times = []
  for (let n = 0; n < 5; n++) {
    const start = performance.now(), result = await prepareRecordedContextRequest(args)
    times.push(performance.now() - start)
    assert.equal(result.status, 'ready')
    assert.ok(!result.outgoingRequest.messages.some(m => m.addomContext?.kind === 'checkpoint_summary'))
  }
  assert.equal(sourceReads, 0)
  assert.equal(originalEnvelopeSerializations, 0, 'a stable source revision and envelope must reuse assembly, not repeatedly serialize megabytes')
  assert.equal(summaryCalls, 0)
  assert.equal(loadContextCheckpoint({ threadId }).id, head.id)
  console.log('UPSHIFT_REASSEMBLY_REPORT ' + JSON.stringify({ windowTokens: 1000000,
    envelopeBytes: Buffer.byteLength(JSON.stringify(warm.outgoingRequest)), sourceBodyReads: sourceReads, warmRounds: times.length,
    meanMs: times.reduce((a, b) => a + b, 0) / times.length, maxMs: Math.max(...times), summaryCalls }))
})
