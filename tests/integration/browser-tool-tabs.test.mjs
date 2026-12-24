import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

import {
  MAX_BROWSER_TABS,
  TAB_LIMIT_NOTICE,
  TABS_NOT_SAVED_NOTICE,
  activateSessionTab,
  addSessionTab,
  findSessionTab,
  formatSessionTabs,
  listSessionTabs,
  moveSessionTab,
  notePageSource,
  openSessionTab,
  pageSourceReceipt,
  tabIdOf,
  reuseOrOpenSessionTab,
  watchSessionTabs,
  withSessionPageNotice,
  withSessionPageSource,
} from '../../src/main/tools/browser-tool-tabs.mjs'

function fakePage(name, opener = null) {
  const page = new EventEmitter()
  page.name = name
  page.closed = false
  page.sizes = []
  page.frame = {}
  page.mainFrame = () => page.frame
  page.url = () => `https://example.com/${name}`
  page.title = async () => name
  page.opener = async () => opener
  page.isClosed = () => page.closed
  page.setViewportSize = async (size) => { page.sizes.push(size) }
  page.close = async () => {
    if (page.closed) return
    page.closed = true
    page.emit('close')
  }
  return page
}

function harness() {
  const context = new EventEmitter()
  const first = fakePage('first')
  const session = { key: 't1', page: first, viewport: { width: 390, height: 844 }, live: true, context }
  const changes = []
  const tabChanges = []
  watchSessionTabs(session, context, {
    isActive: (current) => current.live,
    onPageChanged: (current) => changes.push(current.page.name),
    onTabsChanged: () => tabChanges.push(1),
  })
  addSessionTab(session, first)
  context.newPage = async () => {
    const page = fakePage(`new${tabIdOf(session.page) + 1}`)
    context.emit('page', page)
    return page
  }
  return { session, context, first, changes, tabChanges }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))
const names = (session) => session.tabs.map((page) => page.name)

test('a page that opens a new tab adds it after itself, at the same size, and the agent and panel move to it', async () => {
  const { session, context, first, changes } = harness()
  const popup = fakePage('popup', first)
  context.emit('page', popup)
  await settle()
  assert.equal(session.page, popup)
  assert.deepEqual(popup.sizes, [{ width: 390, height: 844 }])
  assert.deepEqual(changes, ['popup'])
  assert.equal(session.pageNotice, 'The page opened tab 2; browser actions now use it.')
  assert.deepEqual(listSessionTabs(session).map(({ id, active }) => [id, active]), [[1, false], [2, true]])
})

test('a switch made while a new tab is still being sized stands; the new tab does not take over afterwards', async () => {
  const { session, context, first } = harness()
  const late = fakePage('late')
  let sized
  late.setViewportSize = () => new Promise((resolve) => { sized = resolve })
  context.emit('page', late)
  await settle()
  assert.ok(session.tabs.includes(late))
  activateSessionTab(session, first)
  sized()
  await settle()
  assert.equal(session.page, first)
})

test('new tabs from one page line up after it in the order they opened; other new tabs go last', async () => {
  const { session, context, first } = harness()
  context.emit('page', fakePage('end'))
  await settle()
  context.emit('page', fakePage('childA', first))
  await settle()
  context.emit('page', fakePage('childB', first))
  await settle()
  assert.deepEqual(names(session), ['first', 'childA', 'childB', 'end'])
})

test('closing the tab in use returns to the page that opened it, else to its neighbour', async () => {
  const { session, context, first, changes } = harness()
  const second = fakePage('second', first)
  context.emit('page', second)
  await settle()
  const third = fakePage('third', second)
  context.emit('page', third)
  await settle()
  await third.close()
  assert.equal(session.page, second)
  assert.equal(session.pageNotice, 'Tab 3 closed; browser actions now use tab 2.')

  activateSessionTab(session, first)
  const loose = fakePage('loose')
  context.emit('page', loose)
  await settle()
  // first, second, loose: closing loose (no opener) falls back to its left neighbour.
  await loose.close()
  assert.equal(session.page, second)
  assert.deepEqual(changes, ['second', 'third', 'second', 'first', 'loose', 'second'])
})

test('a tab closing in the background leaves the one in use alone; a closed session adopts nothing', async () => {
  const { session, context, first } = harness()
  const other = fakePage('other', first)
  context.emit('page', other)
  await settle()
  activateSessionTab(session, first)
  await other.close()
  assert.equal(session.page, first)
  assert.deepEqual(names(session), ['first'])

  session.live = false
  context.emit('page', fakePage('late'))
  await settle()
  assert.equal(session.page, first)
  assert.deepEqual(names(session), ['first'])
})

test('the agent\'s new tab uses an empty tab already open, and opens one only when none is', async () => {
  const { session, context, first } = harness()
  const blank = fakePage('blank')
  blank.url = () => 'about:blank'
  blank.title = async () => ''
  context.emit('page', blank)
  await settle()
  activateSessionTab(session, first)

  assert.equal(await reuseOrOpenSessionTab(session), blank)
  assert.equal(session.page, blank)
  assert.equal(session.tabs.length, 2)
  assert.equal(await reuseOrOpenSessionTab(session), blank)
  assert.equal(session.tabs.length, 2)

  blank.url = () => 'https://example.com/loaded'
  const next = await reuseOrOpenSessionTab(session)
  assert.notEqual(next, blank)
  assert.equal(session.tabs.length, 3)
})

test('a blank popup is not reused: its opener may be writing into it', async () => {
  const { session, context, first } = harness()
  const popup = fakePage('popup', first)
  popup.url = () => 'about:blank'
  popup.title = async () => ''
  context.emit('page', popup)
  await settle()
  activateSessionTab(session, first)

  assert.notEqual(await reuseOrOpenSessionTab(session), popup)
  assert.equal(session.tabs.length, 3)
})

test(`the browser keeps at most ${MAX_BROWSER_TABS} tabs: extra pages close and the agent is told`, async () => {
  const { session, context } = harness()
  for (let i = 1; i < MAX_BROWSER_TABS; i += 1) await openSessionTab(session)
  assert.equal(session.tabs.length, MAX_BROWSER_TABS)
  await assert.rejects(openSessionTab(session), { message: TAB_LIMIT_NOTICE })
  const extra = fakePage('extra', session.page)
  context.emit('page', extra)
  await settle()
  assert.equal(extra.closed, true)
  assert.equal(session.tabs.length, MAX_BROWSER_TABS)
  assert.equal(session.pageNotice, TAB_LIMIT_NOTICE)
})

test('a tab whose number cannot be saved closes: the agent and the panel are told, nothing is numbered', async () => {
  const { session, context } = harness()
  const refused = []
  session.tabHooks.onTabsNotSaved = (current) => refused.push(current.key)
  session.reserveTabIds = () => 0
  const popup = fakePage('popup', session.page)
  context.emit('page', popup)
  await settle()
  assert.equal(popup.closed, true)
  assert.deepEqual(names(session), ['first'])
  assert.equal(session.pageNotice, TABS_NOT_SAVED_NOTICE)
  assert.deepEqual(refused, ['t1'])
  // The agent's or the user's new tab fails with the same words, and its page closes.
  let opened = null
  context.newPage = async () => { opened = fakePage('blank'); return opened }
  await assert.rejects(openSessionTab(session), { code: 'browser_tabs_not_saved', message: TABS_NOT_SAVED_NOTICE })
  assert.equal(opened.closed, true)
  assert.equal(session.nextTabId, 1)
  // Once a reservation is saved, numbering carries on from the last tab handed out.
  session.reserveTabIds = (upTo) => upTo
  assert.equal(tabIdOf(await openSessionTab(session)), 2)
})

test('tabs keep their numbers, the list marks the one in use, and unknown numbers are named', async () => {
  const { session } = harness()
  const second = await openSessionTab(session)
  const third = await openSessionTab(session)
  await second.close()
  assert.equal(findSessionTab(session, 3), third)
  assert.throws(() => findSessionTab(session, 2), /There is no tab 2\. Open tabs: 1, 3\./)
  await settle()
  assert.equal(formatSessionTabs(session), [
    'Tabs (2 of at most 10; * marks the one browser actions use):',
    '  1. first - https://example.com/first',
    '* 3. new3 - https://example.com/new3',
  ].join('\n'))
})

test('a navigation in any tab updates the tab list for the panel', async () => {
  const { session, first, tabChanges } = harness()
  await settle()
  const before = tabChanges.length
  first.emit('framenavigated', {})
  assert.equal(tabChanges.length, before)
  first.emit('framenavigated', first.frame)
  assert.equal(tabChanges.length, before + 1)
  assert.equal(session.page, first)
})

test('the agent learns about a tab change once, on its next text result', () => {
  const session = { pageNotice: 'Tab 2 closed; browser actions now use tab 1.' }
  assert.deepEqual(withSessionPageNotice(session, { image: 'x' }), { image: 'x' })
  assert.equal(withSessionPageNotice(session, 'Clicked element: a'), 'Clicked element: a\nTab 2 closed; browser actions now use tab 1.')
  assert.equal(withSessionPageNotice(session, 'Page title: Next'), 'Page title: Next')
  assert.equal(withSessionPageNotice(undefined, 'ok'), 'ok')
})

test('every session watches its browser context for tabs and every action result carries the note', () => {
  const source = fs.readFileSync(path.resolve('src/main/tools/browser-tool.mjs'), 'utf8')
  assert.match(source, /watchSessionTabs\(session, context, hooks\)/)
  assert.match(source, /return withSessionPageNotice\(session, await withPdfNote\(shown, withSessionPageSource\(pageSource, result\)\)\)/)
  // The receipt is taken where an action gets its page, before it reads anything.
  assert.match(source, /notePageSource\(options\.pageSource, session\.page\)\n {2}return session/)
  assert.match(source, /canOpenPage: \(\) => canOpenSessionTab\(session\)/)
})

test('tab actions load nothing and open_file shows project files, so none of them needs approval', async () => {
  const { resolveBrowserActionApprovalContext } = await import('../../src/main/tools/browser-tool.mjs')
  for (const action of ['list_tabs', 'new_tab', 'switch_tab', 'close_tab', 'open_file']) {
    const context = await resolveBrowserActionApprovalContext({ action, ...(['switch_tab', 'close_tab', 'open_file'].includes(action) ? { tab: 1 } : {}), ...(action === 'open_file' ? { path: 'index.html' } : {}) }, { threadId: 'no-session' })
    assert.equal(context.policyDecision, 'approve', action)
    assert.equal(context.approvalClass, '', action)
  }
})

test('moving a tab changes its place only: ids, the tab in use and the agent stay as they were', async () => {
  const { session, first, tabChanges } = harness()
  await openSessionTab(session)
  const third = await openSessionTab(session)
  session.pageNotice = ''
  const before = tabChanges.length
  assert.equal(moveSessionTab(session, 3, 0), true)
  assert.deepEqual(names(session), ['new3', 'first', 'new2'])
  assert.deepEqual(listSessionTabs(session).map(({ id, active }) => [id, active]), [[3, true], [1, false], [2, false]])
  assert.equal(session.page, third)
  assert.equal(session.pageNotice, '')
  assert.equal(tabChanges.length, before + 1)
  // Past either end the tab stops there; a move to its own place changes nothing.
  assert.equal(moveSessionTab(session, 1, 99), true)
  assert.deepEqual(names(session), ['new3', 'new2', 'first'])
  assert.equal(moveSessionTab(session, 1, 2), false)
  assert.equal(tabChanges.length, before + 2)
  assert.throws(() => moveSessionTab(session, 7, 0), /There is no tab 7/)
  assert.equal(findSessionTab(session, 1), first)
})

test('closing a tab hands over at once, even when its close event comes after close() returns', async () => {
  const { closeBrowserToolTab } = await import('../../src/main/tools/browser-tool.mjs')
  const { session, first } = harness()
  const second = await openSessionTab(session)
  // Some engines settle close() first and report the closed page a moment later.
  second.close = async () => { second.closed = true; setTimeout(() => second.emit('close'), 20) }
  assert.deepEqual(await closeBrowserToolTab(session, 2, { source: 'agent' }), { closedBrowser: false })
  assert.equal(session.page, first)
  assert.deepEqual(names(session), ['first'])
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(session.page, first)
  assert.deepEqual(names(session), ['first'])
})

test('a page read names the tab and address it started on, whatever happens while it runs', async () => {
  const { session, first } = harness()
  const read = (action) => {
    const receipt = pageSourceReceipt(action)
    notePageSource(receipt, session.page)
    return receipt
  }
  await openSessionTab(session)
  let receipt = read('read_text')
  assert.equal(withSessionPageSource(receipt, 'Hello'), 'Read from tab 2: https://example.com/new2\nHello')
  const shot = withSessionPageSource(read('screenshot'), { __browserScreenshot: true, result: 'Screenshot captured.' })
  assert.equal(shot.result, 'Read from tab 2: https://example.com/new2\nScreenshot captured.')
  assert.deepEqual(shot.tab, { id: 2, url: 'https://example.com/new2' })
  // The user switches tabs, or the page opens a popup, while a slow read runs: still its tab.
  receipt = read('read_text')
  activateSessionTab(session, first)
  assert.equal(withSessionPageSource(receipt, 'A_TEXT'), 'Read from tab 2: https://example.com/new2\nA_TEXT')
  receipt = read('read_text')
  await openSessionTab(session)
  assert.equal(withSessionPageSource(receipt, 'B_TEXT'), 'Read from tab 1: https://example.com/first\nB_TEXT')
  // A read keeps the first page it was given; a later one in the same action does not move it.
  notePageSource(receipt, session.page)
  assert.equal(receipt.id, 1)
  // The tab it read moved to another address meanwhile: both addresses are named.
  receipt = read('accessibility_tree')
  session.page.url = () => 'https://example.com/elsewhere'
  assert.equal(withSessionPageSource(receipt, 'tree'),
    'Read from tab 3: https://example.com/new2 (the tab moved to https://example.com/elsewhere while it was read)\ntree')
  // Actions that read nothing carry no label; nor does a read that never got a page.
  assert.equal(pageSourceReceipt('click'), null)
  assert.equal(withSessionPageSource(null, 'Clicked element: a'), 'Clicked element: a')
  assert.equal(withSessionPageSource(pageSourceReceipt('read_text'), 'Hello'), 'Hello')
})
