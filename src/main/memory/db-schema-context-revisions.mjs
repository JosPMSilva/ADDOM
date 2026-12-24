// Transactional revisions also cover direct SQL changes and other connections.
// Appending new sources does not invalidate verification of an immutable prefix.
const REVISION_TABLES = [
  ['continuity_event_sources', ['sources', 'mutations']],
  ['continuity_checkpoints', ['checkpoints']],
]

const tableExists = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)

function triggerSql(table, columns, operation) {
  const ref = operation === 'DELETE' ? 'OLD' : 'NEW'
  const updates = columns.filter(column => column !== 'mutations' || operation !== 'INSERT')
    .map(column => `${column}=${column}+1`).join(',')
  const name = `context_revision_${table}_${operation.toLowerCase()}`
  return { name, sql: `CREATE TRIGGER IF NOT EXISTS ${name}
        AFTER ${operation} ON ${table} WHEN ${ref}.thread_id IS NOT NULL
        BEGIN
          ${operation === 'DELETE' ? '' : `INSERT INTO continuity_read_revisions(thread_id) SELECT NEW.thread_id
            WHERE NOT EXISTS (SELECT 1 FROM continuity_read_revisions WHERE thread_id=NEW.thread_id);`}
          UPDATE continuity_read_revisions SET ${updates} WHERE thread_id=${ref}.thread_id;
          ${operation === 'UPDATE' ? `UPDATE continuity_read_revisions SET ${updates} WHERE thread_id=OLD.thread_id AND OLD.thread_id<>NEW.thread_id;` : ''}
        END;` }
}

// The triggers this build expects, for the tables that exist.
export function contextRevisionTriggers(db) {
  return REVISION_TABLES.filter(([table]) => tableExists(db, table)).flatMap(([table, columns, operations = ['INSERT', 'UPDATE', 'DELETE']]) =>
    operations.map(operation => triggerSql(table, columns, operation)))
}

// SQLite stores a trigger without IF NOT EXISTS and without the final semicolon.
const normalizedSql = sql => String(sql || '').replace(/^CREATE TRIGGER IF NOT EXISTS /, 'CREATE TRIGGER ').replace(/;\s*$/, '').replace(/\s+/g, ' ').trim()

// Names of expected revision triggers that are missing or differ from this build's SQL.
function contextRevisionTriggerDrift(db) {
  if (!tableExists(db, 'continuity_read_revisions')) return []
  const stored = new Map(db.prepare("SELECT name, sql FROM sqlite_master WHERE type='trigger' AND name LIKE 'context_revision_%'").all()
    .map(row => [row.name, normalizedSql(row.sql)]))
  return contextRevisionTriggers(db).filter(trigger => stored.get(trigger.name) !== normalizedSql(trigger.sql)).map(trigger => trigger.name)
}

export function ensureContextReadRevisions(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS continuity_read_revisions (
    thread_id TEXT PRIMARY KEY REFERENCES continuity_context_owners(id) ON DELETE CASCADE,
    sources INTEGER NOT NULL DEFAULT 0,
    mutations INTEGER NOT NULL DEFAULT 0,
    checkpoints INTEGER NOT NULL DEFAULT 0
  );`)
  // A trigger whose SQL was changed outside the app is replaced, not kept.
  const drift = new Set(contextRevisionTriggerDrift(db))
  for (const trigger of contextRevisionTriggers(db)) {
    if (drift.has(trigger.name)) db.exec(`DROP TRIGGER IF EXISTS ${trigger.name}`)
    db.exec(trigger.sql)
  }
}
