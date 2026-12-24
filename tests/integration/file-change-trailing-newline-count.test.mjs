import test from 'node:test'
import assert from 'node:assert/strict'
import { countLineDelta } from '../../src/common/chat/diff-math.mjs'

test('six newly created one-line files count six additions with either line ending', () => {
  for (const ending of ['\n', '\r\n', '']) {
    const totals = Array.from({ length: 6 }, (_, index) => countLineDelta('', `export const value${index} = ${index}${ending}`))
      .reduce((sum, delta) => ({ addedLines: sum.addedLines + delta.addedLines, removedLines: sum.removedLines + delta.removedLines }), { addedLines: 0, removedLines: 0 })
    assert.deepEqual(totals, { addedLines: 6, removedLines: 0 })
  }
})
