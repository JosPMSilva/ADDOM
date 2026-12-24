// Whole-DB facts that outlive one schema step: the continuity storage epoch
// and the schema version that last wrote this profile.
export const CONTINUITY_EPOCH = 2

export function ensureSchemaMeta(db) {
  db.exec('CREATE TABLE IF NOT EXISTS addom_schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
}

export function readSchemaMeta(db, key) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='addom_schema_meta'").get()) return null
  return db.prepare('SELECT value FROM addom_schema_meta WHERE key=?').get(key)?.value ?? null
}

export function writeSchemaMeta(db, key, value) {
  ensureSchemaMeta(db)
  db.prepare('INSERT INTO addom_schema_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value))
}
