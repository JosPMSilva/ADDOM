import test from 'node:test'
import assert from 'node:assert/strict'
import { findInlineClippingAncestor, resolveMenuInlineFit, resolveMenuInlineShift } from '../../src/renderer/components/chat/menu-inline-fit.mjs'

test('a composer menu past the chat column\'s right edge moves left to fit inside it', () => {
  // Chat column 450..1110 beside the preview; model menu opened at the trigger (815) is 320 wide.
  assert.equal(resolveMenuInlineShift({ left: 815, right: 1135 }, { left: 450, right: 1110 }), -33)
})

test('a composer menu past the left edge moves right, and one that fits stays put', () => {
  assert.equal(resolveMenuInlineShift({ left: 420, right: 740 }, { left: 450, right: 1110 }), 38)
  assert.equal(resolveMenuInlineShift({ left: 600, right: 920 }, { left: 450, right: 1110 }), 0)
})

test('a menu wider than its column keeps its left edge in view', () => {
  assert.equal(resolveMenuInlineShift({ left: 500, right: 900 }, { left: 450, right: 700 }), -42)
})

test('the clipping column is the nearest ancestor that hides or scrolls sideways', () => {
  const column = { parentElement: null, style: 'hidden' }
  const row = { parentElement: column, style: 'visible' }
  const menu = { parentElement: row }
  const view = { getComputedStyle: (node) => ({ overflowX: node.style }) }
  assert.equal(findInlineClippingAncestor(menu, view), column)
  assert.equal(findInlineClippingAncestor({ parentElement: row }, { getComputedStyle: () => ({ overflowX: 'visible' }) }), null)
})

test('menus shrink to a narrow clipping column before their position is fitted', () => {
  assert.deepEqual(resolveMenuInlineFit({ left: 600, right: 920 }, { left: 450, right: 700 }), { shift: -142, maxWidth: 234 })
  assert.deepEqual(resolveMenuInlineFit({ left: 420, right: 740 }, { left: 450, right: 700 }), { shift: 38, maxWidth: 234 })
})

test('a left-aligned context panel follows the chat edge at wide and narrow pane sizes', () => {
  const menu = { left: 412, right: 600 }
  assert.deepEqual(resolveMenuInlineFit(menu, { left: 460, right: 1497 }, 8, 'left'), { shift: 56, maxWidth: 1021 })
  assert.deepEqual(resolveMenuInlineFit({ left: 510, right: 698 }, { left: 460, right: 1497 }, 8, 'left'), { shift: -42, maxWidth: 1021 })
  assert.deepEqual(resolveMenuInlineFit(menu, { left: 460, right: 620 }, 8, 'left'), { shift: 56, maxWidth: 144 })
  assert.deepEqual(resolveMenuInlineFit(menu, { left: 0, right: 900 }, 8, 'left'), { shift: -404, maxWidth: 884 })
})
