import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'

import { pruneExpiredAgentProviderDiagnostics } from '../../src/main/agents/agent-event-store.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'

test('startup pruning drops provider diagnostics past their expiry and keeps the rest', () => {
  const db = new Database(':memory:')
  try {
    runMigrations(db)
    db.pragma('foreign_keys = OFF')
    const insert = db.prepare(`
      INSERT INTO agent_provider_diagnostics (event_id, run_id, node_id, provider_event_id, metadata_json, created_at, expires_at)
      VALUES (?, 'run_01', 'agent_root', NULL, '{}', 0, ?)
    `)
    insert.run('event_expired', 1_000)
    insert.run('event_at_expiry', 2_000)
    insert.run('event_live', 3_000)

    assert.equal(pruneExpiredAgentProviderDiagnostics(db, { now: 2_000 }), 2)
    assert.deepEqual(
      db.prepare('SELECT event_id FROM agent_provider_diagnostics').all().map((row) => row.event_id),
      ['event_live'],
    )
  } finally {
    db.close()
  }
})
