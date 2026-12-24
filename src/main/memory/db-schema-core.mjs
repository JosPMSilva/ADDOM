// artifacts.turn_base_content: disk content before the first mutation of a turn, independent of
// staged/history revisions. artifacts.staged_base_content: the file content an agent started from,
// so a staged revision can merge onto later disk changes.
export function ensureCoreTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS artifacts (
      id          TEXT PRIMARY KEY,
      project     TEXT NOT NULL DEFAULT '',
      file_path   TEXT NOT NULL DEFAULT '',
      rev         INTEGER NOT NULL DEFAULT 1,
      content     TEXT NOT NULL DEFAULT '',
      prev_rev_id TEXT,
      source      TEXT NOT NULL DEFAULT 'ai_write',
      note        TEXT NOT NULL DEFAULT '',
      origin_thread_id TEXT,
      origin_thread_title TEXT NOT NULL DEFAULT '',
      origin_turn_id TEXT,
      origin_thread_state TEXT NOT NULL DEFAULT 'active',
      origin_thread_deleted_at INTEGER,
      created_at  INTEGER NOT NULL,
      turn_base_content TEXT,
      staged_base_content TEXT
    );
  `)
}
