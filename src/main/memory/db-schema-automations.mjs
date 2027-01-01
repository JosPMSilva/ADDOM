// Prompts ADDOM sends by itself, and what became of each due time. Removing a project removes its
// automations; deleting a run's chat keeps the run's row.
export function ensureAutomationTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS automations (
      id                 TEXT PRIMARY KEY,
      project_id         TEXT NOT NULL,
      name               TEXT NOT NULL,
      prompt             TEXT NOT NULL,
      schedule_json      TEXT NOT NULL,
      ends_on            TEXT NOT NULL DEFAULT '',
      provider_id        TEXT NOT NULL,
      model              TEXT NOT NULL,
      effort             TEXT NOT NULL DEFAULT '',
      permission_mode    TEXT NOT NULL,
      stop_after_minutes INTEGER NOT NULL,
      status             TEXT NOT NULL DEFAULT 'active',
      paused_reason      TEXT NOT NULL DEFAULT '',
      failures           INTEGER NOT NULL DEFAULT 0,
      set_by             TEXT NOT NULL DEFAULT 'user',
      set_by_thread_id   TEXT,
      -- Every due time up to here has its row or was counted in one.
      checked_until      INTEGER NOT NULL,
      created_at         INTEGER NOT NULL,
      updated_at         INTEGER NOT NULL,
      FOREIGN KEY(project_id) REFERENCES workspace_projects(id) ON DELETE CASCADE,
      FOREIGN KEY(set_by_thread_id) REFERENCES chat_threads(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id              TEXT PRIMARY KEY,
      automation_id   TEXT NOT NULL,
      -- One row per due time: this is what stops a run from starting twice.
      occurrence_key  TEXT NOT NULL,
      due_at          INTEGER NOT NULL,
      started_at      INTEGER,
      ended_at        INTEGER,
      active_ms       INTEGER NOT NULL DEFAULT 0,
      status          TEXT NOT NULL,
      reason          TEXT NOT NULL DEFAULT '',
      detail          TEXT NOT NULL DEFAULT '',
      times           INTEGER NOT NULL DEFAULT 1,
      worth_a_look    INTEGER NOT NULL DEFAULT 0,
      opened          INTEGER NOT NULL DEFAULT 0,
      thread_id       TEXT,
      turn_id         TEXT NOT NULL DEFAULT '',
      created_at      INTEGER NOT NULL,
      UNIQUE(automation_id, occurrence_key),
      FOREIGN KEY(automation_id) REFERENCES automations(id) ON DELETE CASCADE,
      FOREIGN KEY(thread_id) REFERENCES chat_threads(id) ON DELETE SET NULL
    );
    -- The chats automations started, also once their run or automation is gone. A quiet one asks nothing of the user.
    CREATE TABLE IF NOT EXISTS automation_chats (
      thread_id  TEXT PRIMARY KEY,
      turn_id    TEXT NOT NULL,
      quiet      INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY(thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS automation_days (
      day        TEXT PRIMARY KEY,
      active_ms  INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_automation_runs_recent ON automation_runs(automation_id, due_at DESC);
    CREATE INDEX IF NOT EXISTS idx_automation_runs_thread ON automation_runs(thread_id);
    CREATE INDEX IF NOT EXISTS idx_automations_project ON automations(project_id);
    CREATE INDEX IF NOT EXISTS idx_automations_set_by_thread ON automations(set_by_thread_id);
  `)
}
