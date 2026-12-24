const OWNER_TRIGGER_SQL = `CREATE TRIGGER context_owner_chat_insert AFTER INSERT ON chat_threads BEGIN
    INSERT OR IGNORE INTO continuity_context_owners(id,kind,root_thread_id,project_id) VALUES(NEW.id,'chat',NEW.id,NEW.project_id);
  END`
const comparableSql = sql => String(sql || '').replace(/;\s*$/, '').replace(/\s+/g, ' ').trim()

// The trigger is written only when it is missing or differs, so an up-to-date profile opens without a
// schema write.
function ensureOwnerTrigger(db) {
  const stored = db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='context_owner_chat_insert'").get()?.sql
  if (comparableSql(stored) === comparableSql(OWNER_TRIGGER_SQL)) return
  db.exec(`DROP TRIGGER IF EXISTS context_owner_chat_insert; ${OWNER_TRIGGER_SQL};`)
}

export function ensureContextOwners(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS continuity_context_owners (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('chat','agent')),
    root_thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES workspace_projects(id) ON DELETE CASCADE,
    conversation_id TEXT UNIQUE REFERENCES agent_conversations(id) ON DELETE CASCADE,
    CHECK((kind='chat' AND id=root_thread_id AND conversation_id IS NULL)
      OR (kind='agent' AND conversation_id IS NOT NULL AND id<>root_thread_id))
  );
  CREATE TABLE IF NOT EXISTS continuity_worker_notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL REFERENCES continuity_context_owners(id) ON DELETE CASCADE,
    canonical_event_id TEXT NOT NULL UNIQUE, event_json TEXT NOT NULL, created_at INTEGER NOT NULL
  );`)
  ensureOwnerTrigger(db)
}
