import assert from 'node:assert/strict'
import test from 'node:test'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import * as store from '../../src/main/automations/automation-store.mjs'

const MINUTE = 60_000
const START = new Date('2026-12-27T10:00').getTime()

function openStore(patch = {}) {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  db.prepare("INSERT INTO workspace_projects (id, path, created_at, last_opened_at, last_worked_at) VALUES ('p', 'C:/work/app', 1, 1, 1)").run()
  db.prepare("INSERT INTO chat_threads (id, project_id, created_at, updated_at) VALUES ('t', 'p', 1, 1)").run()
  const automation = store.createAutomation({
    name: 'Check', prompt: 'Run the tests.', projectId: 'p', providerId: 'openai', model: 'm', effort: '', permissionMode: 'ask',
    stopAfterMinutes: 30, endsOn: '', schedule: { kind: 'interval', everyMinutes: 5, from: START }, ...patch,
  }, { now: START }, db)
  return { db, id: automation.id, claim: (minutes) => store.claimDueRun(automation.id, START + minutes * MINUTE, db) }
}
const rows = (db, id) => store.listRuns(id, {}, db).map((run) => [run.status, run.reason, run.times])

test('one due time starts one run, however often it is checked and after a clock set back', () => {
  const { db, id, claim } = openStore()
  assert.equal(claim(4).run, null)
  const { run } = claim(5)
  assert.equal(run.status, 'waiting')
  store.startRun(run.id, { threadId: 't', turnId: 'turn' }, db)
  store.finishRun(run.id, { status: 'finished', now: START + 5 * MINUTE }, db)
  assert.equal(claim(5).run, null)
  assert.equal(claim(3).run, null, 'the clock went back')
  assert.equal(claim(5.5).run, null, 'the same time comes round again')
  assert.ok(claim(10).run)
  assert.equal(store.listRuns(id, {}, db).length, 2)
})

test('times that pass while a run is open share one skipped row', () => {
  const { db, id, claim } = openStore()
  const { run } = claim(5)
  store.startRun(run.id, { threadId: 't', turnId: 'turn' }, db)
  assert.equal(claim(10).run, null)
  assert.equal(claim(15).run, null)
  store.finishRun(run.id, { status: 'finished' }, db)
  assert.deepEqual(rows(db, id), [['skipped', 'still_running', 2], ['finished', '', 1]])
  store.skipRun(claim(20).run.id, 'project_busy', {}, db)
  assert.deepEqual(rows(db, id)[0], ['skipped', 'project_busy', 1], 'another reason has its own row')
})

test('skips stay beside the run that caused them', () => {
  const { db, id, claim } = openStore()
  for (const minutes of [5, 15]) {
    store.startRun(claim(minutes).run.id, { threadId: 't', turnId: 'turn' }, db)
    claim(minutes + 5)
    store.finishRun(db.prepare("SELECT id FROM automation_runs WHERE status = 'running'").get().id, { status: 'finished' }, db)
  }
  assert.deepEqual(rows(db, id).map(([status, , times]) => [status, times]), [['skipped', 1], ['finished', 1], ['skipped', 1], ['finished', 1]])
})

test('a clock set far back neither loses the next run nor invents missed ones', () => {
  const { db, id, claim } = openStore()
  for (const minutes of [5, 10, 15]) store.finishRun(claim(minutes).run.id, { status: 'finished' }, db)
  store.claimDueRun(id, new Date('2010-01-01T00:00').getTime(), db)
  const { run, missed } = claim(21)
  assert.deepEqual([run.dueAt, missed], [START + 20 * MINUTE, null])
})

test('a time that came due just before an edit or a pause keeps its row', () => {
  const edited = openStore()
  store.updateAutomation(edited.id, { ...store.getAutomation(edited.id, edited.db), name: 'New name' }, { now: START + 5.2 * MINUTE }, edited.db)
  assert.deepEqual(rows(edited.db, edited.id).map(([status]) => status), ['waiting'])
  const paused = openStore()
  store.pauseAutomation(paused.id, 'user', { now: START + 5.2 * MINUTE }, paused.db)
  assert.deepEqual(rows(paused.db, paused.id).map(([status]) => status), ['skipped'])
})

test('old rows make room, the newest 500 stay', () => {
  const { db, id, claim } = openStore()
  for (let index = 1; index <= 520; index += 1) store.finishRun(claim(index * 5).run.id, { status: 'finished' }, db)
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM automation_runs').get().total, 500)
  assert.equal(store.listRuns(id, {}, db)[0].dueAt, START + 2600 * MINUTE)
})

test('missed times are one row beside the late run', () => {
  const { db, id, claim } = openStore()
  const { run, missed } = claim(26)
  assert.equal(run.dueAt, START + 25 * MINUTE)
  assert.deepEqual([missed.status, missed.times, missed.dueAt], ['missed', 4, START + 20 * MINUTE])
  assert.deepEqual(rows(db, id).map(([status]) => status), ['waiting', 'missed'])
})

test('a one-time automation ends when its time is taken, also when it is too late to run', () => {
  const schedule = { kind: 'once', date: '2026-12-27', time: '11:00' }
  const ran = openStore({ schedule })
  assert.ok(ran.claim(60).run)
  assert.equal(store.getAutomation(ran.id, ran.db).status, 'ended')
  const late = openStore({ schedule })
  const { run, missed } = late.claim(60 * 24 * 9)
  assert.deepEqual([run, missed.times, store.getAutomation(late.id, late.db).status], [null, 1, 'ended'])
})

test('paused times are not made up, and three failures in a row pause', () => {
  const { db, id, claim } = openStore()
  store.pauseAutomation(id, 'user', { now: START + MINUTE }, db)
  assert.equal(claim(12).run, null)
  store.resumeAutomation(id, { now: START + 21 * MINUTE }, db)
  assert.equal(claim(22).run, null)
  const fail = (minutes, options) => store.finishRun(claim(minutes).run.id, { status: 'failed', ...options }, db).paused
  assert.equal(fail(25), false)
  assert.equal(fail(30, { countsAsFailure: false }), false)
  assert.equal(fail(35), false)
  assert.equal(fail(40), true)
  assert.deepEqual([store.getAutomation(id, db).status, store.getAutomation(id, db).pausedReason], ['paused', 'failures'])
})

test('Run now pressed twice is one run', () => {
  const { db, id } = openStore()
  assert.equal(store.claimManualRun(id, START + 1, db).id, store.claimManualRun(id, START + 2, db).id)
})

test('what outlives what: chats survive their automation, rows survive their chat, a project takes its automations', () => {
  const { db, id, claim } = openStore()
  const { run } = claim(5)
  store.startRun(run.id, { threadId: 't', turnId: 'turn' }, db)
  db.prepare("DELETE FROM chat_threads WHERE id = 't'").run()
  assert.equal(store.getRun(run.id, db).threadId, '')
  assert.equal(store.closeLeftoverRuns(START, db), 1)
  assert.deepEqual(rows(db, id), [['stopped', 'app_closed', 1]])
  db.prepare("DELETE FROM workspace_projects WHERE id = 'p'").run()
  assert.equal(store.getAutomation(id, db), null)
})

test('a note to the user survives the ending, and the time worked survives the automation', () => {
  const { db, id, claim } = openStore()
  const { run } = claim(5)
  store.startRun(run.id, { threadId: 't', turnId: 'turn', now: START + 5 * MINUTE }, db)
  store.markRunWorthALook(run.id, 'One test failed.', db)
  const { run: closed } = store.finishRun(run.id, { status: 'finished', detail: 'Last words.', activeMs: 90_000 }, db)
  assert.deepEqual([closed.worthALook, closed.detail], [true, 'One test failed.'])
  store.addWorked('2026-12-27', 60_000, db)
  store.addWorked('2026-12-27', 30_000, db)
  store.deleteAutomation(id, db)
  assert.deepEqual([store.workedOn('2026-12-27', db), store.workedOn('2026-12-28', db)], [90_000, 0])
})
