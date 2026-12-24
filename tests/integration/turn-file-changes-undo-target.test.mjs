import test from 'node:test'
import assert from 'node:assert/strict'

import { collectTurnFileChanges } from '../../src/renderer/components/chat/turn-file-changes.mjs'
import {
  buildTurnUndoRequest,
  deriveRowSyncStatus,
  isDeletableCreatedFileChange,
  isUndoableFileChange,
  mapLatestRevisionRows,
  resolveTurnChangeType,
} from '../../src/renderer/components/chat/turn-file-changes-card-helpers.mjs'

function fileActivity(sequence, fileChange) {
  return {
    type: 'file_change',
    eventKind: 'file_change',
    turnId: 'turn-1',
    stepId: `step-${sequence}`,
    sequence,
    createdAt: sequence,
    fileChange,
  }
}

test('undo of a file written twice in a turn restores the version from before the turn', () => {
  const [row] = collectTurnFileChanges([
    fileActivity(1, { filePath: 'src/a.txt', changeType: 'modified', prevRevId: 'rev_before_turn', newRevId: 'rev_first_write' }),
    fileActivity(2, { filePath: 'src/a.txt', changeType: 'modified', prevRevId: 'rev_first_write', newRevId: 'rev_second_write' }),
  ])

  assert.equal(isUndoableFileChange(row), true)
  assert.deepEqual(buildTurnUndoRequest(row), {
    filePath: 'src/a.txt',
    newRevId: 'rev_second_write',
    prevRevId: 'rev_before_turn',
    changeType: 'modified',
    sequence: 2,
  })
})

test('a file created and then edited in the same turn is removed, not restored to its first draft', () => {
  const [row] = collectTurnFileChanges([
    fileActivity(1, { filePath: 'src/new.txt', changeType: 'created', prevRevId: '', newRevId: 'rev_created' }),
    fileActivity(2, { filePath: 'src/new.txt', changeType: 'modified', prevRevId: 'rev_created', newRevId: 'rev_edited' }),
  ])

  assert.equal(resolveTurnChangeType(row), 'created')
  assert.equal(isUndoableFileChange(row), false)
  assert.equal(isDeletableCreatedFileChange(row), true)
  assert.deepEqual(buildTurnUndoRequest(row), {
    filePath: 'src/new.txt',
    newRevId: 'rev_edited',
    prevRevId: '',
    changeType: 'created',
    sequence: 2,
  })
})

test('a row reads undone or deleted from the same latest-revision fields on every load', () => {
  const latest = mapLatestRevisionRows([
    { filePath: 'src/a.txt', latestId: 'rev_rollback', latestRev: 3, latestSource: 'manual_rollback', latestPrevRevId: 'rev_second_write', latestContentLength: 12, latestAt: 5 },
    { filePath: 'src/new.txt', latestId: 'rev_removed', latestRev: 2, latestSource: 'manual_rollback', latestPrevRevId: 'rev_created', latestContentLength: 0, latestAt: 6 },
  ])

  assert.equal(deriveRowSyncStatus(
    { fileChange: { filePath: 'src/a.txt', changeType: 'modified', newRevId: 'rev_second_write' } },
    latest['src/a.txt'],
  ).kind, 'undone')
  assert.equal(deriveRowSyncStatus(
    { fileChange: { filePath: 'src/new.txt', changeType: 'created', newRevId: 'rev_created' } },
    latest['src/new.txt'],
  ).kind, 'deleted')
})

test('an edit reverted by a restore in the same turn nets to no change', () => {
  const [row] = collectTurnFileChanges([
    fileActivity(1, { filePath: 'README.md', changeType: 'edited', prevRevId: 'rev_before', newRevId: 'rev_edit', addedLines: 2, removedLines: 1 }),
    fileActivity(2, {
      filePath: 'README.md', changeType: 'rolled_back', prevRevId: 'rev_edit', newRevId: 'rev_restore', addedLines: 1, removedLines: 2,
      turnNetFromBaseline: true, turnNetAddedLines: 0, turnNetRemovedLines: 0,
    }),
  ])
  assert.equal(row.fileChange.turnNetAddedLines, 0)
  assert.equal(row.fileChange.turnNetRemovedLines, 0)
})

test('a renamed file offers no undo, whether or not its new name had an earlier version', () => {
  for (const prevRevId of ['', 'rev-old-target']) {
    const row = { fileChange: { filePath: 'docs/guide.md', renamedFrom: 'docs/read.md', changeType: 'renamed', prevRevId, newRevId: 'rev-new' } }
    assert.equal(resolveTurnChangeType(row), 'renamed')
    assert.equal(isUndoableFileChange(row), false)
    assert.equal(isDeletableCreatedFileChange(row), false)
  }
})
