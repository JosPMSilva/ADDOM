import test from 'node:test'
import assert from 'node:assert/strict'

import {
  CHAT_COMPANION_AGENTS,
  CHAT_COMPANION_AREA_BOTTOM,
  CHAT_COMPANION_AREA_TOP,
  CHAT_COMPANION_GIT,
  clampChatCompanionSplitRatio,
  closeChatCompanionView,
  createDocumentCompanionView,
  filterChatCompanionViewsForThread,
  hideChatCompanionDock,
  isChatCompanionDockSplit,
  isChatCompanionViewVisible,
  moveChatCompanionView,
  moveChatCompanionViewToArea,
  openChatCompanionView,
  resolveChatCompanionAreaResizeBounds,
  resolveChatCompanionTopAreaHeight,
  showChatCompanionDock,
  switchChatCompanionThread,
} from '../../src/renderer/components/chat/chat-companion-state.mjs'

const GIT = { key: CHAT_COMPANION_GIT, type: CHAT_COMPANION_GIT, label: 'Git' }
const AGENTS = { key: CHAT_COMPANION_AGENTS, type: CHAT_COMPANION_AGENTS, label: 'Agents' }
const DOC = createDocumentCompanionView({ projectId: 'project_1', filePath: 'docs/guide.md' })
const PLAN = createDocumentCompanionView({
  sourceKind: 'managed_plan',
  projectRoot: 'C:/workspace/project',
  threadId: 'thread_1',
  planId: 'plan_1',
})

const layout = (state) => state.views.map((view) => `${view.area}:${view.key}`)

function openAll(...views) {
  return views.reduce((state, view) => openChatCompanionView(state, view), {})
}

test('a panel with one area keeps every tab on top', () => {
  const state = openAll(GIT, AGENTS, DOC)
  assert.deepEqual(layout(state), [`top:${GIT.key}`, `top:${AGENTS.key}`, `top:${DOC.key}`])
  assert.equal(state.activeKey, DOC.key)
  assert.deepEqual(state.areaKeys, { top: DOC.key, bottom: '' })
  assert.equal(isChatCompanionDockSplit(state), false)
})

test('moving a tab below splits the panel and keeps a view on top', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, AGENTS, DOC), DOC.key, CHAT_COMPANION_AREA_BOTTOM)
  assert.deepEqual(layout(split), [`top:${GIT.key}`, `top:${AGENTS.key}`, `bottom:${DOC.key}`])
  assert.equal(split.activeKey, DOC.key, 'focus follows the moved tab')
  assert.deepEqual(split.areaKeys, { top: AGENTS.key, bottom: DOC.key })
  assert.equal(isChatCompanionDockSplit(split), true)
  assert.equal(isChatCompanionViewVisible(split, AGENTS.key), true)
  assert.equal(isChatCompanionViewVisible(split, DOC.key), true)
  assert.equal(isChatCompanionViewVisible(split, GIT.key), false)
})

test('a lone view cannot split the panel, and emptying the top area folds the panel back', () => {
  const lone = openAll(GIT)
  assert.deepEqual(layout(moveChatCompanionViewToArea(lone, GIT.key, CHAT_COMPANION_AREA_BOTTOM)), [`top:${GIT.key}`])

  const split = moveChatCompanionViewToArea(openAll(GIT, DOC), DOC.key, CHAT_COMPANION_AREA_BOTTOM)
  const folded = moveChatCompanionViewToArea(split, GIT.key, CHAT_COMPANION_AREA_BOTTOM)
  assert.deepEqual(layout(folded), [`top:${DOC.key}`, `top:${GIT.key}`])
  assert.equal(folded.activeKey, GIT.key)
  assert.equal(isChatCompanionDockSplit(folded), false)
})

test('moving a tab to the other area places it at the requested index', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, AGENTS, DOC), DOC.key, CHAT_COMPANION_AREA_BOTTOM)
  const moved = moveChatCompanionViewToArea(split, GIT.key, CHAT_COMPANION_AREA_BOTTOM, 0)
  assert.deepEqual(layout(moved), [`top:${AGENTS.key}`, `bottom:${GIT.key}`, `bottom:${DOC.key}`])
  assert.deepEqual(moved.areaKeys, { top: AGENTS.key, bottom: GIT.key })
  const reordered = moveChatCompanionView(moved, DOC.key, 0)
  assert.deepEqual(layout(reordered), [`top:${AGENTS.key}`, `bottom:${DOC.key}`, `bottom:${GIT.key}`], 'indexes count the tab’s own area')
})

test('a new view opens in the focused area', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, DOC), DOC.key, CHAT_COMPANION_AREA_BOTTOM)
  const opened = openChatCompanionView(split, AGENTS)
  assert.deepEqual(layout(opened), [`top:${GIT.key}`, `bottom:${DOC.key}`, `bottom:${AGENTS.key}`])
  assert.deepEqual(opened.areaKeys, { top: GIT.key, bottom: AGENTS.key })
  const reopened = openChatCompanionView(opened, GIT)
  assert.equal(reopened.activeKey, GIT.key, 'an open view is shown where it already is')
  assert.deepEqual(layout(reopened), layout(opened))
})

test('closing keeps the other area and folds the panel when an area empties', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, AGENTS, DOC), DOC.key, CHAT_COMPANION_AREA_BOTTOM)
  const closedTop = closeChatCompanionView(split, AGENTS.key)
  assert.deepEqual(layout(closedTop), [`top:${GIT.key}`, `bottom:${DOC.key}`])
  assert.equal(closedTop.activeKey, DOC.key, 'closing a view without focus keeps the focus')

  const closedBottom = closeChatCompanionView(split, DOC.key)
  assert.deepEqual(layout(closedBottom), [`top:${GIT.key}`, `top:${AGENTS.key}`])
  assert.equal(closedBottom.activeKey, AGENTS.key, 'focus moves to the remaining area')
  assert.equal(isChatCompanionDockSplit(closedBottom), false)
})

test('hiding the panel keeps every tab and the split, and showing brings them back as they were', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, AGENTS, DOC), DOC.key, CHAT_COMPANION_AREA_BOTTOM)
  const hidden = hideChatCompanionDock(split)
  assert.equal(hidden.activeKey, '')
  assert.deepEqual(layout(hidden), layout(split))
  assert.deepEqual(hidden.areaKeys, split.areaKeys)
  assert.equal(isChatCompanionViewVisible(hidden, DOC.key), false)
  assert.deepEqual(hideChatCompanionDock(hidden), hidden, 'hiding a hidden panel changes nothing')

  const shown = showChatCompanionDock(hidden, DOC.key)
  assert.equal(shown.activeKey, DOC.key, 'focus returns to the tab it was on')
  assert.deepEqual(layout(shown), layout(split))
  assert.deepEqual(shown.areaKeys, split.areaKeys)
  assert.equal(showChatCompanionDock(hidden, 'gone').activeKey, AGENTS.key, 'a closed focus falls back to the top area')
  assert.deepEqual(showChatCompanionDock(shown, GIT.key), shown, 'showing a shown panel changes nothing')
  assert.equal(showChatCompanionDock({}, GIT.key).activeKey, '', 'no tabs, nothing to show')
})

test('a thread left with its panel hidden comes back hidden, with its split ready to show', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, PLAN), PLAN.key, CHAT_COMPANION_AREA_BOTTOM)
  const away = switchChatCompanionThread(hideChatCompanionDock(split), { from: 'thread_1', to: 'thread_2' })
  assert.deepEqual(layout(away.dock), [`top:${GIT.key}`])
  const back = switchChatCompanionThread(away.dock, { from: 'thread_2', to: 'thread_1', parked: away.parked })
  assert.equal(back.dock.activeKey, '')
  const shown = showChatCompanionDock(back.dock, PLAN.key)
  assert.deepEqual(layout(shown), [`top:${GIT.key}`, `bottom:${PLAN.key}`])
  assert.deepEqual(shown.areaKeys, { top: GIT.key, bottom: PLAN.key })
})

test('thread switching folds the panel when the bottom area loses its only view', () => {
  const split = moveChatCompanionViewToArea(openAll(GIT, PLAN), PLAN.key, CHAT_COMPANION_AREA_BOTTOM)
  const otherThread = filterChatCompanionViewsForThread({ ...split, activeKey: GIT.key }, 'thread_2')
  assert.deepEqual(layout(otherThread), [`top:${GIT.key}`])
  assert.equal(otherThread.activeKey, GIT.key)
  assert.deepEqual(otherThread.areaKeys, { top: GIT.key, bottom: '' })
})

test('the divider ratio is bounded and a page-shaped view sizes the top area', () => {
  assert.equal(clampChatCompanionSplitRatio(null), null)
  assert.equal(clampChatCompanionSplitRatio(''), null)
  assert.equal(clampChatCompanionSplitRatio('x'), null)
  assert.equal(clampChatCompanionSplitRatio('0.4'), 0.4)
  assert.equal(clampChatCompanionSplitRatio(0.01), 0.15)
  assert.equal(clampChatCompanionSplitRatio(3), 0.85)

  assert.equal(resolveChatCompanionTopAreaHeight({ availableHeight: 800, width: 500 }), 400)
  assert.equal(resolveChatCompanionTopAreaHeight({ availableHeight: 800, width: 500, ratio: 0.25 }), 200)
  // A 1440x900 page at 480px wide is 300px tall, plus the view's own 40px toolbar.
  assert.equal(resolveChatCompanionTopAreaHeight({
    availableHeight: 800,
    width: 480,
    fit: { aspectRatio: 1440 / 900, chromeHeight: 40 },
  }), 340)
  // A tall page leaves the view below room to work in, unless the divider says otherwise.
  assert.equal(resolveChatCompanionTopAreaHeight({
    availableHeight: 800,
    width: 480,
    fit: { aspectRatio: 390 / 844 },
  }), 480)
  assert.equal(resolveChatCompanionTopAreaHeight({
    availableHeight: 800,
    width: 480,
    ratio: 0.8,
    fit: { aspectRatio: 390 / 844 },
  }), 640)
  assert.equal(resolveChatCompanionTopAreaHeight({ availableHeight: 0, width: 480 }), 0)
})

test('divider preview endpoints respect the persisted ratio bounds', () => {
  for (const availableHeight of [200, 201, 800, 1000, 1001, 1600, 1601]) {
    const { minimum, maximum } = resolveChatCompanionAreaResizeBounds(availableHeight)
    for (const endpoint of [minimum, maximum]) {
      const ratio = clampChatCompanionSplitRatio(endpoint / availableHeight)
      const committedHeight = resolveChatCompanionTopAreaHeight({ availableHeight, ratio })
      assert.ok(Math.abs(committedHeight - endpoint) <= 1, 'only integer-pixel/ratio rounding may change an endpoint')
    }
  }
  assert.deepEqual(resolveChatCompanionAreaResizeBounds(1000), { minimum: 150, maximum: 850 })
})

test("a thread's browser pages move between areas together", async () => {
  const { createPreviewCompanionView } = await import('../../src/renderer/components/chat/chat-companion-state.mjs')
  const first = createPreviewCompanionView({ threadId: 'thread_1', tabId: 1 })
  const second = createPreviewCompanionView({ threadId: 'thread_1', tabId: 2 })
  const state = openAll(GIT, first, second)
  const pagesArea = (dock) => dock.views.filter((view) => view.tabId).map((view) => view.area)
  const top = moveChatCompanionViewToArea(state, second.key, CHAT_COMPANION_AREA_TOP)
  const moved = moveChatCompanionViewToArea(top, second.key, top.views.find((view) => view.key === second.key).area === CHAT_COMPANION_AREA_TOP ? CHAT_COMPANION_AREA_BOTTOM : CHAT_COMPANION_AREA_TOP)
  const areas = pagesArea(moved)
  assert.equal(areas.length, 2)
  assert.equal(new Set(areas).size, 1, `pages share one area: ${layout(moved)}`)
  assert.equal(moved.activeKey, second.key)
})
