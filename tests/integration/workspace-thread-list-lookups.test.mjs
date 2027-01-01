import assert from 'node:assert/strict'
import test from 'node:test'

import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { createCanonicalRootEventWriter } from '../../src/main/chat/canonical-root-event-writer.mjs'
import { createRootEventRepository } from '../../src/main/workspace/root-event-repository.mjs'
import {
  derivePersistedThreadActivity,
  listWorkspaceThreadsFromDb,
} from '../../src/main/workspace/workspace-thread-activity.mjs'
import { parseMetaJson } from '../../src/main/workspace/workspace-store-utils.mjs'

const BASE_TIME = 1_754_200_000_000
const LIFECYCLE = new Set(['turn_state', 'turn_started', 'turn_completed', 'turn_cancelled', 'turn_interrupted'])
const BRIDGE = new Set(['question_user_requested', 'question_user_cleared'])

function database() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  db.prepare(`
    INSERT INTO workspace_projects (id, path, name, created_at, last_opened_at, last_worked_at, last_provider, last_model, active_thread_id)
    VALUES ('project_01', 'C:/workspace/p1', 'P1', ?, ?, ?, '', '', 'thread_busy')
  `).run(BASE_TIME, BASE_TIME, BASE_TIME)
  const thread = db.prepare(`
    INSERT INTO chat_threads (id, project_id, title, created_at, updated_at, last_viewed_at, archived)
    VALUES (?, 'project_01', ?, ?, ?, ?, 0)
  `)
  thread.run('thread_busy', 'Busy', BASE_TIME, BASE_TIME + 2, BASE_TIME)
  thread.run('thread_empty', 'Empty', BASE_TIME, BASE_TIME + 1, BASE_TIME)
  return db
}

// What the list must say, read the plain way: every event of the thread in order.
function reference(db, threadId) {
  const events = db.prepare('SELECT * FROM chat_events WHERE thread_id = ? ORDER BY event_id').all(threadId)
  const latest = (test) => events.filter(test).at(-1) || null
  const lastText = (kind) => latest((event) => event.kind === kind && event.content.trim())?.content || ''
  const lifecycle = latest((event) => LIFECYCLE.has(event.kind))
  const bridge = latest((event) => BRIDGE.has(event.kind))
  const thread = db.prepare('SELECT last_viewed_at FROM chat_threads WHERE id = ?').get(threadId)
  return {
    lastEventAt: events.at(-1)?.created_at || 0,
    previewText: lastText('user_message') || lastText('assistant_final'),
    persistedActivity: derivePersistedThreadActivity({
      lastViewedAt: thread.last_viewed_at,
      lifecycle: lifecycle && {
        eventId: lifecycle.event_id,
        kind: lifecycle.kind,
        createdAt: lifecycle.created_at,
        meta: parseMetaJson(lifecycle.meta_json),
        payload: JSON.parse(lifecycle.payload_json || '{}'),
      },
      latestUserEventId: latest((event) => event.kind === 'user_message')?.event_id || 0,
      bridgeQuestion: bridge && { eventId: bridge.event_id, kind: bridge.kind, createdAt: bridge.created_at },
    }),
  }
}

function assertListMatchesEvents(db, label) {
  for (const listed of listWorkspaceThreadsFromDb(db, 'project_01')) {
    const expected = reference(db, listed.id)
    assert.deepEqual({
      lastEventAt: listed.lastEventAt,
      previewText: listed.previewText,
      persistedActivity: listed.persistedActivity,
    }, expected, `${label}: ${listed.id}`)
  }
}

test('the thread list reads the same latest events as a full walk of each thread', () => {
  const db = database()
  let clock = BASE_TIME + 10
  const repository = createRootEventRepository(db, { now: () => clock })
  let sequence = 0
  const writerFor = (turnId) => createCanonicalRootEventWriter({
    projectId: 'project_01',
    threadId: 'thread_busy',
    turnId,
    assistantMessageId: `assistant_${turnId}`,
    providerId: 'openai',
    now: () => clock,
    idFactory: () => `event_${++sequence}`,
    appendOne: (_threadId, draft) => repository.append(draft),
    appendMany: (_threadId, drafts) => repository.appendMany(drafts),
    listRecords: () => [],
    send: () => {},
  })
  const legacy = db.prepare(`
    INSERT INTO chat_events (thread_id, turn_id, kind, role, content, meta_json, created_at)
    VALUES ('thread_busy', ?, ?, ?, ?, ?, ?)
  `)

  assertListMatchesEvents(db, 'no events')
  assert.equal(listWorkspaceThreadsFromDb(db, 'project_01').find((thread) => thread.id === 'thread_empty').persistedActivity.status, 'idle')

  const first = writerFor('turn_01')
  first.persistTimelineEvent('user_message', { role: 'user', content: 'Count the commits' })
  clock += 1
  first.commitTurnState('started')
  assertListMatchesEvents(db, 'turn started')
  assert.equal(listWorkspaceThreadsFromDb(db, 'project_01')[0].persistedActivity.status, 'active')

  clock += 1
  legacy.run('turn_01', 'question_user_requested', 'system', '', '{}', clock)
  assertListMatchesEvents(db, 'bridge question open')
  assert.equal(listWorkspaceThreadsFromDb(db, 'project_01')[0].persistedActivity.status, 'needs_input')

  clock += 1
  legacy.run('turn_01', 'question_user_cleared', 'system', '', '{}', clock)
  clock += 1
  first.commitFinalTurn({ donePayload: { full: 'One commit.' } })
  assertListMatchesEvents(db, 'turn completed')
  assert.equal(listWorkspaceThreadsFromDb(db, 'project_01')[0].persistedActivity.status, 'completed')

  clock += 1
  writerFor('turn_02').commitFinalTurn({
    donePayload: { full: 'Which branch?' },
    assistantMeta: { stopReason: 'question_user' },
    terminalPayload: { stopReason: 'question_user' },
  })
  assertListMatchesEvents(db, 'ordinary question')
  assert.equal(listWorkspaceThreadsFromDb(db, 'project_01')[0].persistedActivity.status, 'needs_input')

  clock += 1
  const answer = writerFor('turn_03')
  answer.persistTimelineEvent('user_message', { role: 'user', content: 'main' })
  assertListMatchesEvents(db, 'question answered')
  assert.notEqual(listWorkspaceThreadsFromDb(db, 'project_01')[0].persistedActivity.status, 'needs_input')

  db.prepare("DELETE FROM chat_events WHERE thread_id = 'thread_busy' AND turn_id IN ('turn_02', 'turn_03')").run()
  assertListMatchesEvents(db, 'newest turn deleted')

  db.prepare("UPDATE chat_threads SET archived = 1 WHERE id = 'thread_empty'").run()
  assert.deepEqual(listWorkspaceThreadsFromDb(db, 'project_01').map((thread) => thread.id), ['thread_busy'])
})
