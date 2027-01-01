import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-db-close-'))
process.env.ADDOM_USER_DATA_PATH = folder
const { closeDb, getDb } = await import('../../src/main/memory/db.mjs')
const { hardenDatabaseFiles } = await import('../../src/main/memory/db-hardening.mjs')
test.after(() => fs.rmSync(folder, { recursive: true, force: true }))

test('a restricted database still removes its side files when it closes', async () => {
  // On Windows a folder with full control lets its user delete any file inside, whatever the file
  // says. A folder with only the modify right, as on a second drive, does not.
  const strict = path.join(folder, 'strict')
  fs.mkdirSync(strict)
  if (process.platform === 'win32') {
    execFileSync('icacls', [strict, '/inheritance:r', '/grant:r', `${os.userInfo().username}:(OI)(CI)M`], { windowsHide: true, stdio: 'ignore' })
  }
  const file = path.join(strict, 'side-files.db')
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.exec('CREATE TABLE notes (text TEXT)')
  assert.equal(fs.existsSync(`${file}-wal`), true)
  assert.deepEqual(await hardenDatabaseFiles(file), [true, true, true])
  db.close()
  assert.equal(fs.existsSync(`${file}-wal`), false)
  assert.equal(fs.existsSync(`${file}-shm`), false)
})

test('a request that arrives while ADDOM quits does not open the database again', () => {
  getDb()
  assert.equal(closeDb(), true)
  getDb()
  assert.equal(closeDb({ forExit: true }), true)
  assert.throws(() => getDb(), /closing/)
  assert.equal(closeDb(), false)
})
