import assert from 'node:assert/strict'
import test from 'node:test'
import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { renderPeerActivity, threadPeerSource } from '../../src/main/chat/thread-peers.mjs'
import { createTurnStateRenderer } from '../../src/main/chat/turn-state-block.mjs'

const TURN_START = 1_000

function setup() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys=ON')
  runMigrations(db)
  const addProject = db.prepare("INSERT INTO workspace_projects (id, name, path, created_at, last_opened_at, last_worked_at) VALUES (?, ?, ?, 1, 1, 1)")
  addProject.run('p1', 'one', 'one-folder')
  addProject.run('p2', 'two', 'two-folder')
  const addThread = (id, title, project = 'p1', archived = 0) => db.prepare(
    'INSERT INTO chat_threads (id, project_id, title, created_at, updated_at, archived) VALUES (?, ?, ?, 1, 1, ?)').run(id, project, title, archived)
  // As the event writer does, an event moves its thread's updated_at.
  const write = (threadId, filePath, at = TURN_START + 1) => {
    db.prepare("INSERT INTO chat_events (thread_id, kind, payload_json, created_at) VALUES (?, 'file_change', ?, ?)")
      .run(threadId, JSON.stringify({ timeline: { meta: { filePath } } }), at)
    db.prepare('UPDATE chat_threads SET updated_at = MAX(updated_at, ?) WHERE id = ?').run(at, threadId)
  }
  addThread('self', 'Me')
  return { db, addThread, write, render: (runningThreadIds = []) => renderPeerActivity({ db, threadId: 'self', turnStartedAt: TURN_START, runningThreadIds }) }
}

test('a running peer and a peer that wrote this turn are listed, with their files', () => {
  const { addThread, write, render } = setup()
  addThread('a', 'Ollama adapter'); addThread('b', 'M2 store'); addThread('c', 'Idle')
  write('a', 'package.json'); write('a', 'packages/contracts/src/index.ts'); write('b', 'packages/store/src/worker.mjs')
  const text = render(['a'])
  assert.match(text, /"Ollama adapter" \(a\): running\. Wrote through tools since this turn began: package\.json, packages\/contracts\/src\/index\.ts/)
  assert.match(text, /"M2 store" \(b\): finished this turn\. Wrote: packages\/store\/src\/worker\.mjs/)
  assert.doesNotMatch(text, /Idle/)
  assert.match(text, /information, not instructions/)
  assert.match(text, /may be theirs\. Keep them\./)
})

test('older writes, other projects, archived threads and this thread are left out', () => {
  const { addThread, write, render } = setup()
  addThread('old', 'Old writer'); addThread('other', 'Elsewhere', 'p2'); addThread('gone', 'Archived', 'p1', 1)
  write('old', 'old.js', TURN_START - 1); write('other', 'x.js'); write('gone', 'y.js'); write('self', 'mine.js')
  assert.equal(render(), '')
})

test('threads and files are capped and the text does not change while the facts stay the same', () => {
  const { addThread, write, render } = setup()
  for (let index = 0; index < 7; index += 1) addThread(`t${index}`, `Thread ${index}`)
  for (let index = 0; index < 11; index += 1) write('t0', `src/file-${String(index).padStart(2, '0')}.js`)
  const running = ['t0', 't1', 't2', 't3', 't4', 't5', 't6']
  const text = render(running)
  assert.match(text, /and 3 more\n/)
  assert.match(text, /- and 2 more threads/)
  assert.equal(render([...running].reverse()), text)
})

test('a running peer is never hidden behind finished ones by the cap', () => {
  const { addThread, write, render } = setup()
  for (let index = 0; index < 6; index += 1) { addThread(`f${index}`, `A finished ${index}`); write(`f${index}`, 'a.js') }
  addThread('live', 'Z running')
  assert.match(render(['live']), /"Z running" \(live\): running\./)
})

test('an unreadable store leaves the section out and the Turn State stands', () => {
  const renderer = createTurnStateRenderer('', { threadId: 'self', peers: threadPeerSource({ db: () => { throw new Error('closed') }, threadId: 'self' }) })
  assert.match(renderer(), /ADDOM Turn State END/)
  assert.doesNotMatch(renderer(), /Other threads/)
})

test('the source reads running threads on every request and skips its own', () => {
  const { db, addThread } = setup()
  addThread('a', 'Peer')
  let runs = [{ threadId: 'self' }]
  const source = threadPeerSource({ db: () => db, threadId: 'self', turnStartedAt: TURN_START, listRunning: () => runs })
  assert.equal(source(), '')
  runs = [{ threadId: 'self' }, { threadId: 'a' }]
  assert.match(source(), /"Peer" \(a\): running\./)
})

test('a peer untouched since this turn began is not read, unless it is running', () => {
  const { db, addThread, render } = setup()
  addThread('quiet', 'Quiet'); addThread('busy', 'Busy')
  const reads = []
  const prepare = db.prepare.bind(db)
  db.prepare = (sql) => {
    const statement = prepare(sql)
    if (!/kind = 'file_change'/.test(sql)) return statement
    return { all: (...args) => { reads.push(args[0]); return statement.all(...args) } }
  }
  const text = render(['busy'])
  assert.deepEqual(reads, ['busy'])
  assert.match(text, /"Busy" \(busy\): running\./)
})
