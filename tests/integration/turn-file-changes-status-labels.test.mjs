import test from 'node:test'
import assert from 'node:assert/strict'

import { deriveRowSyncStatus, describeLaterFileChange, mapLatestRevisionRows } from '../../src/renderer/components/chat/turn-file-changes-card-helpers.mjs'

test('deriveRowSyncStatus shows no badge on the current version and labels draft previews', () => {
  const draft = deriveRowSyncStatus({
    fileChange: {
      filePath: 'src/draft.js',
      diffText: '@@ -0,0 +1 @@\n+draft',
    },
  }, null)
  const applied = deriveRowSyncStatus({
    fileChange: {
      filePath: 'src/applied.js',
      newRevId: 'rev_1',
    },
  }, { latestId: 'rev_1' })

  assert.equal(draft.kind, 'untracked')
  assert.equal(draft.label, 'not recorded by ADDOM')
  assert.match(draft.title, /no saved version/)
  assert.equal(applied.kind, 'active')
  assert.equal(applied.label, '')
})

test('deriveRowSyncStatus marks untracked previews as discarded after a cancelled turn', () => {
  const discarded = deriveRowSyncStatus({
    fileChange: {
      filePath: 'src/discarded.js',
      diffText: '@@ -0,0 +1 @@\n+draft',
    },
  }, null, {
    turnState: 'cancelled',
  })

  assert.equal(discarded.kind, 'discarded')
  assert.equal(discarded.label, 'discarded draft')
})

const row = (overrides = {}) => ({
  threadId: 'thread-a',
  fileChange: { filePath: 'index.html', newRevId: 'rev_2', rev: 2, ...overrides },
})
const latestWith = (laterRevisions, extra = {}) => ({ latestId: 'rev_9', latestSource: 'ai_write', latestPrevRevId: 'rev_8', laterRevisions, ...extra })

test('a later edit in the same thread is muted "changed later", not a conflict', () => {
  const status = deriveRowSyncStatus(row(), latestWith([{ rev: 3, source: 'ai_write', originThreadId: 'thread-a' }]))
  assert.deepEqual([status.kind, status.later, status.label, status.toneClass], ['superseded', 'thread', 'changed later', 'text-text-muted'])
  assert.match(status.title, /later turn/)
})

test('the reason for a later change names another thread, the user, or a restore', () => {
  assert.equal(describeLaterFileChange(row(), latestWith([{ rev: 3, source: 'ai_write', originThreadId: 'thread-b' }])), 'other_thread')
  assert.equal(describeLaterFileChange(row(), latestWith([{ rev: 4, source: 'ai_write', originThreadId: 'thread-a' }, { rev: 3, source: 'manual_edit' }])), 'you')
  assert.equal(describeLaterFileChange(row(), latestWith([{ rev: 3, source: 'manual_rollback' }])), 'restored')
  // Revisions at or before the row's own do not count.
  assert.equal(describeLaterFileChange(row(), latestWith([{ rev: 2, source: 'manual_edit' }, { rev: 1, source: 'baseline', note: 'Changed outside ADDOM' }])), 'thread')
})

test('a change made outside ADDOM is amber, on the current version and on earlier ones', () => {
  const outsideLater = deriveRowSyncStatus(row(), latestWith([{ rev: 3, source: 'baseline', note: 'Changed outside ADDOM' }]))
  assert.deepEqual([outsideLater.kind, outsideLater.toneClass], ['outside', 'text-warning-soft'])
  const current = deriveRowSyncStatus(row(), { latestId: 'rev_2', diskChanged: true })
  assert.deepEqual([current.kind, current.label], ['outside', 'changed outside ADDOM'])
  assert.equal(deriveRowSyncStatus(row(), { latestId: 'rev_2', diskChanged: false }).kind, 'active')
})

test('only a write that landed on a revision it did not read is a conflict', () => {
  const conflict = deriveRowSyncStatus(row({ conflict: true }), { latestId: 'rev_2' })
  assert.deepEqual([conflict.kind, conflict.label, conflict.toneClass], ['conflict', 'conflict', 'text-danger-soft'])
  // Once a later turn has moved on, the old conflict is history, not an open problem.
  assert.equal(deriveRowSyncStatus(row({ conflict: true }), latestWith([{ rev: 3, source: 'ai_write', originThreadId: 'thread-a' }])).kind, 'superseded')
})

test('an undo of this row still reads as undone', () => {
  const undone = deriveRowSyncStatus(row(), { latestId: 'rev_3', latestSource: 'manual_rollback', latestPrevRevId: 'rev_2', laterRevisions: [{ rev: 3, source: 'manual_rollback' }] })
  assert.equal(undone.kind, 'undone')
})

test('latest-revision rows carry the disk state and the later revisions', () => {
  const mapped = mapLatestRevisionRows([{ filePath: 'index.html', latestId: 'rev_3', diskChanged: true,
    laterRevisions: [{ rev: 3, source: 'ai_write', note: 'Native file edit', originThreadId: 'thread-a', originTurnId: 'turn-b' }] }])
  assert.equal(mapped['index.html'].diskChanged, true)
  assert.deepEqual(mapped['index.html'].laterRevisions, [{ rev: 3, source: 'ai_write', note: 'Native file edit', originThreadId: 'thread-a', originTurnId: 'turn-b' }])
})
