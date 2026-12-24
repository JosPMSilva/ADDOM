import test from 'node:test'
import assert from 'node:assert/strict'
import * as capture from '../../src/main/tools/browser-capture-facts.mjs'

function fixture() {
  const rect = (x, y, width, height) => ({ left: x, top: y, right: x + width, bottom: y + height, width, height })
  const nodes = [], texts = []
  function element(text, box, style = {}, attrs = {}) {
    const node = { tagName: 'DIV', textContent: text, innerText: text, parentElement: null,
      getBoundingClientRect: () => box, getAttribute: key => attrs[key] || null,
      contains: other => node === other, style: { display: 'block', visibility: 'visible', opacity: '1', position: 'static', ...style } }
    nodes.push(node); texts.push({ nodeValue: text, parentElement: node }); return node
  }
  const price = element('€91.00 hidden offer', rect(0, 600, 600, 100))
  element('Visible product description '.repeat(300), rect(0, 10, 600, 50))
  const cookie = element('Cookie choices: reject non-essential cookies', rect(0, 400, 1000, 400), { position: 'fixed' }, { role: 'dialog', 'aria-label': 'Cookie choices' })
  element('offscreen price 5', rect(0, 900, 100, 30))
  const doc = { defaultView: { innerWidth: 1000, innerHeight: 800, getComputedStyle: el => el.style, NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1 } },
    documentElement: {}, body: {}, getElementById: () => null,
    elementFromPoint: (_x, y) => y >= 400 ? cookie : nodes[1],
    createTreeWalker: (_body, type) => { const list = type === 4 ? texts : nodes; let index = 0; return { nextNode: () => list[index++] || null } },
    createRange: () => { let node; return { setStart: n => { node = n }, setEnd: () => {},
      getClientRects: () => [node.parentElement.getBoundingClientRect()] } } }
  return { root: { ownerDocument: doc }, price }
}

test('capture diagnostics bound viewport text and report a large cookie overlay, omitting covered/offscreen text', () => {
  assert.equal(typeof capture.readCaptureViewportFacts, 'function')
  const facts = capture.readCaptureViewportFacts(fixture().root)
  assert.ok(facts.text.length <= 1800)
  assert.ok(facts.textTruncated)
  assert.doesNotMatch(facts.text, /91.00|offscreen/)
  assert.equal(facts.overlays[0].label, 'Cookie choices')
  assert.equal(facts.overlays[0].viewportPercent, 50)
  assert.equal(facts.overlayCoveragePercent, 50)
})

test('an element or region capture reports only the text inside its bounds', () => {
  const inside = capture.readCaptureViewportFacts(fixture().root, { left: 0, top: 0, right: 700, bottom: 100 })
  assert.match(inside.text, /Visible product description/)
  const below = capture.readCaptureViewportFacts(fixture().root, { left: 0, top: 100, right: 1000, bottom: 300 })
  assert.equal(below.text, '', 'text beside the captured element is not in the image')
  assert.equal(below.overlays[0].label, 'Cookie choices', 'overlay diagnostics still cover the viewport')
})

test('capture identity comes from its document and is bounded; changing diagnostics keep only stable identity', () => {
  const f = fixture(), doc = f.root.ownerDocument
  doc.location = { href: `https://example.com/${'x'.repeat(3000)}` }
  doc.title = 'Document title '.repeat(100)
  const before = capture.readCaptureViewportFacts(f.root)
  assert.equal(before.page.url.length, 2048)
  assert.equal(before.page.title.length, 240)
  assert.ok(before.page.url.endsWith('…'))
  const changed = capture.settleCaptureFacts(before, { ...before, text: 'Changed viewport text' })
  assert.equal(changed.stability, 'changed_during_capture')
  assert.deepEqual(changed.page, before.page)
  const differentPage = capture.settleCaptureFacts(before, { ...before, page: { ...before.page, title: 'New title' } })
  assert.equal(differentPage.page, undefined)
})
test('overlapping overlays count their union instead of adding the same pixels twice', () => {
  assert.equal(typeof capture.readCaptureViewportFacts, 'function')
  const f = fixture(), doc = f.root.ownerDocument
  const cookie = doc.elementFromPoint(10, 500)
  cookie.parentElement = { ...cookie, getAttribute: key => key === 'aria-label' ? 'Outer backdrop' : null }
  const facts = capture.readCaptureViewportFacts(f.root)
  assert.equal(facts.overlays.length, 2)
  assert.equal(facts.overlayCoveragePercent, 50)
})

test('text beneath a transparent ancestor is not reported as visible', () => {
  const f = fixture(), doc = f.root.ownerDocument
  const paragraph = doc.elementFromPoint(10, 10)
  paragraph.parentElement = { tagName: 'DIV', getAttribute: () => null,
    style: { display: 'block', visibility: 'visible', opacity: '0' }, parentElement: null }
  assert.doesNotMatch(capture.readCaptureViewportFacts(f.root).text, /Visible product description/)
})

function lateSiblingOverlays() {
  const f = fixture(), doc = f.root.ownerDocument
  const box = { left: 0, top: 0, right: 1000, bottom: 800 }
  const make = label => ({ tagName: 'DIV', parentElement: null, innerText: label,
    style: { display: 'block', visibility: 'visible', opacity: '1', position: 'fixed' },
    getAttribute: key => key === 'aria-label' ? label : null,
    getBoundingClientRect: () => box,
    contains(other) { for (let node = other; node; node = node.parentElement) if (node === this) return true; return false } })
  const first = make('Cookie backdrop'), second = make('Country backdrop')
  const dialog = { ...make('Country choices'), parentElement: second,
    getBoundingClientRect: () => ({ left: 400, top: 200, right: 600, bottom: 600 }) }
  // The centre belongs to a dialog in the other backdrop. Both backdrops have exposed pixels.
  doc.elementFromPoint = (x, y) => x === 500 && y >= 200 && y <= 600 ? dialog : first
  doc.elementsFromPoint = (x, y) => { const hit = doc.elementFromPoint(x, y); return hit === dialog ? [dialog, second, first] : [first] }
  const oldWalker = doc.createTreeWalker
  doc.createTreeWalker = (body, type) => {
    if (type === 4) return oldWalker(body, type)
    const filler = { ...make(''), style: { display: 'block', visibility: 'visible', opacity: '1', position: 'static' } }
    const elements = [...Array(3500).fill(filler), first, second, dialog]; let index = 0
    return { nextNode: () => elements[index++] || null }
  }
  return f
}

test('late sibling backdrops are found independently of DOM order and their shared centre', () => {
  const facts = capture.readCaptureViewportFacts(lateSiblingOverlays().root)
  assert.deepEqual(new Set(facts.overlays.map(item => item.label)), new Set(['Cookie backdrop', 'Country backdrop']))
  assert.equal(facts.overlayCoveragePercent, 100)
  assert.equal(facts.overlaySampleCoveragePercent, 100)
  const description = capture.describeCaptureFacts({ ...facts, stability: 'stable_around_capture' })
  assert.match(description, /overlay.*100%/i)
  assert.ok(description.indexOf('100%') < description.indexOf('Visible in this capture'))
})

test('a fully occluded lower sibling in the hit stack does not count as exposed', () => {
  const f = lateSiblingOverlays(), doc = f.root.ownerDocument
  const first = doc.elementsFromPoint(100, 100)[0], stack = doc.elementsFromPoint(500, 400)
  doc.elementsFromPoint = () => [first, ...stack]
  assert.deepEqual(capture.readCaptureViewportFacts(f.root).overlays.map(item => item.label), ['Cookie backdrop'])
})

test('the bounded ancestor walk reports an incomplete overlay check', () => {
  const f = fixture(), doc = f.root.ownerDocument
  const paragraph = doc.elementFromPoint(10, 10)
  let parent = null
  for (let index = 0; index < 70; index++) parent = { ...paragraph, parentElement: parent }
  paragraph.parentElement = parent
  const facts = capture.readCaptureViewportFacts(f.root)
  assert.equal(facts.scanTruncated, true)
  assert.match(capture.describeCaptureFacts({ ...facts, stability: 'stable_around_capture' }), /overlay check incomplete/i)
})

test('incomplete or unavailable overlay checks cannot say none detected', () => {
  for (const facts of [
    { stability: 'stable_around_capture', text: '', overlays: [], overlayCoveragePercent: 0, scanTruncated: true },
    { stability: 'unavailable', text: '', overlays: [] },
    { stability: 'changed_during_capture', text: '', overlays: [] },
  ]) {
    const description = capture.describeCaptureFacts(facts)
    assert.match(description, /overlay check incomplete/i)
    assert.doesNotMatch(description, /none detected|area 0%/)
  }
})

test('an ordinary static viewport reports sampled absence without an overlay warning', () => {
  const f = fixture(), doc = f.root.ownerDocument, paragraph = doc.elementFromPoint(10, 10)
  doc.elementFromPoint = () => paragraph
  const facts = capture.readCaptureViewportFacts(f.root)
  assert.deepEqual(facts.overlays, [])
  assert.equal(facts.overlaySampleCoveragePercent, 0)
  assert.equal(facts.scanTruncated, false)
  const description = capture.describeCaptureFacts({ ...facts, stability: 'stable_around_capture' })
  assert.match(description, /no large overlay found at sampled points/)
  assert.doesNotMatch(description, /content behind them|overlay check incomplete/i)
})
