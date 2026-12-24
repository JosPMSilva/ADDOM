import test from 'node:test'
import assert from 'node:assert/strict'
import {
  captureReadingAnchor,
  pickReadingAnchor,
  readingAnchorKey,
  resolveReadingAnchorCorrection,
  resolveReadingAnchorElement,
} from '../../src/renderer/components/chat/chat-timeline-virtualization.mjs'

function row(id, lines) {
  const paragraphs = lines.map((innerText, i) => ({
    innerText, tagName: 'P', isConnected: true, offsetParent: {},
    getBoundingClientRect: () => ({ top: 10 + i * 40, bottom: 40 + i * 40 }),
  }))
  const block = {
    dataset: { chatTimelineBlock: id },
    getElementsByTagName: () => paragraphs,
    querySelectorAll: () => paragraphs,
    closest: (selector) => selector === '[data-chat-timeline-block]' ? block : null,
  }
  for (const paragraph of paragraphs) {
    paragraph.closest = (selector) => selector === '[data-chat-timeline-block]' ? block : paragraph
  }
  return { block, paragraphs }
}

test('a point in whitespace uses the next paragraph only when visible', () => {
  const { block, paragraphs } = row('reply', ['one', 'two'])
  const anchor = captureReadingAnchor(block, 45, 100)
  assert.equal(anchor.element, paragraphs[1])
  assert.equal(captureReadingAnchor(block, 45, 49), null)
  assert.equal(captureReadingAnchor(block, 90, 100), null)
})

test('a remounted paragraph stays in its own message, even when another message matches', () => {
  const { paragraphs } = row('reply', ['shared'])
  const anchor = captureReadingAnchor(paragraphs[0], 24, 100)
  paragraphs[0].isConnected = false
  assert.equal(resolveReadingAnchorElement(anchor, row('earlier', ['shared']).block), null)
  assert.equal(resolveReadingAnchorElement(anchor, row('reply', ['different']).block), null)
  const replacement = row('reply', ['intro', 'shared'])
  assert.equal(resolveReadingAnchorElement(anchor, replacement.block), replacement.paragraphs[1])
})

test('both occurrences of a repeated paragraph keep their own positions after redraw', () => {
  const lines = ['repeat', 'other', 'repeat']
  for (const index of [0, 2]) {
    const { paragraphs } = row('reply', lines)
    const anchor = captureReadingAnchor(paragraphs[index], 24, 160)
    paragraphs[index].isConnected = false
    const replacement = row('reply', lines)
    assert.equal(resolveReadingAnchorElement(anchor, replacement.block), replacement.paragraphs[index])
  }
})

test('the reading anchor key is the paragraph start with spacing normalized', () => {
  assert.equal(readingAnchorKey('  Keep the root\n  package.json   private. '), 'Keep the root package.json private.')
  assert.equal(readingAnchorKey('x'.repeat(200)).length, 80)
  assert.equal(readingAnchorKey(''), '')
})

test('the anchor is found only when exactly one element starts with its text', () => {
  const para = (innerText) => ({ innerText })
  const read = para('Keep the root package.json private so it is never published.')
  const key = readingAnchorKey(read.innerText)
  assert.equal(pickReadingAnchor([para('Intro'), read, para('Outro')], key), read)
  // Redrawn with different line breaks by the answer's renderer: still the same paragraph.
  const redrawn = para('Keep the root\npackage.json private so it is never published.')
  assert.equal(pickReadingAnchor([redrawn], key), redrawn)
  assert.equal(pickReadingAnchor([read, para(read.innerText)], key), null)
  assert.equal(pickReadingAnchor([para('Other text')], key), null)
  assert.equal(pickReadingAnchor([read], ''), null)
})

test('the view moves by how far the anchor moved, and not while following the end', () => {
  assert.equal(resolveReadingAnchorCorrection({ previousOffset: 120, nextOffset: 662 }), 542)
  assert.equal(resolveReadingAnchorCorrection({ previousOffset: 120, nextOffset: 80 }), -40)
  assert.equal(resolveReadingAnchorCorrection({ previousOffset: 120, nextOffset: 120.4 }), 0)
  assert.equal(resolveReadingAnchorCorrection({ previousOffset: 120, nextOffset: 662, following: true }), 0)
})

test('the reader scrolling since the anchor was taken is left alone', () => {
  // Scrolled down 300 px: the paragraph moved up 300 px by the reader's hand. Nothing to undo.
  assert.equal(resolveReadingAnchorCorrection({ previousOffset: 120, nextOffset: -180, previousScrollTop: 1000, scrollTop: 1300 }), 0)
  // Same scroll, and the row above grew 50 px: only those 50 px are undone.
  assert.equal(resolveReadingAnchorCorrection({ previousOffset: 120, nextOffset: -130, previousScrollTop: 1000, scrollTop: 1300 }), 50)
})

test('a live paragraph follows resizes above it, and ambiguous replacements are ignored', () => {
  const { paragraphs } = row('reply', ['one'])
  const anchor = captureReadingAnchor(paragraphs[0], 24, 100)
  assert.equal(resolveReadingAnchorElement(anchor, row('earlier', []).block), paragraphs[0])
  paragraphs[0].isConnected = false
  const replacement = row('reply', ['intro', 'one', 'one'])
  assert.equal(resolveReadingAnchorElement(anchor, replacement.block), null)
  replacement.paragraphs[1].offsetParent = null
  assert.equal(resolveReadingAnchorElement(anchor, replacement.block), replacement.paragraphs[2])
  assert.equal(resolveReadingAnchorElement(null, replacement.block), null)
})
