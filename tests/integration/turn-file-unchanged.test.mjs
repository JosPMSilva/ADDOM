import test from 'node:test'
import assert from 'node:assert/strict'
import { collectTurnFileChanges, summarizeTurnFileChanges } from '../../src/renderer/components/chat/turn-file-changes.mjs'
import { pickTurnNetFields } from '../../src/common/chat/file-change-turn-net.mjs'
import { applyHydratedFileChangeActivity } from '../../src/renderer/store/chat/timeline-hydration-utils.mjs'

const activity = (sequence, filePath, fields = {}) => ({
  type: 'file_change', eventKind: 'file_change', sequence, createdAt: sequence,
  fileChange: { filePath, changeType: 'edited', newRevId: `revision-${sequence}`, addedLines: 1, removedLines: 0, ...fields },
})
const unchanged = { turnNetFromBaseline: true, turnNetAddedLines: 0, turnNetRemovedLines: 0, turnNetUnchanged: true }

test('the actual turn change set excludes a file restored exactly to its baseline', () => {
  const events = [activity(1, 'temporary.txt'), activity(2, 'source.txt'), activity(3, 'test.txt'), activity(4, 'temporary.txt', {
    changeType: 'rolled_back', prevRevId: 'revision-1', ...unchanged,
  })]
  const hydrated = JSON.parse(JSON.stringify(events)).map(({ fileChange, ...entry }) => {
    applyHydratedFileChangeActivity(entry, fileChange)
    return entry
  })
  for (const source of [events, hydrated]) {
    const rows = collectTurnFileChanges(source)
    assert.deepEqual(rows.map(row => row.fileChange.filePath).sort(), ['source.txt', 'test.txt'])
    assert.equal(summarizeTurnFileChanges(rows).fileCount, 2)
  }
  const editedAgain = collectTurnFileChanges([...events, activity(5, 'temporary.txt', {
    ...unchanged, prevRevId: 'revision-4', turnNetUnchanged: false, turnNetAddedLines: 1,
  })])
  assert.equal(editedAgain.length, 3)
})

test('zero lines alone do not erase unknown changes, empty creations, deletions or renames', () => {
  const rows = collectTurnFileChanges([
    activity(1, 'unknown.txt', { turnNetFromBaseline: true, turnNetAddedLines: 0, turnNetRemovedLines: 0 }),
    activity(2, 'empty.txt', { ...unchanged, changeType: 'created' }),
    activity(3, 'deleted.txt', { ...unchanged, changeType: 'deleted' }),
    activity(4, 'renamed.txt', { ...unchanged, changeType: 'renamed', renamedFrom: 'old.txt' }),
    activity(5, 'line-endings.txt', { ...unchanged, turnNetUnchanged: false }),
  ])
  assert.equal(rows.length, 5)
  assert.equal(pickTurnNetFields(unchanged).turnNetUnchanged, true)
  assert.equal(pickTurnNetFields({ turnNetFromBaseline: true }).turnNetUnchanged, undefined)
})

test('restoring contents after a rename or creation preserves the path change', () => {
  for (const first of [
    { changeType: 'renamed', renamedFrom: 'old.txt' },
    { changeType: 'created' },
  ]) {
    const rows = collectTurnFileChanges([
      activity(1, 'new.txt', first),
      activity(2, 'new.txt', { ...unchanged, prevRevId: 'revision-1' }),
    ])
    assert.equal(rows.length, 1, first.changeType)
  }
})
