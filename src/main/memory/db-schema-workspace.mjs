export function ensureWorkspaceTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_projects (
      id               TEXT PRIMARY KEY,
      path             TEXT NOT NULL UNIQUE,
      name             TEXT NOT NULL DEFAULT '',
      created_at       INTEGER NOT NULL,
      last_opened_at   INTEGER NOT NULL,
      last_worked_at   INTEGER NOT NULL,
      last_provider    TEXT NOT NULL DEFAULT '',
      last_model       TEXT NOT NULL DEFAULT '',
      active_thread_id TEXT
    );

    CREATE TABLE IF NOT EXISTS chat_threads (
      id          TEXT PRIMARY KEY,
      project_id  TEXT NOT NULL,
      title       TEXT NOT NULL DEFAULT 'Main',
      title_source TEXT NOT NULL DEFAULT 'manual',
      last_provider TEXT NOT NULL DEFAULT '',
      last_model  TEXT NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL,
      last_viewed_at INTEGER NOT NULL DEFAULT 0,
      archived    INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY(project_id) REFERENCES workspace_projects(id) ON DELETE CASCADE
    );

    -- A permission mode the user picked for one thread; a thread without a row uses the default mode
    -- from settings. A table of its own, so profiles made before it simply gain it.
    CREATE TABLE IF NOT EXISTS thread_permission_modes (
      thread_id   TEXT PRIMARY KEY,
      mode        TEXT NOT NULL,
      updated_at  INTEGER NOT NULL,
      FOREIGN KEY(thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_events (
      event_id    INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id   TEXT NOT NULL,
      turn_id     TEXT NOT NULL DEFAULT '',
      kind        TEXT NOT NULL,
      role        TEXT NOT NULL DEFAULT '',
      content     TEXT NOT NULL DEFAULT '',
      meta_json   TEXT NOT NULL DEFAULT '{}',
      created_at  INTEGER NOT NULL,
      schema_version           INTEGER NOT NULL DEFAULT 0,
      canonical_event_id       TEXT,
      project_id               TEXT,
      conversation_id          TEXT,
      local_sequence           INTEGER,
      occurred_at              INTEGER,
      updated_at               INTEGER,
      source_provider_id       TEXT,
      source_transport         TEXT,
      source_runtime           TEXT,
      provider_event_id        TEXT,
      provider_correlation_key TEXT,
      actor_kind               TEXT,
      actor_id                 TEXT,
      actor_conversation_id    TEXT,
      actor_run_id             TEXT,
      semantic_kind            TEXT,
      phase                    TEXT,
      lifecycle                TEXT,
      payload_json             TEXT,
      support_decision         TEXT,
      progressive_key          TEXT,
      FOREIGN KEY(thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_attachments (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL DEFAULT '',
      thread_id       TEXT NOT NULL DEFAULT '',
      turn_id         TEXT NOT NULL DEFAULT '',
      kind            TEXT NOT NULL DEFAULT 'file',
      media_type      TEXT NOT NULL DEFAULT '',
      file_name       TEXT NOT NULL DEFAULT '',
      size_bytes      INTEGER NOT NULL DEFAULT 0,
      sha256          TEXT NOT NULL DEFAULT '',
      relative_path   TEXT NOT NULL DEFAULT '',
      created_at      INTEGER NOT NULL,
      last_accessed_at INTEGER NOT NULL
    );
  `)
}
