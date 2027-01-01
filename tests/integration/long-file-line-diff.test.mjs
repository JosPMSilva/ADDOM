import assert from 'node:assert/strict'
import test from 'node:test'

import { countLineDelta } from '../../src/common/chat/diff-math.mjs'
import { applyUnifiedDiffToText, buildPreviewableUnifiedDiff } from '../../src/main/tools/apply-patch-core.mjs'
import { computeLineDiff } from '../../src/renderer/components/diff/line-diff.mjs'

const before = Array.from({ length: 3000 }, (_, index) => `line ${index + 1}`)
const after = [...before]
after[1] = 'second'
after[1500] = 'middle'
after.splice(2800, 1)
after.push('last')
const text = (lines) => `${lines.join('\n')}\n`

test('a few edits in a long file are counted, not lost', () => {
  assert.deepEqual(countLineDelta(text(before), text(after)), { addedLines: 3, removedLines: 3 })
})

test('a long text with nothing in common counts every line', () => {
  assert.deepEqual(countLineDelta(text(before), text(before.map((line) => `new ${line}`))), { addedLines: 3000, removedLines: 3000 })
})

test('the stored diff of a long file holds only its changed places and applies', () => {
  const diffText = buildPreviewableUnifiedDiff({ previousContent: text(before), nextContent: text(after) })
  assert.equal(diffText.match(/^@@/gm).length, 4)
  assert.ok(diffText.split('\n').length < 40)
  assert.equal(applyUnifiedDiffToText(text(before), diffText), text(after))
})

test('the diff view of a long file shows its edits with their line numbers', () => {
  const changed = computeLineDiff(text(before), text(after)).filter((row) => row.type === 'added' || row.type === 'removed')
  assert.deepEqual(changed.map((row) => [row.type, row.lines[0].oldLine || row.lines[0].newLine, row.lines[0].text]), [
    ['removed', 2, 'line 2'], ['added', 2, 'second'],
    ['removed', 1501, 'line 1501'], ['added', 1501, 'middle'],
    ['removed', 2801, 'line 2801'], ['added', 3000, 'last'],
  ])
})
