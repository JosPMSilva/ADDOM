import test from 'node:test'
import assert from 'node:assert/strict'

import {
  clipNativePreviewRect,
  isNativePreviewCovered,
  nativePreviewCover,
  nativePreviewStillPlacement,
  nativePreviewSamplePoints,
  nativePreviewSurfaceRect,
  nativePreviewWindowRect,
  resolveNativePreviewBox,
} from '../../src/renderer/components/chat/browser-preview-native-surface.mjs'

function rectOf(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height }
}

function element(name, rect, { id = '', tagName = 'DIV', style = {}, inside = [], attributes = {}, parts = [] } = {}) {
  const node = { name, id, tagName, style, rect, children: [] }
  node.getBoundingClientRect = () => rect
  node.getAttribute = (attribute) => attributes[attribute] ?? null
  node.querySelectorAll = () => parts
  node.contains = (other) => other === node || inside.includes(other)
  return node
}

function documentWith({ box, overlays = [], portals = [], separators = [], hit = () => box }) {
  return {
    body: { children: [element('root', rectOf(0, 0, 1600, 1000), { id: 'root', inside: [box] }), ...portals] },
    defaultView: { getComputedStyle: (node) => ({ visibility: 'visible', opacity: '1', display: 'block', ...node.style }) },
    querySelectorAll: (selector) => (selector.includes('separator') ? separators : overlays),
    elementFromPoint: (x, y) => hit(x, y),
  }
}

test('a native page box keeps the page at its own size in window pixels, zoom included', () => {
  // 1440 page pixels at 125% app zoom need 1152 CSS pixels; a wide enough pane shows it whole.
  assert.deepEqual(resolveNativePreviewBox({ width: 1440, height: 900 }, { width: 1200, height: 800 }, { zoom: 1.25 }), { width: 1152, height: 720, scale: 1 })
  // A narrower pane shows it smaller, at the scale the page is drawn with.
  const narrow = resolveNativePreviewBox({ width: 1440, height: 900 }, { width: 576, height: 800 }, { zoom: 1.25 })
  assert.equal(narrow.scale, 0.5)
  assert.deepEqual([narrow.width, narrow.height], [576, 360])
  assert.deepEqual(resolveNativePreviewBox({ width: 390, height: 844 }, { width: 600, height: 500 }), { width: 231, height: 500, scale: 500 / 844 })
  // A fitted page takes the whole stage; the page follows the box.
  assert.deepEqual(resolveNativePreviewBox({ width: 10, height: 10 }, { width: 640.6, height: 480 }, { zoom: 1.5, fit: true }), { width: 640, height: 480, scale: 1 })
  assert.deepEqual(resolveNativePreviewBox(null, { width: 640, height: 480 }), { width: 0, height: 0, scale: 1 })
})

test('a box laid out for the last pane size is clipped to its stage while the pane is resized', () => {
  assert.deepEqual(clipNativePreviewRect(rectOf(700, 80, 900, 600), rectOf(760, 60, 600, 700)), rectOf(760, 80, 600, 600))
  assert.deepEqual(clipNativePreviewRect(rectOf(0, 0, 100, 100), rectOf(300, 0, 200, 200)), rectOf(300, 0, 0, 100))
  const rect = rectOf(10, 20, 300, 200)
  assert.equal(clipNativePreviewRect(rect, undefined), rect)
})

test('the still of a covered page sits where the live page was, beside the resize handle', () => {
  // The live page starts after the 12px divider strip at the box's left edge.
  const box = rectOf(1112, 155, 888, 913)
  assert.deepEqual(nativePreviewStillPlacement({ x: 1124, y: 155, width: 876, height: 913 }, box), { left: 12, top: 0, width: 876, height: 913 })
  assert.deepEqual(nativePreviewStillPlacement({ x: 1112, y: 155, width: 888, height: 913 }, box), { left: 0, top: 0, width: 888, height: 913 })
})

test('sample points sit inside the box and a box too small for them has none', () => {
  const points = nativePreviewSamplePoints(rectOf(100, 50, 200, 100))
  assert.equal(points.length, 9)
  assert.deepEqual(points[0], { x: 106, y: 56 })
  assert.deepEqual(points[8], { x: 294, y: 144 })
  assert.deepEqual(nativePreviewSamplePoints(rectOf(0, 0, 10, 10)), [])
})

test('a menu, dialog or portal over the box covers it; one elsewhere, hidden or holding the box does not', () => {
  const rect = rectOf(800, 100, 600, 400)
  const box = element('box', rect)
  const still = element('still', rect)
  box.contains = (other) => other === box || other === still
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, hit: () => still })), false)

  const menu = element('menu', rectOf(1200, 120, 240, 200))
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, overlays: [menu] })), true)
  const sidebarMenu = element('menu', rectOf(10, 120, 240, 200))
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, overlays: [sidebarMenu] })), false)
  const fadedTooltip = element('tooltip', rectOf(900, 150, 80, 20), { style: { opacity: '0' } })
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, overlays: [fadedTooltip] })), false)
  const narrowRail = element('rail', rectOf(0, 0, 1600, 1000), { inside: [box] })
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, overlays: [narrowRail] })), false, 'a dialog that holds the preview does not cover it')

  const toast = element('toast', rectOf(1300, 450, 300, 80))
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, portals: [toast] })), true)
  const style = element('style', rectOf(0, 0, 1600, 1000), { tagName: 'STYLE' })
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, portals: [style] })), false)

  const dragLayer = element('drag', rectOf(0, 0, 1600, 1000))
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, hit: (x) => (x > 1000 ? dragLayer : box) })), true)
})

test('the React Grab dev layer over the whole window does not cover the box', () => {
  const rect = rectOf(800, 100, 600, 400)
  const box = element('box', rect)
  const grab = element('grab', rectOf(0, 0, 1600, 1000), { attributes: { 'data-react-grab': 'true' } })
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, portals: [grab], hit: () => grab })), false)
  // An app portal beside it still covers the box.
  const toast = element('toast', rectOf(1300, 450, 300, 80))
  assert.equal(isNativePreviewCovered(box, rect, documentWith({ box, portals: [grab, toast] })), true)
})

test('resize handles along the box edges stay outside the native page, so they can be dragged', () => {
  const rect = rectOf(960, 130, 760, 780)
  const box = element('box', rect)
  const paneEdge = element('pane', rectOf(960, 0, 12, 1000), { attributes: { 'aria-orientation': 'vertical' } })
  // The area divider is thin, with a wider grab zone that reaches into the box.
  const grab = element('grab', rectOf(960, 904, 760, 13))
  const areaDivider = element('areas', rectOf(960, 910, 760, 1), { attributes: { 'aria-orientation': 'horizontal' }, parts: [grab] })
  const hiddenHandle = element('narrow', rectOf(0, 0, 0, 0), { attributes: { 'aria-orientation': 'vertical' } })
  const surface = nativePreviewSurfaceRect(box, rect, documentWith({ box, separators: [paneEdge, areaDivider, hiddenHandle] }))
  assert.deepEqual([surface.left, surface.top, surface.width, surface.height], [972, 130, 748, 774])
  assert.equal(isNativePreviewCovered(box, surface, documentWith({ box, hit: (x) => (x < 972 ? paneEdge : box) })), false)
  // A handle across the middle of the box is not an edge; it is left to the overlay check.
  const middle = element('middle', rectOf(1300, 130, 4, 780), { attributes: { 'aria-orientation': 'vertical' } })
  assert.deepEqual(nativePreviewSurfaceRect(box, rect, documentWith({ box, separators: [middle] })).width, 760)
})

test('only menus, lists and tooltips count as a light cover; a dialog or plain portal does not', () => {
  const rect = rectOf(800, 100, 600, 400)
  const box = element('box', rect)
  // role: the element's own role; holds: a role found inside it (a portal holding a menu).
  const overlay = (name, { role = '', holds = '', within = '' } = {}) => {
    const node = element(name, rectOf(1200, 120, 240, 200))
    const matches = (selector, value) => Boolean(value) && selector.includes(`"${value}"`)
    node.closest = (selector) => (matches(selector, role) || matches(selector, within) ? node : null)
    node.querySelector = (selector) => (matches(selector, holds) ? {} : null)
    return node
  }
  assert.equal(nativePreviewCover(box, rect, documentWith({ box })), '')
  assert.equal(nativePreviewCover(box, rect, documentWith({ box, overlays: [overlay('menu', { role: 'menu' })] })), 'menu')
  assert.equal(nativePreviewCover(box, rect, documentWith({ box, portals: [overlay('portal', { holds: 'listbox' })] })), 'menu')
  assert.equal(nativePreviewCover(box, rect, documentWith({ box, overlays: [overlay('dialog', { role: 'dialog' })] })), 'other')
  assert.equal(nativePreviewCover(box, rect, documentWith({ box, overlays: [overlay('menu in dialog', { role: 'menu', within: 'dialog' })] })), 'other')
  assert.equal(nativePreviewCover(box, rect, documentWith({ box, portals: [overlay('toast')] })), 'other')
  // The page's own question: the page waits for it, so it stays on screen while its still is taken.
  const question = overlay('question', { role: 'alertdialog' })
  const roleOnly = question.closest
  question.closest = (selector) => (selector === '[data-browser-page-dialog]' ? question : roleOnly(selector))
  assert.equal(nativePreviewCover(box, rect, documentWith({ box, overlays: [question] })), 'menu')
  // A menu and an approval at once: the approval decides.
  assert.equal(nativePreviewCover(box, rect, documentWith({ box,
    overlays: [overlay('menu', { role: 'menu' })], portals: [overlay('approval', { holds: 'alertdialog' })] })), 'other')
})

test('a page box past the window edge clips to nothing, so a panel sliding open sends no box', () => {
  const windowRect = nativePreviewWindowRect({ innerWidth: 2560, innerHeight: 1392 })
  assert.deepEqual(windowRect, rectOf(0, 0, 2560, 1392))
  assert.equal(clipNativePreviewRect(rectOf(2560, 128, 318, 199), windowRect).width, 0)
  assert.deepEqual(clipNativePreviewRect(rectOf(2400, 128, 318, 199), windowRect), rectOf(2400, 128, 160, 199))
})
