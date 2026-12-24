import test from 'node:test'
import assert from 'node:assert/strict'
import { describeCompareBlocks } from '../../src/renderer/components/editor/disk-compare-blocks.mjs'

const block = (diskStart, diskEnd, mineStart, mineEnd) => ({
  originalStartLineNumber: diskStart, originalEndLineNumber: diskEnd,
  modifiedStartLineNumber: mineStart, modifiedEndLineNumber: mineEnd,
})

test('a place is told apart by who changed it since the file was opened', () => {
  const opened = 'a\nb\nc\nd\n'
  const disk = 'A\nb\nc\nd\n\ntheirs\n'
  const mine = 'a\nb\nC\nd\n\nours\n'
  const blocks = describeCompareBlocks([block(1, 1, 1, 1), block(3, 3, 3, 3), block(6, 6, 6, 6)], { opened, disk, mine })
  assert.deepEqual(blocks.map((item) => [item.kind, Boolean(item.keep)]), [['disk', false], ['mine', false], ['both', true]])
})

test('lines on one side only belong to whoever added or removed them', () => {
  const opened = 'a\nb\nc\n'
  const added = describeCompareBlocks([block(3, 3, 2, 0)], { opened, disk: 'a\nb\nnew\nc\n', mine: opened })
  assert.equal(added[0].kind, 'disk')
  const removedByMe = describeCompareBlocks([block(2, 2, 1, 0)], { opened, disk: opened, mine: 'a\nc\n' })
  assert.equal(removedByMe[0].kind, 'mine')
  const addedByMe = describeCompareBlocks([block(2, 0, 3, 3)], { opened, disk: opened, mine: 'a\nb\nnew\nc\n' })
  assert.equal(addedByMe[0].kind, 'mine')
  const removedOnDisk = describeCompareBlocks([block(1, 0, 2, 2)], { opened, disk: 'a\nc\n', mine: opened })
  assert.equal(removedOnDisk[0].kind, 'disk')
})

test('an addition is kept whole when both sides end with the same line', () => {
  const opened = 'const A = 1\nfn one {\n  return A\n}\n'
  const disk = 'const B = 1\nfn one {\n  return B\n}\n\n// note\nfn theirs {\n  2\n}'
  const mine = 'const A = 1\nfn one {\n  return A\n}\n\nfn ours {\n  3\n}'
  // The shared closing brace is outside the difference, as the diff editor reports it.
  const [last] = describeCompareBlocks([block(6, 8, 6, 7)], { opened, disk, mine })
  assert.deepEqual(last.keep, { after: 8, lines: ['', '// note', 'fn theirs {', '  2', '}'] })
})

test('neighbouring lines changed on each side offer no Keep both, which would repeat old lines', () => {
  const [only] = describeCompareBlocks([block(1, 2, 1, 2)], { opened: 'a\nb\n', disk: 'a\nB\n', mine: 'A\nb\n' })
  assert.deepEqual([only.kind, only.keep], ['both', null])
})
