import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  findTooltipAnchor,
  holdTooltipTitle,
  placeTooltip,
  releaseTooltipTitle,
  repeatsVisibleLabel,
  TOOLTIP_DESCRIPTION_ID,
  TOOLTIP_EDGE_PX,
  TOOLTIP_GAP_PX,
  TOOLTIP_OPT_OUT_SELECTOR,
} from '../../src/renderer/components/ui/app-tooltip-model.mjs'

const viewport = { width: 1600, height: 900 }
const size = { width: 120, height: 28 }

test('the tooltip sits centred below its control', () => {
  const place = placeTooltip({ anchorRect: { left: 500, right: 532, top: 40, bottom: 72, width: 32, height: 32 }, size, viewport })
  assert.equal(place.side, 'bottom')
  assert.equal(place.top, 72 + TOOLTIP_GAP_PX)
  assert.equal(place.left, 516 - 60)
})

test('a list can put the tooltips of its rows beside it, clear of the next row', () => {
  const anchorRect = { left: 14, right: 200, top: 100, bottom: 124, width: 186, height: 24 }
  const place = placeTooltip({ anchorRect, besideRect: { right: 288 }, size, viewport })
  assert.deepEqual(place, { left: 288 + TOOLTIP_GAP_PX, top: 98, side: 'right' })
  // Without room beside the list it goes under the row as usual.
  assert.equal(placeTooltip({ anchorRect, besideRect: { right: 1500 }, size, viewport }).side, 'bottom')
})

test('near the bottom edge the tooltip flips above its control', () => {
  const place = placeTooltip({ anchorRect: { left: 10, right: 42, top: 860, bottom: 892, width: 32, height: 32 }, size, viewport })
  assert.equal(place.side, 'top')
  assert.equal(place.top, 860 - TOOLTIP_GAP_PX - 28)
  // and stays inside the left edge
  assert.equal(place.left, TOOLTIP_EDGE_PX)
})

test('near the right edge the tooltip stays inside the window', () => {
  const place = placeTooltip({ anchorRect: { left: 1580, right: 1596, top: 40, bottom: 56, width: 16, height: 16 }, size, viewport })
  assert.equal(place.left, 1600 - 120 - TOOLTIP_EDGE_PX)
})

test('a wide row places the tooltip by the pointer, not under the whole row', () => {
  const anchorRect = { left: 0, right: 800, top: 100, bottom: 160, width: 800, height: 60 }
  const place = placeTooltip({ anchorRect, pointer: { x: 300, y: 120 }, size, viewport })
  assert.equal(place.left, 240)
  assert.ok(place.top > 120 && place.top < 160)
  // a keyboard focus has no pointer and uses the control itself
  const focused = placeTooltip({ anchorRect, pointer: null, size, viewport })
  assert.equal(focused.top, 160 + TOOLTIP_GAP_PX)
})

function fakeElement(attrs, { optOut = false, parent = null } = {}) {
  const el = {
    attrs,
    parentElement: parent,
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    closest(selector) {
      if (selector === TOOLTIP_OPT_OUT_SELECTOR) return optOut ? el : null
      let node = el
      while (node) {
        if ('title' in node.attrs || 'data-addom-title' in node.attrs) return node
        node = node.parentElement
      }
      return null
    },
  }
  return el
}

test('the tooltip reads the nearest title, skips empty ones and opted-out areas', () => {
  const button = fakeElement({ title: 'Settings' })
  const icon = fakeElement({}, { parent: button })
  assert.equal(findTooltipAnchor(icon), button)
  // a held title still counts while its control is hovered
  assert.equal(findTooltipAnchor(fakeElement({ 'data-addom-title': 'Chat' })) !== null, true)
  assert.equal(findTooltipAnchor(fakeElement({ title: '  ' })), null)
  assert.equal(findTooltipAnchor(fakeElement({ title: 'Go to line' }, { optOut: true })), null)
  assert.equal(findTooltipAnchor(null), null)
})

test('one layer at the app root replaces native title boxes and gives the title back', () => {
  const app = fs.readFileSync('src/renderer/App.jsx', 'utf8')
  assert.match(app, /import AppTooltipLayer from '\.\/components\/ui\/AppTooltipLayer\.jsx'/)
  assert.match(app, /<AppTooltipLayer \/>/)
  const layer = fs.readFileSync('src/renderer/components/ui/AppTooltipLayer.jsx', 'utf8')
  assert.match(layer, /holdTooltipTitle\(el, description\)/)
  assert.match(layer, /description\.id = TOOLTIP_DESCRIPTION_ID/)
  assert.match(layer, /max-w-\[min\(20rem,calc\(100vw-16px\)\)\]/)
  assert.match(layer, /rounded-full/)
  // A control can ask for a copy button in its bubble; only that bubble takes clicks.
  assert.match(layer, /copy: el\.getAttribute\('data-tooltip-copy'\)/)
  assert.match(layer, /tip\.copy \? 'pointer-events-auto[^']*' : 'pointer-events-none'/)
  assert.match(layer, /if \(active\?\.el\?\.getAttribute\('data-tooltip-copy'\) && insideBubble\(event\.clientX, event\.clientY\)\) return/)
  assert.match(TOOLTIP_OPT_OUT_SELECTOR, /monaco-editor/)
})

function attrElement(attrs = {}, textContent = '', tagName = 'BUTTON') {
  const map = new Map(Object.entries(attrs))
  return {
    tagName,
    textContent,
    getAttribute: (name) => (map.has(name) ? map.get(name) : null),
    setAttribute: (name, value) => { map.set(name, String(value)) },
    removeAttribute: (name) => { map.delete(name) },
    attrs: () => Object.fromEntries(map),
  }
}

test('a held control keeps its title as a description and gets it back on release', () => {
  // The image zoom button reads "100%"; its title says what it does.
  const zoom = attrElement({ title: 'Fit to pane', 'aria-describedby': 'zoom-hint' }, '100%')
  const description = { textContent: '' }
  assert.equal(holdTooltipTitle(zoom, description), 'Fit to pane')
  assert.equal(zoom.getAttribute('title'), null, 'the native box must not open')
  assert.equal(zoom.getAttribute('aria-describedby'), `zoom-hint ${TOOLTIP_DESCRIPTION_ID}`)
  assert.equal(description.textContent, 'Fit to pane')
  holdTooltipTitle(zoom, description)
  assert.equal(zoom.getAttribute('aria-describedby'), `zoom-hint ${TOOLTIP_DESCRIPTION_ID}`, 'holding twice adds it once')
  releaseTooltipTitle(zoom)
  assert.deepEqual(zoom.attrs(), { title: 'Fit to pane', 'aria-describedby': 'zoom-hint' })
})

test('a title equal to the name is not repeated, and a title-only control keeps its name', () => {
  const close = attrElement({ title: 'Close panel', 'aria-label': 'Close panel' })
  holdTooltipTitle(close, { textContent: '' })
  assert.equal(close.getAttribute('aria-describedby'), null)
  releaseTooltipTitle(close)
  assert.deepEqual(close.attrs(), { title: 'Close panel', 'aria-label': 'Close panel' })

  const iconOnly = attrElement({ title: 'Settings' })
  holdTooltipTitle(iconOnly, { textContent: '' })
  assert.equal(iconOnly.getAttribute('aria-label'), 'Settings')
  assert.equal(iconOnly.getAttribute('aria-describedby'), null)
  releaseTooltipTitle(iconOnly)
  assert.deepEqual(iconOnly.attrs(), { title: 'Settings' })
})

test('an icon glyph hidden from assistive tech does not count as the control name', () => {
  const glyph = { nodeType: 1, getAttribute: (name) => (name === 'aria-hidden' ? 'true' : null), childNodes: [{ nodeType: 3, textContent: '⋮' }] }
  const iconButton = attrElement({ title: 'Open terminal actions' })
  iconButton.childNodes = [glyph]
  holdTooltipTitle(iconButton, { textContent: '' })
  assert.equal(iconButton.getAttribute('aria-label'), 'Open terminal actions')

  const labelled = attrElement({ title: 'Zoom to fit the pane' })
  labelled.childNodes = [glyph, { nodeType: 1, getAttribute: () => null, childNodes: [{ nodeType: 3, textContent: 'Fit' }] }]
  holdTooltipTitle(labelled, { textContent: '' })
  assert.equal(labelled.getAttribute('aria-label'), null, 'visible text names it')
  assert.equal(labelled.getAttribute('aria-describedby'), TOOLTIP_DESCRIPTION_ID)
})

test('a field keeps its own label, a stated description stays, and app updates survive release', () => {
  // A field is named by its label element or placeholder, so the title only describes it.
  const field = attrElement({ title: 'Model id as the provider lists it', placeholder: 'Custom model ID' }, '', 'INPUT')
  holdTooltipTitle(field, { textContent: '' })
  assert.equal(field.getAttribute('aria-label'), null)
  assert.equal(field.getAttribute('aria-describedby'), TOOLTIP_DESCRIPTION_ID)

  const option = attrElement({ title: 'GPT\n200k context', 'aria-description': '200k context' }, 'GPT')
  holdTooltipTitle(option, { textContent: '' })
  assert.equal(option.getAttribute('aria-describedby'), null, 'its own description is not doubled')

  // The app changes the description while the control is held: only the layer's id goes.
  const zoom = attrElement({ title: 'Fit to pane' }, '100%')
  holdTooltipTitle(zoom, { textContent: '' })
  zoom.setAttribute('aria-describedby', `zoom-error ${TOOLTIP_DESCRIPTION_ID}`)
  releaseTooltipTitle(zoom)
  assert.equal(zoom.getAttribute('aria-describedby'), 'zoom-error')

  const iconOnly = attrElement({ title: 'Settings' })
  holdTooltipTitle(iconOnly, { textContent: '' })
  iconOnly.setAttribute('aria-label', 'Settings, 2 updates')
  releaseTooltipTitle(iconOnly)
  assert.equal(iconOnly.getAttribute('aria-label'), 'Settings, 2 updates')
})

// A bubble can sit over the next rows of a list. It lets clicks through and stays open while the
// pointer is inside its box.
test('the bubble can be hovered and closed with Escape, and clicks pass through it (WCAG 2.2 SC 1.4.13)', () => {
  const layer = fs.readFileSync('src/renderer/components/ui/AppTooltipLayer.jsx', 'utf8')
  // Only a bubble with a copy button takes clicks; every other one lets them through.
  assert.match(layer, /tip\.copy \? 'pointer-events-auto[^']*' : 'pointer-events-none'/)
  assert.match(layer, /if \(insideBubble\(event\.clientX, event\.clientY\)\) \{\s+clearGrace\(\)/)
  assert.match(layer, /else if \(event\.pointerType !== 'touch'\) track\(event\)/)
  assert.match(layer, /window\.setTimeout\(drop, TOOLTIP_HOVER_GRACE_MS\)/)
  assert.match(layer, /event\.key === 'Escape'/)
})

test('a tooltip that only repeats a label shown in full stays closed; a cut label keeps it', () => {
  const node = (text, scrollWidth = 40, clientWidth = 40, children = []) => ({
    innerText: text, scrollWidth, clientWidth, offsetWidth: clientWidth, offsetHeight: 20,
    scrollHeight: 20, clientHeight: 20, querySelectorAll: () => children,
  })
  assert.equal(repeatsVisibleLabel(node('Max'), 'Max'), true)
  assert.equal(repeatsVisibleLabel(node(' Extra\n High '), 'Extra High'), true)
  assert.equal(repeatsVisibleLabel(node('GPT-5.6\n(3)'), 'GPT-5.6'), true)
  assert.equal(repeatsVisibleLabel(node('Max'), 'Maximum reasoning effort'), false)
  // A row whose title span is cut short by its box keeps the full text in the tooltip.
  const cut = { scrollWidth: 400, clientWidth: 240 }
  assert.equal(repeatsVisibleLabel(node('I will be away until you finish', 280, 280, [cut]), 'I will be away until you finish'), false)
  assert.equal(repeatsVisibleLabel(node(''), 'Settings'), false)
  // A caption clamped to two lines is cut down, not across.
  const clamped = { ...node('A long caption'), scrollHeight: 60, clientHeight: 32 }
  const clampStyle = (n) => ({ webkitLineClamp: n === clamped ? '2' : 'none' })
  assert.equal(repeatsVisibleLabel(clamped, 'A long caption', clampStyle), false)
  // A tight line height that overflows by a few pixels, with no clamp, hides nothing.
  assert.equal(repeatsVisibleLabel({ ...node('Max'), scrollHeight: 24, clientHeight: 20 }, 'Max', () => ({ webkitLineClamp: 'none' })), true)
  // A title that only matches screen-reader text is not shown on screen, so it still opens.
  const srOnly = { innerText: 'Read only. Agents may read files', scrollWidth: 1, clientWidth: 1, offsetWidth: 1, offsetHeight: 1,
    scrollHeight: 1, clientHeight: 1, querySelectorAll: () => [] }
  assert.equal(repeatsVisibleLabel(node(' · Read only Read only. Agents may read files', 120, 120, [srOnly]), 'Read only. Agents may read files'), false)
  // An inline span has a client box of 0 but is seen: its text still counts as the visible label.
  const inline = { innerText: 'Max', scrollWidth: 0, clientWidth: 0, offsetWidth: 24, offsetHeight: 16, scrollHeight: 0, clientHeight: 0, querySelectorAll: () => [] }
  assert.equal(repeatsVisibleLabel(node('Max', 40, 40, [inline]), 'Max'), true)
})

test('a slow list row waits for the pointer to rest, even right after another tooltip', async () => {
  const { tooltipShowDelay, TOOLTIP_SHOW_DELAY_MS, TOOLTIP_SLOW_DELAY_MS, TOOLTIP_SLOW_ATTR } = await import('../../src/renderer/components/ui/app-tooltip-model.mjs')
  const row = { hasAttribute: (name) => name === TOOLTIP_SLOW_ATTR }
  const button = { hasAttribute: () => false }
  assert.equal(tooltipShowDelay(row), TOOLTIP_SLOW_DELAY_MS)
  assert.equal(tooltipShowDelay(row, { warm: true }), TOOLTIP_SLOW_DELAY_MS)
  assert.equal(tooltipShowDelay(row, { viaFocus: true }), TOOLTIP_SHOW_DELAY_MS)
  assert.equal(tooltipShowDelay(button, { warm: true }), 0)
})
