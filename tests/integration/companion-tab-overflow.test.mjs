// Side panel tabs that do not fit go behind a "+N" button; the selected tab always shows.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { OVERFLOW_BUTTON_WIDTH, TAB_GAP, visibleTabIndexes } from '../../src/renderer/components/chat/companion-tab-overflow.mjs'

test('every tab shows when the row fits them all', () => {
  assert.deepEqual(visibleTabIndexes({ widths: [80, 95, 73], available: 80 + 95 + 73 + 2 * TAB_GAP, selectedIndex: 2 }), [0, 1, 2])
})

test('tabs that do not fit leave the row, and the selected one stays', () => {
  // The screenshot case: a plan title at its minimum, Commands, and Agents selected, in 167 px.
  assert.deepEqual(visibleTabIndexes({ widths: [80, 95, 73], available: 167, selectedIndex: 2 }), [2])
  // With room for one more, the first in list order joins it.
  const wide = 73 + OVERFLOW_BUTTON_WIDTH + TAB_GAP + 80
  assert.deepEqual(visibleTabIndexes({ widths: [80, 95, 73], available: wide, selectedIndex: 2 }), [0, 2])
})

test('the others fill in list order, and the first that does not fit ends the row', () => {
  assert.deepEqual(visibleTabIndexes({ widths: [60, 60, 60, 60, 60], available: 200, selectedIndex: 4 }), [0, 4])
  assert.deepEqual(visibleTabIndexes({ widths: [60, 60, 60, 60, 60], available: 200, selectedIndex: 0 }), [0, 1])
})

test('a row narrower than the selected tab still shows the selected tab alone', () => {
  assert.deepEqual(visibleTabIndexes({ widths: [90, 90, 90], available: 60, selectedIndex: 1 }), [1])
})

test('an unknown width or no selection falls back safely', () => {
  assert.deepEqual(visibleTabIndexes({ widths: [50, 50], available: 0, selectedIndex: 1 }), [0, 1], 'not measured yet: all show')
  assert.deepEqual(visibleTabIndexes({ widths: [90, 90, 90], available: 150, selectedIndex: -1 }), [0])
  assert.deepEqual(visibleTabIndexes({ widths: [], available: 100, selectedIndex: 0 }), [])
})

test('a long label may shrink to its minimum; a panel name keeps its width', async () => {
  const { smallestTabWidth } = await import('../../src/renderer/components/chat/companion-tab-overflow.mjs')
  assert.equal(smallestTabWidth(240, 'Bosun implementation plan: M0 bootstrap'), 80)
  assert.equal(smallestTabWidth(95, 'Commands'), 95)
  assert.equal(smallestTabWidth(400, 'Commands'), 160, 'never above the tab maximum')
})

test('a drop slot among the shown tabs maps to its place in the whole list', async () => {
  const { listIndexOfShownSlot } = await import('../../src/renderer/components/chat/companion-tab-overflow.mjs')
  // Tabs 0, 1 and 4 show; 2 and 3 are behind the button.
  assert.equal(listIndexOfShownSlot([0, 1, 4], 0), 0)
  assert.equal(listIndexOfShownSlot([0, 1, 4], 2), 4, 'the slot of a shown tab is that tab\'s place')
  assert.equal(listIndexOfShownSlot([0, 1, 4], 3), 5, 'after the last shown tab')
  assert.equal(listIndexOfShownSlot([], 0), 0)
})

test('the shown row and the "+N" list split the tabs; a just-selected tab shows at once', async () => {
  const { splitShownTabs } = await import('../../src/renderer/components/chat/companion-tab-overflow.mjs')
  const views = ['a', 'b', 'c', 'd'].map((key) => ({ key }))
  assert.deepEqual(splitShownTabs(views, null, 'a'), { shownViews: views, hiddenViews: [] })
  const split = splitShownTabs(views, 'a\nb', 'd')
  assert.deepEqual(split.shownViews.map((view) => view.key), ['a', 'b', 'd'])
  assert.deepEqual(split.hiddenViews.map((view) => view.key), ['c'])
})

test('an open "+N" menu closes once every tab fits, so a later overflow does not reopen it', async () => {
  const { overflowMenuAfterFit } = await import('../../src/renderer/components/chat/companion-tab-overflow.mjs')
  const menu = { point: { x: 10, y: 20 } }
  let state = overflowMenuAfterFit(menu, 2)
  assert.equal(state, menu)
  state = overflowMenuAfterFit(state, 0)
  assert.equal(state, null)
  assert.equal(overflowMenuAfterFit(state, 3), null)
  const header = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatCompanionAreaHeader.jsx'), 'utf8')
  // The stored state is cleared, not just hidden from the menu.
  assert.match(header, /React\.useEffect\(\(\) => \{\s*setOverflowMenu\(\(menu\) => overflowMenuAfterFit\(menu, hiddenCount\)\)\s*\}, \[hiddenCount\]\)/)
  assert.match(header, /menu=\{overflowMenuAfterFit\(overflowMenu, hiddenCount\)\}/)
})
