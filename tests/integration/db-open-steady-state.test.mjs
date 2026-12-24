import '../helpers/network-guard.mjs'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-db-open-'))
process.env.ADDOM_USER_DATA_PATH = root
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { registerProject, appendEvent } = await import('../../src/main/workspace/workspace-store.mjs')
const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')

after(() => {
  closeDb()
  fs.rmSync(root, { recursive: true, force: true })
})

test('a new profile opens at synchronous NORMAL with the memory pragmas, and its WAL files exist for hardening', () => {
  const db = getDb()
  // The connection that switches a new file to WAL would otherwise keep FULL (2).
  assert.equal(db.pragma('synchronous', { simple: true }), 1)
  assert.equal(db.pragma('temp_store', { simple: true }), 2)
  assert.equal(db.pragma('cache_size', { simple: true }), -32000)
  const dbPath = path.join(root, 'memory.db')
  assert.ok(fs.existsSync(`${dbPath}-wal`))
  assert.ok(fs.existsSync(`${dbPath}-shm`))
  // A reopened profile (every normal boot) has them too when the single hardening pass runs.
  closeDb()
  getDb()
  assert.ok(fs.existsSync(`${dbPath}-wal`))
  assert.ok(fs.existsSync(`${dbPath}-shm`))
})

test('migrations on an up-to-date profile write nothing', () => {
  const { activeThread } = registerProject(path.join(root, 'project'))
  appendEvent(activeThread.id, { kind: 'user_message', role: 'user', turnId: 'turn', content: 'Hello.' })
  closeDb()

  const db = new Database(path.join(root, 'memory.db'))
  try {
    runMigrations(db)
    const schemaBefore = db.pragma('schema_version', { simple: true })
    const changesBefore = db.prepare('SELECT total_changes() AS n').get().n
    runMigrations(db)
    assert.equal(db.pragma('schema_version', { simple: true }), schemaBefore, 'no schema write on open')
    assert.equal(db.prepare('SELECT total_changes() AS n').get().n, changesBefore, 'no row write on open')
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger' AND name='context_owner_chat_insert'").get().n, 1)
  } finally {
    db.close()
  }
})
