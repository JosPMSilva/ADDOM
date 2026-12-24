import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import Database from 'better-sqlite3'
import { contextHash } from '../../src/main/chat/continuity/context-assembly.mjs'
import { segmentCommit } from './context-summary-fixture.mjs'
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-context-read-cache-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const { getDb, closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, assembleFromCheckpoint, loadContextCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { assembleOriginalContext } = await import('../../src/main/chat/continuity/source-context-reassembly.mjs')
const { recordContinuitySource } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { loadContextSource } = await import('../../src/main/chat/continuity/context-records.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })
const assembly = { systemMessages: [{ role: 'system', content: 'Runtime' }], currentMessages: [{ role: 'user', content: 'Continue' }],
  budget: { modelWindowTokens: 1000000, outputReserveTokens: 4096 } }
function seed(name, cycles = 3) {
  const threadId = registerProject(path.join(scratch, name)).activeThread.id
  for (let n = 0; n < cycles; n++) {
    appendEvent(threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `Request ${n}` })
    appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: `Original ${n} ` + 'evidence '.repeat(3000) })
    const plan = prepareContextCheckpoint({ threadId, preserveRecentTurns: 0 })
    const summaryText = (plan.priorSummary?.text || '') + `\nChecked ${n}`
    const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), assembly, turnId: 'compact', summaryMethod: 'llm', completion: 'stop',
      })
    assert.equal(result.status, 'committed', result.reason)
  }
  return threadId
}
function countedDb(db) {
  const reads = []
  const wrapped = new Proxy(db, { get(target, key) {
    if (key === 'prepare') return sql => {
      const stmt = target.prepare(sql)
      return new Proxy(stmt, { get(statement, prop) {
        const value = Reflect.get(statement, prop, statement)
        if (['get', 'all', 'iterate'].includes(prop)) return (...args) => { reads.push(sql); return value.apply(statement, args) }
        return typeof value === 'function' ? value.bind(statement) : value
      } })
    }
    const value = Reflect.get(target, key, target)
    return typeof value === 'function' ? value.bind(target) : value
  } })
  return { db: wrapped, reads }
}
const sourceBodies = reads => reads.filter(sql => /SELECT\s+(?:\*|source_json)/i.test(sql) && sql.includes('FROM continuity_event_sources'))

test('an append between the source read and cache insertion cannot label an old envelope with a newer revision', t => {
  const threadId = registerProject(path.join(scratch, 'revision-race')).activeThread.id
  appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 'old', content: 'Before concurrent append' })
  const db = getDb(), other = new Database(db.name), prepare = db.prepare.bind(db)
  let appended = false
  try {
    t.mock.method(db, 'prepare', sql => {
      const stmt = prepare(sql)
      if (!sql.includes('SELECT * FROM continuity_event_sources') || !sql.includes('LIMIT ?')) return stmt
      return { all(...args) {
        const rows = stmt.all(...args)
        if (!appended) {
          appended = true
          recordContinuitySource(other, { threadId, eventId: rows.at(-1).event_id + 1, turnId: 'new',
            kind: 'assistant_message', role: 'assistant', content: 'Concurrent append retained', createdAt: Date.now(), lifecycle: 'completed' })
        }
        return rows
      } }
    })
    assembleOriginalContext({ threadId, assembly, db })
    const next = assembleOriginalContext({ threadId, assembly, db })
    assert.ok(appended)
    assert.ok(next.messages.some(m => m.content === 'Concurrent append retained'))
  } finally { other.close() }
})

test('new checkpoints persist an envelope receipt, never a second full model prompt', () => {
  const threadId = seed('receipt')
  const checkpoint = loadContextCheckpoint({ threadId })
  const restored = assembleFromCheckpoint({ threadId, assembly })
  assert.equal(restored.status, 'ready')
  assert.equal(checkpoint.assembly.messages, undefined)
  assert.equal(checkpoint.assembly.tools, undefined)
  assert.equal(checkpoint.assembly.envelopeHash, restored.envelopeHash)
  assert.equal(checkpoint.assembly.messageCount, restored.messages.length)
})

test('a warm checkpoint load reads no covered source bodies, and a new tail append is read', () => {
  const threadId = seed('covered'), spy = countedDb(getDb())
  assert.equal(assembleFromCheckpoint({ threadId, assembly, db: spy.db }).status, 'ready')
  spy.reads.length = 0
  assert.equal(assembleFromCheckpoint({ threadId, assembly, db: spy.db }).status, 'ready')
  assert.equal(sourceBodies(spy.reads).length, 0)
  assert.equal(spy.reads.filter(sql => sql.includes('SELECT * FROM continuity_checkpoints')).length, 0)
  appendEvent(threadId, { kind: 'assistant_message', role: 'assistant', turnId: 'new', content: 'New tail' })
  spy.reads.length = 0
  const next = assembleFromCheckpoint({ threadId, assembly, db: spy.db })
  assert.ok(next.messages.some(m => m.content === 'New tail'))
  assert.equal(spy.reads.filter(sql => /SELECT source_json .*event_id=\?/s.test(sql)).length, 0, 'append cannot rehash covered prefix')
})

test('source-first reassembly and record lookup reuse verified bodies but re-read changed sources', () => {
  const threadId = seed('original'), spy = countedDb(getDb())
  assert.equal(assembleOriginalContext({ threadId, assembly, db: spy.db }).status, 'ready')
  const id = loadContextCheckpoint({ threadId }).throughEventId
  loadContextSource({ threadId, sourceId: id, db: spy.db })
  spy.reads.length = 0
  assert.equal(assembleOriginalContext({ threadId, assembly, db: spy.db }).status, 'ready')
  for (let n = 0; n < 10; n++) loadContextSource({ threadId, sourceId: id, db: spy.db })
  assert.equal(sourceBodies(spy.reads).length, 0)
  const source = loadContextSource({ threadId, sourceId: id })
  const changed = { ...source, content: 'Changed original' }
  getDb().prepare('UPDATE continuity_event_sources SET source_json=?,source_hash=? WHERE thread_id=? AND event_id=?')
    .run(JSON.stringify(changed), contextHash(changed), threadId, id)
  assert.equal(loadContextSource({ threadId, sourceId: id, db: spy.db }).content, changed.content)
})

test('source-envelope caching copies results and binds late steering, tools and budget', async () => {
  const threadId = seed('envelope-bindings'), db = getDb()
  const first = assembleOriginalContext({ threadId, assembly, db })
  assert.equal(first.status, 'ready')
  first.messages[0].content = 'Caller-local change'
  const again = assembleOriginalContext({ threadId, assembly, db })
  assert.equal(again.messages[0].content, 'Runtime')
  const steered = assembleOriginalContext({ threadId, db, assembly: { ...assembly,
    currentMessages: [{ role: 'user', content: 'New steering; preserve this exactly.' }] } })
  assert.ok(steered.messages.some(m => m.content === 'New steering; preserve this exactly.'))
  const small = assembleOriginalContext({ threadId, db, assembly: { ...assembly,
    budget: { modelWindowTokens: 1000 }, tools: { read_file: { description: 'schema '.repeat(2000) } } } })
  assert.equal(small.status, 'blocked')
})

test('legacy checkpoint envelopes remain readable without rewriting their receipts', () => {
  const threadId = seed('legacy'), db = getDb(), checkpoint = loadContextCheckpoint({ threadId })
  const restored = assembleFromCheckpoint({ threadId, assembly })
  const legacy = { ...checkpoint, assembly: { ...checkpoint.assembly, messages: restored.messages, tools: restored.tools } }
  delete legacy.assembly.receiptVersion
  db.prepare('UPDATE continuity_checkpoints SET checkpoint_json=? WHERE id=?').run(JSON.stringify(legacy), legacy.id)
  assert.equal(assembleFromCheckpoint({ threadId, assembly }).envelopeHash, restored.envelopeHash)
  assert.deepEqual(loadContextCheckpoint({ threadId }), legacy)
})

