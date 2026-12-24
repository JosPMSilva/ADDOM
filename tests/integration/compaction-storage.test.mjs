// Checkpoint storage (one row per compaction): archived reads across a commit,
// checkpoint repair, the downgrade guard, crash safety and safe continuation.
// The goldens (compaction-storage-goldens, compaction-storage-long-chain-goldens)
// pin the provider-visible bytes; this file checks the storage around them.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import Database from 'better-sqlite3'
import { fixtureResponse, fixtureSummary, segmentCommit } from './context-summary-fixture.mjs'

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-storage-0b-'))
process.env.ADDOM_USER_DATA_PATH = scratch
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const { getDb, closeDb, inspectMemoryProfile } = await import('../../src/main/memory/db.mjs')
const { runMigrations, SCHEMA_VERSION } = await import('../../src/main/memory/db-migrations.mjs')
const { CONTINUITY_EPOCH, writeSchemaMeta } = await import('../../src/main/memory/db-schema-meta.mjs')
const { inspectProfileFile, PROFILE_NEWER_THAN_APP } = await import('../../src/main/memory/db-profile-guard.mjs')
const { refuseNewerProfileAtStartup } = await import('../../src/main/profile-newer-startup.mjs')
const { NATIVE_DIALOG_STRINGS, ENGLISH_NATIVE_DIALOG_STRINGS } = await import('../../src/main/native-dialog-strings.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { buildToolResultMessage, buildAssistantToolUseMessage } = await import('../../src/main/api-clients/ai-provider.mjs')
const { modelToolEvidence } = await import('../../src/main/chat/persisted-tool-history.mjs')
const { captureOriginalToolResult } = await import('../../src/main/chat/tool-result-original.mjs')
const { prepareContextCheckpoint, commitContextCheckpoint, loadContextCheckpoint, assembleFromCheckpoint } = await import('../../src/main/chat/continuity/context-checkpoints.mjs')
const { sourceArchivePointers } = await import('../../src/main/chat/continuity/archived-source-pointers.mjs')
const { readSource, searchConversation } = await import('../../src/main/tools/tool-result-retrieval-tool.mjs')
const { compactHistoryForContextWindow, estimateHistoryTokens } = await import('../../src/main/chat/context-compaction.mjs')
const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
const { recoverInvalidCheckpoint } = await import('../../src/main/chat/continuity/checkpoint-repair.mjs')
test.after(() => { closeDb(); fs.rmSync(scratch, { recursive: true, force: true }) })

const dbPath = () => path.join(scratch, 'memory.db')
const SYSTEM = { role: 'system', content: 'You are ADDOM. storage fixture.' }
const ASSEMBLY = { systemMessages: [SYSTEM], currentMessages: [{ role: 'user', content: 'Continue' }],
  budget: { modelWindowTokens: 1_000_000, outputReserveTokens: 8000 } }
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

let threads = 0
function thread(name = `p${++threads}`) {
  const root = path.join(scratch, 'projects', name)
  fs.mkdirSync(root, { recursive: true })
  const registration = registerProject(root)
  return { threadId: registration.activeThread.id, projectId: registration.project.id, root }
}
function toolResult(s, turnId, archives) {
  const call = { id: `call_${turnId}`, name: 'read_file', input: { path: 'batch' } }
  const pending = buildAssistantToolUseMessage('', [call])
  appendEvent(s.threadId, { kind: 'tool_pending', turnId, role: 'assistant', content: '', meta: { contextEvidence: modelToolEvidence(pending) } })
  const result = `read ${archives.length} files\n`
  const message = buildToolResultMessage(call.id, call.name, result, false, { archivedSources: archives })
  appendEvent(s.threadId, { kind: 'tool_result', role: 'tool', turnId, content: result, meta: {
    toolName: call.name, toolInput: call.input, isError: false, decision: 'approved',
    executionFacts: archives.map(payload => ({ version: 1, type: 'source_archive', payload })),
    originalToolResult: captureOriginalToolResult(result, call.id, result), contextEvidence: modelToolEvidence(message) } })
}
const file = (s, name) => {
  const body = `contents of ${name}\n`
  fs.mkdirSync(path.dirname(path.join(s.root, name)), { recursive: true })
  fs.writeFileSync(path.join(s.root, name), body)
  return { kind: 'project_file', sourceId: `project_file:${name}`, path: name, sizeBytes: Buffer.byteLength(body) }
}
function turn(s, turnId, archives = []) {
  appendEvent(s.threadId, { kind: 'user_message', role: 'user', turnId, content: `Request ${turnId}` })
  if (archives.length) toolResult(s, turnId, archives)
  appendEvent(s.threadId, { kind: 'assistant_message', role: 'assistant', turnId, content: `Answer ${turnId}. ` + 'Finding. '.repeat(40) })
}
function commit(s, { db = getDb() } = {}) {
  const plan = prepareContextCheckpoint({ threadId: s.threadId, db })
  assert.ok(plan.coverage, JSON.stringify(plan).slice(0, 300))
  const summaryText = fixtureSummary(`Summary through ${plan.throughEventId}.`)
  const result = commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop', turnId: 'compaction', db,
    assembly: { ...ASSEMBLY, currentMessages: [] } })
  return result
}
function chain(name, checkpoints, perTurn = 3) {
  const s = thread(name)
  for (let k = 0; k < checkpoints; k++) {
    turn(s, `t${k}`, Array.from({ length: perTurn }, (_, i) => file(s, `k${k}/f${i}.txt`)))
    turn(s, `u${k}`)
    const result = commit(s)
    assert.equal(result.status, 'committed', JSON.stringify({ k, status: result.status, reason: result.reason }))
  }
  return s
}
// Statement spy patched onto the real connection: trust state is keyed on the
// connection object, so a Proxy would bypass it. Reads go to the active
// collector; runs go to its onRun hook.
const patched = new WeakSet()
let collector = { reads: [] }
function countedDb(db, onRun = null) {
  if (!patched.has(db)) {
    patched.add(db)
    const prepare = db.prepare.bind(db)
    db.prepare = sql => {
      const stmt = prepare(sql)
      const get = stmt.get.bind(stmt), all = stmt.all.bind(stmt), run = stmt.run.bind(stmt)
      stmt.get = (...args) => { collector.reads.push(sql); return get(...args) }
      stmt.all = (...args) => { collector.reads.push(sql); return all(...args) }
      stmt.run = (...args) => { collector.onRun?.(sql); return run(...args) }
      return stmt
    }
  }
  collector = { reads: [], onRun }
  return { db, reads: collector.reads }
}
function reopen() { closeDb(); return getDb() }
// A second connection, as an external SQL client would open the same file.
function external(fn) {
  const other = new Database(dbPath())
  try { return fn(other) } finally { other.close() }
}

// --- 0b: storage --------------------------------------------------------------

test('read_source returns the same bytes for every archived id before and after commit and restart, and a search names each id', async () => {
  const s = thread('tool-visible')
  for (let k = 0; k < 3; k++) { turn(s, `t${k}`, [file(s, `a${k}.txt`), file(s, 'shared.txt')]); turn(s, `u${k}`) }
  // Each tool result names its archived file ids; read_source opens them by tool-result event.
  const ids = new Set(), events = new Set()
  for (const source of readContinuitySources({ threadId: s.threadId }).sources) {
    const archives = sourceArchivePointers(source)
    for (const archive of archives) ids.add(archive.sourceId)
    if (archives.length) events.add(source.eventId)
  }
  assert.ok(ids.size >= 4 && events.size === 3, `archived ids: ${[...ids]}`)
  const read = async () => Object.fromEntries(await Promise.all([...events].sort().map(async id =>
    [id, JSON.stringify(await readSource(s.root, { source_id: `chat_event:${id}` }, { threadId: s.threadId }))])))
  const before = await read()
  for (const value of Object.values(before)) assert.doesNotMatch(value, /\\"status\\":\\"(?!ready)/, value)
  assert.equal(commit(s).status, 'committed')
  const found = JSON.parse(await searchConversation(s.root, { query: '.txt' }, { threadId: s.threadId }))
  assert.deepEqual([...new Set(found.hits.flatMap(hit => (hit.attachments || []).map(a => a.source_id)))].sort(), [...ids].sort())
  assert.deepEqual(await read(), before)
  reopen()
  assert.deepEqual(await read(), before)
})

// --- Verification records -----------------------------------------------------

// --- Recovery ----------------------------------------------------------------

const corruptHead = s => external(db => db.prepare(`UPDATE continuity_checkpoints SET checkpoint_json='{}'
  WHERE id=(SELECT id FROM continuity_checkpoints WHERE thread_id=? ORDER BY rowid DESC LIMIT 1)`).run(s.threadId))

test('a damaged head checkpoint is never sent: it is rebuilt at once from the saved sources', async () => {
  const s = chain('rebuild', 3)
  corruptHead(s)
  const restored = assembleFromCheckpoint({ threadId: s.threadId, assembly: ASSEMBLY })
  assert.deepEqual([restored.status, restored.reason], ['blocked', 'continuity_storage_corrupt'])
  const error = { contextCompaction: { status: restored.status, reason: restored.reason } }
  const history = [SYSTEM, { role: 'user', content: 'Continue', addomHistory: { turnId: 'now' } }]
  const options = { threadId: s.threadId, activeTurnId: 'now', contextBudget: ASSEMBLY.budget }
  const calls = []
  const rebuilt = await recoverInvalidCheckpoint(history, error, options, async (messages, flags) => {
    calls.push(flags); assert.ok(messages.length > 0)
    return { status: 'applied', checkpointCommitted: true } })
  assert.equal(rebuilt.checkpointCommitted, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].force, true)
  assert.ok(calls[0].rebuildCheckpointId, 'the rebuild replaces the damaged head')
})

test("a rebuild that cannot commit, or another block, is the turn's error", async () => {
  const s = chain('rebuild-fails', 3)
  corruptHead(s)
  const error = { contextCompaction: { status: 'blocked', reason: 'continuity_storage_corrupt' } }
  const history = [SYSTEM, { role: 'user', content: 'Continue', addomHistory: { turnId: 'now' } }]
  const options = { threadId: s.threadId, activeTurnId: 'now', contextBudget: ASSEMBLY.budget }
  const reasons = []
  for (const verdict of [{ status: 'blocked', reason: 'summary_input_exceeds_window' }, { status: 'retained' }]) {
    const failure = await recoverInvalidCheckpoint(history, error, options, async () => verdict).then(() => null, value => value)
    reasons.push(failure.contextCompaction.reason)
  }
  assert.deepEqual(reasons, ['summary_input_exceeds_window', 'checkpoint_rebuild_no_progress'])
  let called = false
  const budget = { contextCompaction: { status: 'blocked', reason: 'context_budget_unavailable' } }
  await assert.rejects(recoverInvalidCheckpoint(history, budget, options, async () => { called = true }), value => value === budget)
  assert.equal(called, false, 'only an unreadable checkpoint is re-summarized')
})

// --- Epoch step and downgrade guard ------------------------------------------

test('user_version is never lowered, and an older build refuses this profile instead', () => {
  const db = getDb()
  assert.equal(db.pragma('user_version', { simple: true }), SCHEMA_VERSION)
  runMigrations(db)
  assert.equal(db.pragma('user_version', { simple: true }), SCHEMA_VERSION)
  closeDb()
  const older = inspectProfileFile(dbPath(), SCHEMA_VERSION - 1)
  assert.equal(older?.code, PROFILE_NEWER_THAN_APP)
  assert.equal(external(other => other.pragma('user_version', { simple: true })), SCHEMA_VERSION)
  getDb()
})

test('a newer profile is refused before any write; the file hash is unchanged and startup shows the dialog', async () => {
  for (const variant of ['user_version', 'epoch']) {
    getDb()
    closeDb()
    external(db => {
      if (variant === 'user_version') db.pragma(`user_version = ${SCHEMA_VERSION + 1}`)
      else writeSchemaMeta(db, 'epoch', CONTINUITY_EPOCH + 1)
      writeSchemaMeta(db, 'written_by_version', '9.9.9')
      db.pragma('wal_checkpoint(TRUNCATE)')
    })
    const hash = sha(fs.readFileSync(dbPath()))
    assert.throws(() => getDb(), error => error.code === PROFILE_NEWER_THAN_APP && error.profile.writtenByVersion === '9.9.9')
    assert.equal(sha(fs.readFileSync(dbPath())), hash, `${variant}: the file is unchanged`)
    assert.equal(inspectMemoryProfile()?.code, PROFILE_NEWER_THAN_APP)
    const shown = [], opened = []
    let quit = 0
    const stopped = await refuseNewerProfileAtStartup({ inspect: inspectMemoryProfile, strings: NATIVE_DIALOG_STRINGS.de ? { ...ENGLISH_NATIVE_DIALOG_STRINGS, ...NATIVE_DIALOG_STRINGS.de } : ENGLISH_NATIVE_DIALOG_STRINGS,
      dialog: { showMessageBox: async options => { shown.push(options); return { response: 0 } } },
      shell: { openExternal: async url => { opened.push(url) } }, quit: () => { quit++ } })
    assert.equal(stopped, true)
    assert.equal(quit, 1)
    assert.equal(shown.length, 1)
    assert.match(shown[0].detail, /9\.9\.9/)
    assert.deepEqual(shown[0].buttons, [NATIVE_DIALOG_STRINGS.de.updateApp, NATIVE_DIALOG_STRINGS.de.quit])
    assert.equal(opened.length, 1)
    assert.match(opened[0], /^https:\/\/github\.com\/.+\/releases\/latest$/)
    assert.equal(sha(fs.readFileSync(dbPath())), hash, `${variant}: startup refusal wrote nothing`)
    external(db => {
      db.pragma(`user_version = ${SCHEMA_VERSION}`)
      writeSchemaMeta(db, 'epoch', CONTINUITY_EPOCH)
    })
  }
  const none = await refuseNewerProfileAtStartup({ inspect: inspectMemoryProfile, strings: ENGLISH_NATIVE_DIALOG_STRINGS,
    dialog: { showMessageBox: async () => assert.fail('no dialog for a current profile') }, shell: {}, quit: () => assert.fail('no quit') })
  assert.equal(none, false)
  getDb()
})

// --- Crash safety -------------------------------------------------------------

// Counts the write statements of one commit, then fails at each one in turn.
test('a failure at each statement of the commit transaction leaves the previous head intact and no orphan rows', () => {
  const s = chain('crash-points', 2)
  turn(s, 'pending'); turn(s, 'pending-2')
  const db = getDb()
  // Only the commit transaction counts: from the checkpoint insert to its end.
  // Each run fails at the next statement until a run reaches none.
  let writes = 0, failAt = 0, armed = false, fired = false
  countedDb(db, sql => {
    if (!db.inTransaction) { armed = false; return }
    if (/^INSERT INTO continuity_checkpoints /.test(sql)) armed = true
    if (armed && ++writes === failAt) { fired = true; throw Object.assign(new Error('injected crash'), { code: 'SQLITE_IOERR' }) }
  })
  const headBefore = loadContextCheckpoint({ threadId: s.threadId }).id
  const counts = () => ({ checkpoints: db.prepare('SELECT COUNT(*) n FROM continuity_checkpoints WHERE thread_id=?').get(s.threadId).n,
    notices: db.prepare("SELECT COUNT(*) n FROM chat_events WHERE thread_id=? AND kind='context_compacted'").get(s.threadId).n })
  const before = counts()
  let n = 0
  for (;;) {
    writes = 0; armed = false; fired = false; failAt = ++n
    const result = (() => { try { return commit(s) } catch (error) { return { status: 'thrown', error } } })()
    if (!fired) { assert.equal(result.status, 'committed', 'a run past the last statement commits'); break }
    assert.notEqual(result.status, 'committed', `statement ${n}`)
    assert.equal(loadContextCheckpoint({ threadId: s.threadId }).id, headBefore, `statement ${n}: head`)
    assert.deepEqual(counts(), before, `statement ${n}: no orphan rows`)
  }
  countedDb(db)
  assert.ok(n > 2, `commit statements: ${n - 1}`)
})

test('a hard exit inside the commit transaction leaves the previous head and the next start commits', () => {
  const s = chain('crash-kill', 2)
  turn(s, 'pending'); turn(s, 'pending-2')
  const headBefore = loadContextCheckpoint({ threadId: s.threadId }).id
  closeDb()
  for (const at of [1, 2]) {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { fixtureSummary, segmentCommit } from ${JSON.stringify(pathToFileURL(path.join(repo, 'tests/integration/context-summary-fixture.mjs')).href)}
      const { getDb } = await import(${JSON.stringify(pathToFileURL(path.join(repo, 'src/main/memory/db.mjs')).href)})
      const { prepareContextCheckpoint, commitContextCheckpoint } = await import(${JSON.stringify(pathToFileURL(path.join(repo, 'src/main/chat/continuity/context-checkpoints.mjs')).href)})
      const db = getDb()
      const plan = prepareContextCheckpoint({ threadId: ${JSON.stringify(s.threadId)} })
      const summaryText = fixtureSummary('Killed commit.')
      const prepare = db.prepare.bind(db); let writes = 0, inTx = false
      const total = ${JSON.stringify(at)}
      db.prepare = sql => { const stmt = prepare(sql); const run = stmt.run.bind(stmt)
        stmt.run = (...args) => { const out = run(...args); if (db.inTransaction && ++writes === total) process.exit(7); return out }
        return stmt }
      commitContextCheckpoint({ plan, ...segmentCommit(plan, summaryText), summaryMethod: 'llm', completion: 'stop', turnId: 'compaction',
        assembly: { systemMessages: [], currentMessages: [], budget: { modelWindowTokens: 1000000, outputReserveTokens: 8000 } } })
      process.exit(0)
    `], { cwd: repo, env: { ...process.env, ADDOM_USER_DATA_PATH: scratch }, encoding: 'utf8' })
    assert.equal(child.status, 7, `${at}: ${child.stderr}`)
    const db = getDb()
    assert.equal(loadContextCheckpoint({ threadId: s.threadId, db }).id, headBefore, `${at}: head`)
    closeDb()
  }
  assert.equal(commit(s).status, 'committed')
})

// --- Safe continuation ----------------------------------------------------------

for (const window of [32_000, 64_000, 120_000, 300_000, 1_000_000]) {
  test(`continuation at ${window / 1000}k: a compaction or a typed block; never over the window, never a silent drop, never a no-progress recompaction`, async () => {
    const s = thread(`window-${window}`)
    const turns = 40, words = Math.ceil(window * 1.6 / turns)
    for (let n = 0; n < turns; n++) {
      appendEvent(s.threadId, { kind: 'user_message', role: 'user', turnId: `t${n}`, content: `Request ${n}` })
      appendEvent(s.threadId, { kind: 'assistant_message', role: 'assistant', turnId: `t${n}`, content: `Answer ${n} ` + 'word '.repeat(words) })
    }
    let summaryCalls = 0
    const run = () => compactHistoryForContextWindow([SYSTEM, ...contextSourcesToHistory(readContinuitySources({ threadId: s.threadId }).sources),
      { role: 'user', content: 'Continue' }], { threadId: s.threadId, activeTurnId: 'now', modelLimit: window, providerId: 'anthropic',
      model: 'fixture', apiKey: 'synthetic', summaryModelLimits: { inputTokens: Math.min(window, 200_000), outputTokens: 4000 }, retryWait: async () => {},
      summarizer: async (_p, _k, messages) => { summaryCalls++; return fixtureResponse(messages) } })
    const first = await run()
    assert.equal(first.status, 'applied', `${first.status} ${first.reason}`)
    assert.ok(estimateHistoryTokens(first.history) < window, 'never dispatched over the window')
    const head = loadContextCheckpoint({ threadId: s.threadId })
    assert.ok(head)
    // Every recorded user and assistant event is covered or in the restored tail.
    const sources = readContinuitySources({ threadId: s.threadId }).sources.filter(row => ['user_message', 'assistant_message'].includes(row.kind))
    const tail = new Set(first.history.map(m => m.addomHistory?.sourceEventId).filter(Boolean))
    for (const source of sources) assert.ok(source.eventId <= head.keptThroughEventId || tail.has(source.eventId), `event ${source.eventId} dropped`)
    // A second call with no new history restores; it does not compact again.
    const calls = summaryCalls
    const second = await run()
    assert.equal(second.status, 'restored', second.reason)
    assert.equal(summaryCalls, calls, 'no recompaction without progress')
    assert.equal(loadContextCheckpoint({ threadId: s.threadId }).id, head.id)
    assert.ok(estimateHistoryTokens(second.history) < window)
    // A missing checkpoint is never treated as "fits": the full history compacts again.
    getDb().prepare('DELETE FROM continuity_checkpoints WHERE thread_id=?').run(s.threadId)
    const third = await run()
    assert.ok(['applied', 'blocked'].includes(third.status), third.status)
    if (third.status === 'applied') assert.ok(estimateHistoryTokens(third.history) < window)
  })
}

test('compactions inside one long turn move the cut forward: the previous kept messages are summarized, not kept again', () => {
  const s = thread('long-turn')
  turn(s, 'before')
  appendEvent(s.threadId, { kind: 'user_message', role: 'user', turnId: 'long', content: 'Read every file, one at a time.' })
  let step = 0
  const steps = count => { for (let i = 0; i < count; i++, step++) {
    const call = { id: `call_long_${step}`, name: 'read_file', input: { path: `f${step}.txt` } }
    appendEvent(s.threadId, { kind: 'tool_pending', turnId: 'long', role: 'assistant', content: '',
      meta: { contextEvidence: modelToolEvidence(buildAssistantToolUseMessage('', [call])) } })
    const body = `contents of f${step}.txt`
    appendEvent(s.threadId, { kind: 'tool_result', role: 'tool', turnId: 'long', content: body, meta: { toolName: call.name, toolInput: call.input,
      isError: false, decision: 'approved', originalToolResult: captureOriginalToolResult(body, call.id, body),
      contextEvidence: modelToolEvidence(buildToolResultMessage(call.id, call.name, body, false)) } })
  } }
  const heads = []
  for (let k = 0; k < 3; k++) {
    steps(2)
    assert.equal(commit(s).status, 'committed')
    heads.push(loadContextCheckpoint({ threadId: s.threadId }))
  }
  assert.ok(heads[0].keptThroughEventId > heads[0].throughEventId, 'the first checkpoint keeps the long turn as its tail')
  for (let k = 1; k < heads.length; k++) {
    assert.ok(heads[k].throughEventId >= heads[k - 1].keptThroughEventId, `checkpoint ${k} summarizes the previous kept messages`)
    assert.ok(heads[k].throughEventId > heads[k - 1].throughEventId, `checkpoint ${k} moves the cut`)
  }
})
