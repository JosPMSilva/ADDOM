import test from 'node:test'
import assert from 'node:assert/strict'

import {
  reconcileInterruptedWorkspaceTurns,
} from '../../src/main/workspace/workspace-turn-recovery.mjs'

function createDb(rows = []) {
  return {
    prepare(sql) {
      if (/ROW_NUMBER\(\) OVER/i.test(sql)) return { all: () => rows }
      return { get: (threadId, turnId) => rows.find((row) => row.thread_id === threadId && row.turn_id === turnId) }
    },
  }
}

test('reconciles unfinished turns once and preserves terminal turns', async () => {
  const appended = []
  const rows = [
    { project_id: 'project-1', thread_id: 'thread-1', turn_id: 'turn-1', kind: 'turn_started' },
    { project_id: 'project-1', thread_id: 'thread-1', turn_id: 'turn-2', kind: 'turn_completed' },
  ]

  const first = await reconcileInterruptedWorkspaceTurns({
    db: createDb(rows),
    appendEvent: (threadId, event) => appended.push({ threadId, event }),
    listRecoverableJobs: () => [],
    now: () => 1234,
  })

  assert.deepEqual(first, {
    inspected: 2,
    interrupted: 1,
    skippedRecoverable: 0,
    alreadyTerminal: 1,
  })
  assert.deepEqual(appended, [{
    threadId: 'thread-1',
    event: {
      turnId: 'turn-1',
      kind: 'turn_interrupted',
      role: 'system',
      content: 'The app closed before this turn completed.',
      meta: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        status: 'interrupted',
        reason: 'application_restart_recovery',
      },
      createdAt: 1234,
    },
  }])

  const second = await reconcileInterruptedWorkspaceTurns({
    db: createDb([
      { project_id: 'project-1', thread_id: 'thread-1', turn_id: 'turn-1', kind: 'turn_interrupted' },
      rows[1],
    ]),
    appendEvent: (threadId, event) => appended.push({ threadId, event }),
    listRecoverableJobs: () => [],
    now: () => 5678,
  })

  assert.deepEqual(second, {
    inspected: 2,
    interrupted: 0,
    skippedRecoverable: 0,
    alreadyTerminal: 2,
  })
  assert.equal(appended.length, 1)
})

test('last activity is queried only for turns that actually need interruption', async () => {
  const reads = []
  const result = await reconcileInterruptedWorkspaceTurns({
    db: {
      prepare(sql) {
        if (/ROW_NUMBER\(\) OVER/i.test(sql)) {
          assert.doesNotMatch(sql, /last_activity_at/)
          return { all: () => [
            { project_id: 'project', thread_id: 'thread', turn_id: 'complete', kind: 'turn_completed' },
            { project_id: 'project', thread_id: 'thread', turn_id: 'background', kind: 'turn_started' },
            { project_id: 'project', thread_id: 'thread', turn_id: 'active', kind: 'turn_started', started_at: 10 },
          ] }
        }
        return { get: (...args) => { reads.push(args); return { last_activity_at: 20 } } }
      },
    },
    listRecoverableJobs: () => [{ projectId: 'project', threadId: 'thread', remoteResponseId: 'response', resultSummary: { turnId: 'background' } }],
    appendEvent: (_threadId, event) => assert.equal(event.meta.durationMs, 10),
  })
  assert.equal(result.interrupted, 1)
  assert.deepEqual(reads, [['thread', 'active', 'project', 'thread', 'active']])
})

test('skips only turns with a matching background job that can resume after restart', async () => {
  const appended = []
  const rows = [
    { project_id: 'project-1', thread_id: 'thread-1', turn_id: 'turn-api', kind: 'turn_started' },
    { project_id: 'project-1', thread_id: 'thread-1', turn_id: 'turn-without-job', kind: 'turn_started' },
  ]

  const result = await reconcileInterruptedWorkspaceTurns({
    db: createDb(rows),
    appendEvent: (threadId, event) => appended.push({ threadId, event }),
    listRecoverableJobs: () => [
      {
        projectId: 'project-1',
        threadId: 'thread-1',
        remoteResponseId: 'resp_api',
        transportMode: 'responses_background',
        resultSummary: { turnId: 'turn-api', runtimeAuthMethod: 'api_key' },
      },
    ],
    now: () => 42,
  })

  assert.deepEqual(result, {
    inspected: 2,
    interrupted: 1,
    skippedRecoverable: 1,
    alreadyTerminal: 0,
  })
  assert.equal(appended.length, 1)
  assert.equal(appended[0].event.turnId, 'turn-without-job')
})

test('requires an exact project, thread, and turn match before skipping recovery', async () => {
  const appended = []
  const result = await reconcileInterruptedWorkspaceTurns({
    db: createDb([
      { project_id: 'project-1', thread_id: 'thread-1', turn_id: 'turn-1', kind: 'turn_started' },
    ]),
    appendEvent: (threadId, event) => appended.push({ threadId, event }),
    listRecoverableJobs: () => [{
      projectId: 'project-1',
      threadId: 'thread-other',
      remoteResponseId: 'resp_1',
      resultSummary: { turnId: 'turn-1', runtimeAuthMethod: 'api_key' },
    }],
    now: () => 42,
  })

  assert.equal(result.interrupted, 1)
  assert.equal(result.skippedRecoverable, 0)
  assert.equal(appended.length, 1)
})

test('reads how one stored turn ended from its newest lifecycle row', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { readTurnEnding } = await import('../../src/main/workspace/workspace-turn-recovery.mjs')
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE chat_events (event_id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT, turn_id TEXT,
    kind TEXT, semantic_kind TEXT, lifecycle TEXT)`)
  const add = (turnId, kind, semanticKind = '', lifecycle = '') => db.prepare(
    'INSERT INTO chat_events (thread_id, turn_id, kind, semantic_kind, lifecycle) VALUES (?, ?, ?, ?, ?)',
  ).run('thread-1', turnId, kind, semanticKind, lifecycle)
  add('running', 'turn_started')
  add('running', 'tool_result')
  add('done', 'turn_started')
  add('done', 'turn_state', 'turn_state', 'completed')
  add('stopped', 'turn_started')
  add('stopped', 'turn_cancelled')
  add('closed', 'turn_started')
  add('closed', 'turn_interrupted')
  try {
    assert.equal(readTurnEnding(db, 'thread-1', 'running'), '')
    assert.equal(readTurnEnding(db, 'thread-1', 'done'), 'completed')
    assert.equal(readTurnEnding(db, 'thread-1', 'stopped'), 'cancelled')
    assert.equal(readTurnEnding(db, 'thread-1', 'closed'), 'interrupted')
    assert.equal(readTurnEnding(db, 'thread-1', 'unknown'), '')
    assert.equal(readTurnEnding(db, 'thread-2', 'done'), '')
  } finally {
    db.close()
  }
})
