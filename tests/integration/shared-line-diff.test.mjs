import test from 'node:test'
import assert from 'node:assert/strict'

import {
  computeLineDiff,
  flattenLineDiffSegmentsToPreviewRows,
} from '../../src/renderer/components/diff/line-diff.mjs'

test('computeLineDiff preserves surrounding context for a single-line edit', () => {
  const segments = computeLineDiff('alpha\nbeta\ngamma', 'alpha\nBETA\ngamma')
  const rows = flattenLineDiffSegmentsToPreviewRows(segments, { maxRows: 20 })

  assert.deepEqual(rows.map((row) => row.kind), ['context', 'delete', 'add', 'context'])
  assert.equal(rows[0].text, 'alpha')
  assert.equal(rows[1].text, 'beta')
  assert.equal(rows[2].text, 'BETA')
  assert.equal(rows[3].text, 'gamma')
})

test('computeLineDiff handles pure additions and deletions', () => {
  const addRows = flattenLineDiffSegmentsToPreviewRows(
    computeLineDiff('', 'one\ntwo'),
    { maxRows: 20 },
  )
  const deleteRows = flattenLineDiffSegmentsToPreviewRows(
    computeLineDiff('one\ntwo', ''),
    { maxRows: 20 },
  )

  assert.deepEqual(addRows.map((row) => row.kind), ['add', 'add'])
  assert.deepEqual(deleteRows.map((row) => row.kind), ['delete', 'delete'])
})

test('large diff fallback includes ellipsis rows', () => {
  const before = Array.from({ length: 900 }, (_, index) => `before-${index}`).join('\n')
  const after = Array.from({ length: 900 }, (_, index) => `after-${index}`).join('\n')
  const rows = flattenLineDiffSegmentsToPreviewRows(computeLineDiff(before, after), { maxRows: 40 })

  assert.ok(rows.some((row) => row.kind === 'ellipsis'))
  assert.ok(rows.every((row) => ['context', 'add', 'delete', 'ellipsis'].includes(row.kind)))
})

test('preview flattening appends a truncation ellipsis row when max rows are exceeded', () => {
  const rows = flattenLineDiffSegmentsToPreviewRows(
    computeLineDiff('a\nb\nc\nd\ne', 'A\nB\nC\nD\nE'),
    { maxRows: 3, truncateMessage: 'Diff preview truncated.' },
  )

  assert.equal(rows.length, 3)
  assert.equal(rows.at(-1)?.kind, 'ellipsis')
  assert.equal(rows.at(-1)?.text, 'Diff preview truncated.')
})

test('preview flattening does not truncate when maxRows is omitted', () => {
  const rows = flattenLineDiffSegmentsToPreviewRows(
    computeLineDiff('a\nb\nc\nd\ne', 'A\nB\nC\nD\nE'),
  )

  assert.equal(rows.length, 10)
  assert.notEqual(rows.at(-1)?.text, 'Diff preview truncated.')
})

test('collapsed unchanged regions keep hiddenLines so DiffLine can expand them', () => {
  const before = Array.from({ length: 20 }, (_, index) => `line-${index + 1}`).join('\n')
  const after = before.split('\n').map((line, index) => (index === 10 ? 'CHANGED' : line)).join('\n')
  const rows = flattenLineDiffSegmentsToPreviewRows(computeLineDiff(before, after))
  const ellipsisRows = rows.filter((row) => row.kind === 'ellipsis')

  assert.ok(ellipsisRows.length > 0)
  for (const row of ellipsisRows) {
    assert.match(String(row.text || ''), /unchanged lines/)
    assert.ok(Array.isArray(row.hiddenLines))
    assert.ok(row.hiddenLines.length > 0)
    assert.equal(
      row.hiddenLines.length,
      Number(String(row.text).match(/^(\d+)/)?.[1] || 0),
    )
  }
})

test('a gap between two Git blocks carries its line count, so the view can name it in the user\'s language', async () => {
  const { buildPreviewRowsFromUnifiedDiff } = await import('../../src/renderer/components/chat/turn-file-changes.mjs')
  const { buildChangesDiffDisplayRows } = await import('../../src/renderer/components/chat/changes-diff-display-rows.mjs')
  const diff = '--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-a\n+A\n b\n@@ -47,2 +47,2 @@\n-c\n+C\n d\n'
  const gaps = buildChangesDiffDisplayRows(buildPreviewRowsFromUnifiedDiff(diff)).filter((row) => row.kind === 'gap')
  assert.deepEqual(gaps.map((row) => [row.hiddenCount, row.omittedCount]), [[0, 44]])
})

test('a final newline ends its line, and losing it changes that line', () => {
  const kinds = (a, b) => flattenLineDiffSegmentsToPreviewRows(computeLineDiff(a, b)).map((row) => `${row.kind}:${row.text}`)
  assert.deepEqual(kinds('gone\n', 'back\n'), ['delete:gone', 'add:back'])
  assert.deepEqual(kinds('gone\n', 'back'), ['delete:gone', 'add:back'])
  assert.deepEqual(kinds('', 'one\n'), ['add:one'])
  assert.deepEqual(kinds('same\n', 'same'), ['delete:same', 'add:same'])
  assert.deepEqual(kinds('a\n', 'a\n\n'), ['context:a', 'add:'])
})
