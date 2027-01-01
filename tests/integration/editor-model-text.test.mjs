import test from 'node:test'
import assert from 'node:assert/strict'
import { changedTextParts, replaceModelText } from '../../src/renderer/store/editor-model-text.mjs'
import { hiddenEnds, scrollEdgeStyle, scrollLeftToShow } from '../../src/renderer/components/editor/use-scroll-edges.mjs'

const apply = (text, parts) => parts.reduceRight((value, { start, end, text: next }) => value.slice(0, start) + next + value.slice(end), text)

test('replacing only the changed lines always gives the new text', () => {
  let seed = 7
  const random = (limit) => { seed = (seed * 48271) % 2147483647; return seed % limit }
  const text = () => Array.from({ length: random(9) }, () => 'abc'[random(3)].repeat(random(3))).join('\n') + (random(2) ? '\n' : '')
  for (let run = 0; run < 3000; run += 1) {
    const before = text()
    const after = text()
    assert.equal(apply(before, changedTextParts(before, after)), after, JSON.stringify([before, after]))
  }
})

test('lines between two changes are left alone', () => {
  assert.deepEqual(changedTextParts('a\nb\nc\nd\n', 'A\nb\nc\nd\ne\n'), [
    { start: 0, end: 2, text: 'A\n' }, { start: 8, end: 8, text: 'e\n' },
  ])
})

function fakeModel(value, eol = '\n') {
  const calls = []
  return { calls, getValue: () => value, getEOL: () => eol, setValue(next) { calls.push('set'); value = next },
    pushStackElement() {}, getPositionAt: (offset) => ({ lineNumber: 1, column: offset + 1 }),
    pushEditOperations(_selections, edits) {
      calls.push('edit')
      value = apply(value, edits.map(({ range, text }) => ({ start: range.startColumn - 1, end: range.endColumn - 1, text })))
    } }
}

test('an open file is edited in place; a first load or new line endings set the whole text', () => {
  const open = fakeModel('one\r\ntwo\r\n', '\r\n')
  replaceModelText(open, 'one\r\ntwo\r\nthree\r\n')
  assert.deepEqual([open.getValue(), open.calls], ['one\r\ntwo\r\nthree\r\n', ['edit']])
  replaceModelText(open, 'one\r\ntwo\r\nthree\r\n')
  assert.deepEqual(open.calls, ['edit'], 'the same text is not written again')
  replaceModelText(open, 'one\ntwo\n')
  assert.deepEqual([open.getValue(), open.calls.at(-1)], ['one\ntwo\n', 'set'])
  const empty = fakeModel('')
  replaceModelText(empty, 'first\n')
  assert.deepEqual(empty.calls, ['set'])
})

test('the open tab scrolls into view and no further', () => {
  const strip = { scrollLeft: 100, clientWidth: 400 }
  assert.equal(scrollLeftToShow(strip, { start: 200, end: 300 }), 100, 'a tab in view stays put')
  assert.equal(scrollLeftToShow(strip, { start: 600, end: 700 }), 328)
  assert.equal(scrollLeftToShow(strip, { start: 50, end: 150 }), 22)
  assert.equal(scrollLeftToShow(strip, { start: 0, end: 90 }), 0)
})

test('a tab strip fades only where more tabs continue', () => {
  assert.deepEqual(hiddenEnds({ scrollLeft: 0, clientWidth: 100, scrollWidth: 100 }), { left: false, right: false })
  assert.equal(scrollEdgeStyle({ left: false, right: false }), undefined)
  assert.deepEqual(hiddenEnds({ scrollLeft: 40, clientWidth: 100, scrollWidth: 140 }), { left: true, right: false })
  assert.match(scrollEdgeStyle(hiddenEnds({ clientWidth: 100, scrollWidth: 140 })).maskImage, /^linear-gradient\(to right, black, .*, transparent\)$/)
})
