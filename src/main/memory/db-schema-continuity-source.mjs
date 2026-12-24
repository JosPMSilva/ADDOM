import { ensureContextReadRevisions } from './db-schema-context-revisions.mjs'
// Separate from display retention: deleting old display rows must not erase context sources.
export function ensureContinuitySourceTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS continuity_event_sources (
      thread_id TEXT NOT NULL REFERENCES continuity_context_owners(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL,
      source_json TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      gaps_json TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (thread_id, event_id)
    );
    CREATE TABLE IF NOT EXISTS continuity_source_state (
      thread_id TEXT PRIMARY KEY REFERENCES continuity_context_owners(id) ON DELETE CASCADE,
      scanned_event_id INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1
    );
  `)
  ensureContextReadRevisions(db)
}
