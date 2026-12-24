import { ensureContextReadRevisions } from './db-schema-context-revisions.mjs'
export function ensureContextCheckpointTables(db) {
  db.exec(`
    -- One row per compaction; a thread's newest row is its head (checkpoint-store.mjs).
    CREATE TABLE IF NOT EXISTS continuity_checkpoints (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES continuity_context_owners(id) ON DELETE CASCADE,
      through_event_id INTEGER NOT NULL,
      checkpoint_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_continuity_checkpoints_thread ON continuity_checkpoints(thread_id);
  `)
  ensureContextReadRevisions(db)
}
