import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { measureDispatchEnvelope, contextReductionBetween } from '../../src/main/chat/dispatch-envelope-snapshot.mjs'
import {
  MANIFEST_SNAPSHOT_INTERVAL,
  __resetStoredDispatchesForTests,
  entryHasReasoning,
  entryHasToolCalls,
  entryIsExecutionEvidence,
  entryRole,
  rebuildDispatchManifest,
  storedDispatch,
} from '../../src/main/chat/dispatch-manifest-store.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-dispatch-manifest-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { createCanonicalRootEventWriter } = await import('../../src/main/chat/canonical-root-event-writer.mjs')
const { createDispatchEnvelopeObserver } = await import('../../src/main/chat/dispatch-envelope-events.mjs')
const { loadDispatchWithManifest } = await import('../../src/main/chat/dispatch-manifest-store.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
test.afterEach(__resetStoredDispatchesForTests)

const route = { providerId: 'deepseek', model: 'fixture' }
const turn = n => [{ role: 'user', content: `Request ${n} about the parser.`, addomHistory: { sourceEventId: 10 * n + 1 } },
  { role: 'assistant', content: `Answer ${n}: the parser keeps its tokens.`, addomHistory: { sourceEventId: 10 * n + 2 } }]
const conversation = turns => [{ role: 'system', content: 'Fixed host instruction.' },
  ...Array.from({ length: turns }, (_, n) => turn(n)).flat()]

function thread(name) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  const rows = []
  const observe = (messages, turnId = 'turn') => {
    const writer = createCanonicalRootEventWriter({ threadId, turnId, send: () => {} })
    const snapshot = measureDispatchEnvelope({ ...route, messages, threadId, turnId })
    createDispatchEnvelopeObserver({ threadId, persistTimelineEvent: (kind, options) => {
      rows.push(options.meta)
      return writer.persistTimelineEvent(kind, options)
    } })(snapshot)
    return snapshot
  }
  return { threadId, rows, observe }
}

test('stored dispatches rebuild to the manifest that was measured, round after round', () => {
  const { threadId, rows, observe } = thread('round-trip')
  const measured = [1, 2, 3, 4].map(n => observe(conversation(n), `turn-${n}`))
  assert.equal(rows[0].contextDispatch.manifestStore.kind, 'snapshot')
  assert.deepEqual(rows.slice(1).map(row => row.contextDispatch.manifestStore.kind), ['delta', 'delta', 'delta'])
  assert.equal(rows[0].contextDispatch.manifest, undefined)
  for (const snapshot of measured) {
    const loaded = loadDispatchWithManifest({ threadId, requestId: snapshot.requestId })
    assert.deepEqual(loaded.manifest, snapshot.manifest)
    assert.equal(loaded.envelopeHash, snapshot.envelopeHash)
  }
  assert.equal(loadDispatchWithManifest({ threadId }).requestId, measured[3].requestId)
})

test('entries carry a role code and their own estimate, telling evidence and tool rounds apart', () => {
  const reply = { role: 'assistant', content: [{ type: 'reasoning', text: 'Checking.' }, { type: 'text', text: 'Done.' }],
    addomHistory: { sourceEventId: 7 } }
  const evidence = { role: 'system', content: 'ADDOM prior-turn context', addomHistory: { sourceEventId: 7, contextKind: 'execution_evidence' } }
  const pending = { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: {} }],
    addomHistory: { sourceEventId: 8 } }
  const { manifest } = measureDispatchEnvelope({ ...route, messages: [reply, evidence, pending] })
  assert.deepEqual(manifest.map(entryRole), ['assistant', 'system', 'assistant'])
  assert.deepEqual(manifest.map(entryIsExecutionEvidence), [false, true, false])
  assert.deepEqual(manifest.map(entryHasReasoning), [true, false, false])
  assert.deepEqual(manifest.map(entryHasToolCalls), [false, false, true])
  assert.equal(manifest[0].identity, manifest[1].identity)
  assert.ok(manifest.every(entry => entry.e > 0 && entry.bodyHash.length === 16))
})

test('an append round over 5,000 messages stores under 1 KB', () => {
  const base = Array.from({ length: 5000 }, (_, n) => ({ role: n % 2 ? 'assistant' : 'user', content: `Message ${n} of the long thread.`,
    addomHistory: { sourceEventId: n + 1 } }))
  const before = measureDispatchEnvelope({ ...route, messages: base, threadId: 'long' })
  const after = measureDispatchEnvelope({ ...route, threadId: 'long', messages: [...base,
    { role: 'assistant', content: 'The newest reply.', addomHistory: { sourceEventId: 5001 } },
    { role: 'user', content: 'The newest request.', addomHistory: { sourceEventId: 5002 } }] })
  const stored = storedDispatch(after, { snapshot: before, seq: 0 })
  assert.equal(stored.manifestStore.kind, 'delta')
  assert.ok(JSON.stringify(stored.manifestStore).length < 1024)
  assert.ok(JSON.stringify(stored).length < 1024, `stored dispatch is ${JSON.stringify(stored).length} bytes`)
  const root = storedDispatch(before)
  assert.deepEqual(rebuildDispatchManifest([stored, root]), after.manifest)
})

test('a deleted middle delta leaves no manifest and raises nothing', () => {
  const { threadId, observe } = thread('broken-chain')
  const measured = [1, 2, 3].map(n => observe(conversation(n), `turn-${n}`))
  const db = getDb()
  const ids = db.prepare("SELECT event_id FROM chat_events WHERE thread_id = ? AND kind = 'runtime_diagnostics' ORDER BY event_id").all(threadId)
  db.prepare('DELETE FROM chat_events WHERE event_id = ?').run(ids[1].event_id)
  assert.equal(loadDispatchWithManifest({ threadId }), null)
  assert.equal(loadDispatchWithManifest({ threadId, requestId: measured[2].requestId }), null)
  assert.deepEqual(loadDispatchWithManifest({ threadId, requestId: measured[0].requestId }).manifest, measured[0].manifest)
})

test('an unknown manifest version or an unreadable link leaves no manifest', () => {
  const root = storedDispatch(measureDispatchEnvelope({ ...route, messages: conversation(1) }))
  const next = measureDispatchEnvelope({ ...route, messages: conversation(2) })
  const delta = storedDispatch(next, { snapshot: { ...measureDispatchEnvelope({ ...route, messages: conversation(1) }), requestId: root.requestId }, seq: 0 })
  assert.deepEqual(rebuildDispatchManifest([delta, root]), next.manifest)
  assert.equal(rebuildDispatchManifest([delta, { ...root, manifestStore: { ...root.manifestStore, version: 3 } }]), null)
  assert.equal(rebuildDispatchManifest([{ ...delta, manifestStore: { ...delta.manifestStore, version: 1 } }, root]), null)
  assert.equal(rebuildDispatchManifest([{ ...delta, manifestStore: { ...delta.manifestStore, keep: [[0, 999]] } }, root]), null)
  assert.equal(rebuildDispatchManifest([{ ...delta, manifestStore: { ...delta.manifestStore, baseRequestId: 'other' } }, root]), null)
})

test('rebuilding reads only the rows back to the last snapshot, which comes every 64 dispatches', () => {
  const { threadId, rows, observe } = thread('bounded-read')
  const messages = conversation(2)
  for (let n = 0; n < MANIFEST_SNAPSHOT_INTERVAL + 6; n++) {
    messages.push({ role: 'user', content: `Follow-up ${n}`, addomHistory: { sourceEventId: 1000 + n } })
    observe([...messages], `turn-${n}`)
  }
  const kinds = rows.map(row => row.contextDispatch.manifestStore.kind)
  assert.deepEqual([kinds[0], kinds[1], kinds[63], kinds[64], kinds[65]], ['snapshot', 'delta', 'delta', 'snapshot', 'delta'])
  let read = 0
  const db = getDb()
  const counting = { prepare: sql => {
    const statement = db.prepare(sql)
    return { iterate: function* (...args) { for (const row of statement.iterate(...args)) { read += 1; yield row } } }
  } }
  const loaded = loadDispatchWithManifest({ threadId, db: counting })
  assert.equal(read, 6)
  assert.equal(loaded.manifest.length, messages.length)
})

test('a route change or a new checkpoint summary starts a new snapshot', () => {
  const { rows, observe } = thread('snapshot-triggers')
  observe(conversation(1))
  observe(conversation(2))
  const summarized = [{ role: 'system', content: 'Fixed host instruction.' },
    { role: 'assistant', content: 'Summary of turns 0 and 1.', addomContext: { kind: 'checkpoint_summary' } }, ...turn(2)]
  observe(summarized)
  observe([...summarized, ...turn(3)])
  assert.deepEqual(rows.map(row => row.contextDispatch.manifestStore.kind), ['snapshot', 'delta', 'snapshot', 'delta'])
  const before = measureDispatchEnvelope({ ...route, messages: conversation(2), threadId: 'route' })
  const other = measureDispatchEnvelope({ ...route, model: 'other', messages: conversation(3), threadId: 'route' })
  assert.equal(storedDispatch(other, { snapshot: before, seq: 0 }).manifestStore.kind, 'snapshot')
})

test('the first comparison after a reload finds the previous stored dispatch', () => {
  const { threadId, rows, observe } = thread('reload')
  const earlier = observe([{ role: 'user', content: 'old context '.repeat(500) }], 'old')
  __resetStoredDispatchesForTests()
  const later = observe([{ role: 'user', content: 'New request' }], 'new')
  assert.equal(rows[1].comparisonState, 'available')
  assert.equal(rows[1].contextReduction.reason, 'turn_boundary_selection')
  assert.equal(rows[1].contextReduction.beforeEnvelopeHash, earlier.envelopeHash)
  assert.equal(rows[1].contextReduction.afterEnvelopeHash, later.envelopeHash)
  assert.equal(rows[1].contextDispatch.manifestStore.kind, 'snapshot')
  assert.equal(loadDispatchWithManifest({ threadId }).requestId, later.requestId)
})

test('full manifests stored before deltas still load and compare without a false reduction', () => {
  const threadId = registerProject(path.join(scratch, 'legacy')).activeThread.id
  const messages = conversation(2)
  const current = measureDispatchEnvelope({ ...route, messages, threadId })
  const legacy = { ...current, requestId: 'legacy-request', manifestVersion: undefined, manifest: messages.map((message, index) => {
    const fullHash = current.manifest[index].bodyHash + '0'.repeat(48)
    return { identity: message.addomHistory?.sourceEventId ? `source:${message.addomHistory.sourceEventId}` : `body:${fullHash}`,
      bodyHash: fullHash, ...(message.addomHistory?.sourceEventId ? { sourceId: String(message.addomHistory.sourceEventId) } : {}) }
  }) }
  delete legacy.manifestVersion
  appendEvent(threadId, { kind: 'runtime_diagnostics', role: 'system', turnId: 'legacy', content: '', meta: { threadId, contextDispatch: legacy } })
  const loaded = loadDispatchWithManifest({ threadId })
  assert.equal(loaded.requestId, 'legacy-request')
  assert.deepEqual(loaded.manifest.map(entry => [entry.identity, entry.bodyHash]), current.manifest.map(entry => [entry.identity, entry.bodyHash]))
  assert.equal(contextReductionBetween(loaded, { ...current, envelopeHash: 'changed' }), null)
})

test('reductions count duplicate identities with their multiplicity', () => {
  const reply = { role: 'assistant', content: 'Done.', addomHistory: { sourceEventId: 7 } }
  const evidence = { role: 'system', content: 'ADDOM prior-turn context', addomHistory: { sourceEventId: 7, contextKind: 'execution_evidence' } }
  const request = { role: 'user', content: 'Next', addomHistory: { sourceEventId: 9 } }
  const before = measureDispatchEnvelope({ ...route, threadId: 'dupes', turnId: 'a', messages: [reply, evidence, request] })
  const after = measureDispatchEnvelope({ ...route, threadId: 'dupes', turnId: 'a', messages: [reply, request] })
  const reduction = contextReductionBetween(before, after)
  assert.equal(reduction.omittedMessages, 1)
  assert.deepEqual(reduction.omittedSourceIds, ['7'])
  assert.equal(contextReductionBetween(before, { ...before, envelopeHash: 'same-rows' }), null)
})
