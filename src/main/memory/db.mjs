/**
 * db.mjs - SQLite connection singleton.
 *
 * Database lives at: <userData>/memory.db
 */

import Database from 'better-sqlite3'
import path from 'path'
import { cleanupEphemeralTestUserDataPath, getUserDataPath } from '../platform/electron-app.mjs'
import { hardenDatabaseFiles } from './db-hardening.mjs'
import { runMigrations, SCHEMA_VERSION } from './db-migrations.mjs'
import { inspectProfileFile, profileNewerError } from './db-profile-guard.mjs'

let _db = null
let closedForExit = false

const memoryDbPath = () => path.join(getUserDataPath(), 'memory.db')

// Startup asks this before any window opens: a profile written by a newer
// build is refused with a dialog instead of a failure deep in some feature.
// A file that cannot be read here is left to getDb, which reports it.
export function inspectMemoryProfile() {
  try { return inspectProfileFile(memoryDbPath(), SCHEMA_VERSION) } catch { return null }
}

export function getDb() {
  if (_db) return _db
  if (closedForExit) throw new Error('ADDOM is closing, so its database is closed.')

  const dbPath = memoryDbPath()
  // Refuse a profile from a newer build before a read-write connection exists.
  const newer = inspectProfileFile(dbPath, SCHEMA_VERSION)
  if (newer) throw profileNewerError(newer)
  _db = new Database(dbPath)
  try {
    _db.pragma('journal_mode = WAL')
    // WAL with synchronous=NORMAL stays consistent and survives an app crash; only a power loss or OS
    // crash may drop the last commits (sqlite.org/pragma.html#pragma_synchronous, read 2026-12-02).
    // The bundled build already opens a WAL file at NORMAL, but the connection that switches a new
    // file to WAL keeps FULL, so it is set here for every connection.
    _db.pragma('synchronous = NORMAL')
    _db.pragma('temp_store = MEMORY')
    _db.pragma('cache_size = -32000')
    _db.pragma('foreign_keys = ON')

    runMigrations(_db)
    void hardenDatabaseFiles(dbPath)
    return _db
  } catch (error) {
    try { _db.close() } catch { /* Preserve the schema failure. */ }
    _db = null
    throw error
  }
}

// `forExit` keeps it closed: a window still asking for data while ADDOM quits must not open it again.
export function closeDb({ forExit = false } = {}) {
  if (forExit) closedForExit = true
  if (!_db) return false
  try {
    _db.close()
  } catch {
    // Non-fatal on shutdown.
  }
  _db = null
  return true
}

process.once('exit', () => {
  closeDb()
  cleanupEphemeralTestUserDataPath()
})
