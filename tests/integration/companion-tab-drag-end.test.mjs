import test from 'node:test'
import assert from 'node:assert/strict'
import { startCompanionTabPress } from '../../src/renderer/components/chat/companion-tab-drag.mjs'

function fakeElement(attributes = {}, box = { left: 0, width: 50 }) {
  const element = {
    attributes: { ...attributes },
    style: {},
    dataset: {},
    isConnected: true,
    scrollLeft: 0,
    captured: false,
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, top: 0, bottom: 28, height: 28 }),
    getAttribute: (name) => element.attributes[name] ?? null,
    setAttribute: (name, value) => { element.attributes[name] = value },
    removeAttribute: (name) => { delete element.attributes[name] },
    querySelectorAll: () => [],
    closest: () => null,
    remove: () => { element.removed = true },
    setPointerCapture: () => { element.captured = true },
    hasPointerCapture: () => element.captured,
    releasePointerCapture: () => { element.captured = false },
  }
  element.cloneNode = () => fakeElement()
  return element
}

function setup() {
  const listeners = new Map()
  const first = fakeElement({ 'data-companion-tab': 'a' }, { left: 0, width: 50 })
  const second = fakeElement({ 'data-companion-tab': 'b' }, { left: 54, width: 50 })
  const list = fakeElement({}, { left: 0, width: 104 })
  list.querySelectorAll = () => [first, second]
  first.closest = () => list
  const header = fakeElement({ 'data-companion-area-header': 'top' })
  const inHeader = { closest: (selector) => (selector === '[data-companion-area-header]' ? header : null) }
  const page = { hit: inHeader, floating: [] }
  globalThis.document = {
    documentElement: fakeElement(),
    body: { append: (node) => page.floating.push(node) },
    elementFromPoint: () => page.hit,
  }
  globalThis.window = {
    matchMedia: () => ({ matches: true }),
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type) => listeners.delete(type),
  }
  const calls = []
  startCompanionTabPress({
    event: { currentTarget: first, pointerId: 1, clientX: 10, clientY: 10 },
    area: 'top',
    onBegin: () => calls.push('begin'),
    onAwayChange: (away) => calls.push(`away:${away}`),
    onFinish: () => calls.push('finish'),
    onReorder: (target) => calls.push(`reorder:${target}`),
    onMoveToArea: (area, index) => calls.push(`area:${area}:${index}`),
  })
  const fire = (type, clientX, extra = {}) => listeners.get(type)?.({ type, pointerId: 1, clientX, clientY: 10, buttons: 1, ...extra })
  return { calls, fire, first, page, listeners }
}

test('a press that does not travel is a plain click', () => {
  const { calls, fire, listeners } = setup()
  fire('pointermove', 12)
  fire('pointerup', 12, { buttons: 0 })
  assert.deepEqual(calls, [])
  assert.equal(listeners.has('pointermove'), false)
})

test('a dragged tab follows the pointer and reorders once, on release', () => {
  const { calls, fire, first, page } = setup()
  fire('pointermove', 60)
  fire('pointermove', 90)
  assert.deepEqual(calls, ['begin'])
  assert.equal(first.captured, true)
  assert.equal(page.floating.length, 1)
  fire('pointerup', 90, { buttons: 0 })
  assert.deepEqual(calls, ['begin', 'finish', 'reorder:1'])
  assert.equal(page.floating[0].removed, true)
  assert.equal(first.captured, false)
})

test('Escape cancels the drag and the release changes nothing', () => {
  const { calls, fire, first, listeners } = setup()
  fire('pointermove', 90)
  listeners.get('keydown')({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
  fire('pointerup', 90, { buttons: 0 })
  assert.deepEqual(calls, ['begin', 'finish'])
  assert.equal(first.style.transform, '')
})

test('the drop zone is asked for only once the tab is clearly off its header', () => {
  const { calls, fire } = setup()
  fire('pointermove', 30, { clientY: 36 })
  assert.deepEqual(calls, ['begin'])
  fire('pointermove', 30, { clientY: 60 })
  assert.deepEqual(calls, ['begin', 'away:true'])
  fire('pointermove', 30, { clientY: 20 })
  assert.deepEqual(calls, ['begin', 'away:true', 'away:false'])
})

test('releasing away from any target leaves the order as it was', () => {
  const { calls, fire, page } = setup()
  fire('pointermove', 90)
  page.hit = { closest: () => null }
  fire('pointerup', 90, { buttons: 0 })
  assert.deepEqual(calls, ['begin', 'finish'])
})

test('releasing on the drop zone moves the tab to that area', () => {
  const { calls, fire, page } = setup()
  fire('pointermove', 30, { clientY: 300 })
  const zone = fakeElement({ 'data-companion-drop-area': 'bottom' })
  page.hit = { closest: (selector) => (selector === '[data-companion-drop-area]' ? zone : null) }
  fire('pointerup', 30, { clientY: 300, buttons: 0 })
  assert.deepEqual(calls, ['begin', 'away:true', 'finish', 'area:bottom:undefined'])
})

test('after Escape, a release the window never hears leaves no click guard behind', async () => {
  for (const signal of ['blur', 'pointerdown', 'pointercancel']) {
    const { fire, listeners } = setup()
    fire('pointermove', 90)
    listeners.get('keydown')({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
    assert.equal(listeners.has('click'), true, signal)
    listeners.get(signal)({ type: signal, pointerId: 2 })
    await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(listeners.has('click'), false, signal)
  }
})

// A pointer that is already gone cannot be captured; the drag still begins and follows the window.
test('a drag begins even when its pointer cannot be captured', () => {
  const { calls, fire, first } = setup()
  first.setPointerCapture = () => { throw Object.assign(new Error('No active pointer'), { name: 'NotFoundError' }) }
  fire('pointermove', 60)
  assert.deepEqual(calls, ['begin'])
  fire('pointerup', 90, { buttons: 0 })
  assert.deepEqual(calls, ['begin', 'finish', 'reorder:1'])
})

// The other area's tabs carry their place in the whole list; a hidden tab ("+N") is skipped over.
test('releasing on the other area\'s tabs moves the tab to that place in its list', () => {
  const { calls, fire, page } = setup()
  fire('pointermove', 30, { clientY: 300 })
  const shown = [
    Object.assign(fakeElement({ 'data-companion-tab': 'c' }, { left: 0, width: 50 }), { dataset: { companionTabIndex: '0' } }),
    Object.assign(fakeElement({ 'data-companion-tab': 'e' }, { left: 54, width: 50 }), { dataset: { companionTabIndex: '2' } }),
  ]
  const bottom = fakeElement({ 'data-companion-area-header': 'bottom' })
  bottom.querySelectorAll = () => shown
  page.hit = { closest: (selector) => (selector === '[data-companion-area-header]' ? bottom : null) }
  // Past the first shown tab's middle, before the second's: the slot before "e", list index 2.
  fire('pointerup', 40, { clientY: 300, buttons: 0 })
  assert.deepEqual(calls, ['begin', 'away:true', 'finish', 'area:bottom:2'])
})

test('a target without a named area is no drop place', () => {
  const { calls, fire, page } = setup()
  fire('pointermove', 30, { clientY: 300 })
  const unnamed = fakeElement({ 'data-companion-drop-area': '' })
  page.hit = { closest: (selector) => (selector === '[data-companion-drop-area]' ? unnamed : null) }
  fire('pointerup', 30, { clientY: 300, buttons: 0 })
  assert.deepEqual(calls, ['begin', 'away:true', 'finish'])
})
