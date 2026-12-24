import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { collectTurnFileChanges, resolvePreviewRevisionPair } from '../../src/renderer/components/chat/turn-file-changes.mjs'

function readSource(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

test('preview hook prefers turn baseline revisions over last-write prevRevId', () => {
  const source = readSource('src/renderer/components/chat/use-turn-file-change-preview.mjs')
  assert.match(source, /resolvePreviewRevisionPair/)
  assert.match(source, /canUseDiffText/)
  assert.match(source, /!revisionPair\.usesTurnBaseline/)
  assert.match(source, /!hasRevisionIds/)
  assert.match(source, /beforeRevId/)
  assert.match(source, /hasInlineTurnContent/)
  assert.match(source, /Hunk-only unified diffs cannot expand collapsed regions/)
})

test('resolvePreviewRevisionPair uses prevContent when turn baseline content is absent', () => {
  const pair = resolvePreviewRevisionPair({
    prevRevId: 'rev0',
    newRevId: 'rev1',
    changeType: 'modified',
    prevContent: 'before\n',
    newContent: 'after\n',
  })
  assert.equal(pair.beforeContent, 'before\n')
  assert.equal(pair.afterContent, 'after\n')
  assert.equal(pair.hasInlineTurnContent, true)
})

test('resolvePreviewRevisionPair prefers turnBaselinePrevRevId for multi-write turns', () => {
  const pair = resolvePreviewRevisionPair({
    prevRevId: 'rev1',
    newRevId: 'rev2',
    turnBaselinePrevRevId: 'rev0',
    changeType: 'modified',
  })
  assert.equal(pair.beforeRevId, 'rev0')
  assert.equal(pair.afterRevId, 'rev2')
  assert.equal(pair.usesTurnBaseline, true)
})

test('resolvePreviewRevisionPair treats created baseline as empty before content', () => {
  const pair = resolvePreviewRevisionPair({
    prevRevId: 'c1',
    newRevId: 'c2',
    turnBaselinePrevRevId: '',
    turnBaselineChangeType: 'created',
    newContent: 'line\n',
  })
  assert.equal(pair.beforeRevId, '')
  assert.equal(pair.beforeContent, '')
  assert.equal(pair.afterContent, 'line\n')
  assert.equal(pair.hasInlineTurnContent, true)
  assert.equal(pair.usesTurnBaseline, true)
})

test('a renamed file is compared with the text it was renamed with', () => {
  const renamed = { filePath: 'docs/guide.md', renamedFrom: 'docs/read.md', changeType: 'renamed', newRevId: 'r1', prevRevId: 'older-history' }
  const only = resolvePreviewRevisionPair(renamed)
  assert.deepEqual([only.beforeRevId, only.afterRevId, only.usesTurnBaseline], ['r1', 'r1', false])
  const [row] = collectTurnFileChanges([
    { type: 'result', toolName: 'rename_file', stepId: 's1', sequence: 1, fileChange: renamed },
    { type: 'result', toolName: 'edit_file', stepId: 's2', sequence: 2, fileChange: { filePath: 'docs/guide.md', changeType: 'modified', newRevId: 'r2', prevRevId: 'r1' } },
    { type: 'result', toolName: 'edit_file', stepId: 's3', sequence: 3, fileChange: { filePath: 'docs/guide.md', changeType: 'modified', newRevId: 'r3', prevRevId: 'r2' } },
  ])
  const edited = resolvePreviewRevisionPair(row.fileChange)
  assert.deepEqual([edited.beforeRevId, edited.afterRevId, edited.usesTurnBaseline], ['r1', 'r3', true])
})

test('a rename that also changed the text keeps the usual baseline', () => {
  const pair = resolvePreviewRevisionPair({ filePath: 'b.txt', renamedFrom: 'a.txt', changeType: 'renamed', newRevId: 'r1', prevRevId: '', addedLines: 1, removedLines: 1 })
  assert.equal(pair.beforeRevId, '')
})
