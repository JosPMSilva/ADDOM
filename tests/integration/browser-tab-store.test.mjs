import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { createBrowserTabStore } from '../../src/main/tools/browser-tab-store.mjs'
import {
  addSessionTab,
  formatSessionTabs,
  listSessionTabs,
  moveSessionTab,
  pendingTabOf,
  reserveTabIds,
  restoreSessionTabs,
  snapshotSessionTabs,
  tabIdOf,
  watchSessionTabs,
} from '../../src/main/tools/browser-tool-tabs.mjs'
import { browserFileAddress, closeBrowserFileServer, grantBrowserFiles, revokeBrowserFiles } from '../../src/main/tools/browser-file-server.mjs'
import { describeSavedAddress } from '../../src/main/tools/browser-tool.mjs'

function fakePage(url = 'about:blank', title = '') {
  const page = new EventEmitter()
  page.address = url
  page.closed = false
  page.frame = {}
  page.mainFrame = () => page.frame
  page.url = () => page.address
  page.title = async () => title
  page.opener = async () => null
  page.isClosed = () => page.closed
  page.setViewportSize = async () => {}
  page.close = async () => { page.closed = true; page.emit('close') }
  return page
}

function session(key) {
  const context = new EventEmitter()
  const first = fakePage()
  const current = { key, page: first, context, live: true }
  watchSessionTabs(current, context, { isActive: (s) => s.live })
  addSessionTab(current, first)
  return current
}

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tabs-')), 'browser-tabs.json')
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test.after(() => closeBrowserFileServer())

// The next tab file write fails the way a full or locked disk does, once.
function failNextWrite(t) {
  const rename = fs.renameSync
  fs.renameSync = () => {
    fs.renameSync = rename
    throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' })
  }
  t.after(() => { fs.renameSync = rename })
}

const onDisk = (file, key) => JSON.parse(fs.readFileSync(file, 'utf8')).threads[key]

test('after a restart a thread gets its tabs back: same ids, order and tab in use, none loaded', async () => {
  const file = tempFile()
  const before = session('t1')
  const pages = [fakePage('https://one.test/', 'One'), fakePage('https://two.test/', 'Two'), fakePage('https://three.test/', 'Three')]
  for (const page of pages) addSessionTab(before, page)
  await settle()
  await pages[0].close()
  moveSessionTab(before, 4, 0)
  before.page = pages[1]
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  await store.set('t1', snapshotSessionTabs(before))
  await store.flush()

  // A new app run: a new store over the same file and a new session.
  const after = session('t1')
  const opened = []
  const restored = await restoreSessionTabs(after, await createBrowserTabStore({ file }).get('t1'), {
    firstPage: after.page,
    newPage: async () => {
      const page = fakePage()
      opened.push(page)
      after.context.emit('page', page)
      await new Promise((resolve) => setTimeout(resolve, 5))
      return page
    },
  })
  assert.equal(restored, true)
  assert.deepEqual(listSessionTabs(after).map(({ id, active, url, loaded }) => [id, active, url, loaded]),
    listSessionTabs(before).map(({ id, active, url }) => [id, active, url, false]))
  assert.deepEqual(listSessionTabs(after).map(({ id }) => id), [4, 1, 3])
  assert.equal(after.nextTabId, 4)
  assert.equal(opened.every((page) => page.url() === 'about:blank'), true, 'nothing loads until the tab is shown')
  assert.match(formatSessionTabs(after), /\* 3\. Two - https:\/\/two\.test\/ \(restored, not loaded yet\)/)
  // A restored tab that loads a page becomes an ordinary tab.
  const active = after.page
  active.address = 'https://two.test/'
  active.emit('framenavigated', active.frame)
  assert.equal(pendingTabOf(active), null)
})

test('a half-written tab file falls back to the last good copy, and an unreadable one to no tabs', async () => {
  const file = tempFile()
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  await store.set('t1', { nextTabId: 2, activeId: 2, tabs: [{ id: 2, title: 'A', url: 'https://a.test/' }] })
  await store.flush()
  await store.set('t1', { nextTabId: 3, activeId: 3, tabs: [{ id: 3, title: 'B', url: 'https://b.test/' }] })
  await store.flush()
  // A crash mid-write leaves a side file; a torn tab file is not JSON.
  fs.writeFileSync(`${file}.tmp`, '{"version":1,"thr')
  fs.writeFileSync(file, '{"version":1,"threads":{"t1":{"tabs":[{"id":3,')
  assert.equal((await createBrowserTabStore({ file }).get('t1')).tabs[0].url, 'https://a.test/')
  fs.writeFileSync(`${file}.bak`, 'not json')
  assert.equal(await createBrowserTabStore({ file }).get('t1'), null)
  // Junk inside a readable file is dropped tab by tab.
  fs.writeFileSync(file, JSON.stringify({ version: 1, threads: { t1: { activeId: 9, tabs: [{ id: 'x' }, { id: 5, url: 'javascript:alert(1)' }, { id: 5, url: 'https://dup.test/' }] } } }))
  assert.deepEqual(await createBrowserTabStore({ file }).get('t1'), { nextTabId: 5, activeId: 5, tabs: [{ id: 5, title: '', url: '' }] })
})

test('a file tab is saved as its file, never its secret address, and ended addresses are left out', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tabs-project-'))
  fs.mkdirSync(path.join(root, 'mock'))
  fs.writeFileSync(path.join(root, 'mock', 'index.html'), '<title>Home</title>')
  const grant = await grantBrowserFiles('t2', root)
  const address = browserFileAddress(grant, 'mock/index.html')
  const current = session('t2')
  addSessionTab(current, fakePage(address, 'Home'))
  const ended = await grantBrowserFiles('t2-old', root)
  revokeBrowserFiles('t2-old')
  addSessionTab(current, fakePage(browserFileAddress(ended, 'mock/index.html'), 'Gone'))
  addSessionTab(current, fakePage('http://localhost:5173/', 'Dev'))
  await settle()
  const file = tempFile()
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  await store.set('t2', snapshotSessionTabs(current, describeSavedAddress))
  await store.flush()
  const text = fs.readFileSync(file, 'utf8')
  assert.equal(text.includes(grant.token), false)
  assert.equal(text.includes(ended.token), false)
  assert.equal(text.includes(String(new URL(grant.origin).port)), false)
  const saved = await createBrowserTabStore({ file }).get('t2')
  assert.deepEqual(saved.tabs.slice(1).map(({ id, url, file: f }) => [id, url, f]), [
    [2, undefined, { root: path.resolve(root), path: 'mock/index.html', single: false }],
    [3, '', undefined],
    [4, 'http://localhost:5173/', undefined],
  ])
})

test('tab numbers never repeat in a thread: a browser opened again after a close starts past its last tab', async () => {
  const file = tempFile()
  const before = session('t3')
  addSessionTab(before, fakePage('https://two.test/'))
  addSessionTab(before, fakePage('https://three.test/'))
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  const epoch = await store.epoch('t3')
  await store.set('t3', snapshotSessionTabs(before))
  await store.flush()
  // A restart keeps the thread's numbering epoch.
  assert.equal(await createBrowserTabStore({ file }).epoch('t3'), epoch)
  // The browser closes: nothing is restored, but the thread's last number and epoch are kept, across a restart too.
  await store.forget('t3')
  await store.flush()
  const reopened = createBrowserTabStore({ file })
  const saved = await reopened.get('t3')
  assert.deepEqual(saved, { nextTabId: 3, activeId: 0, tabs: [], epoch })
  assert.equal(await reopened.epoch('t3'), epoch)
  const after = session('t3')
  assert.equal(await restoreSessionTabs(after, saved, { firstPage: after.page, newPage: async () => fakePage() }), false)
  assert.deepEqual(listSessionTabs(after).map(({ id }) => id), [4])
  addSessionTab(after, fakePage('https://five.test/'))
  assert.deepEqual(listSessionTabs(after).map(({ id }) => id), [4, 5])
  // A browser that starts over from 1 never lowers the number; deleting the thread drops it.
  await store.set('t3', { nextTabId: 1, activeId: 1, tabs: [{ id: 1, url: 'https://one.test/' }] })
  assert.equal((await store.get('t3')).nextTabId, 3)
  assert.equal((await store.get('t3')).epoch, epoch)
  await store.drop('t3')
  await store.flush()
  assert.equal(await createBrowserTabStore({ file }).get('t3'), null)
  // Numbering starts over only for a deleted thread, under a new epoch.
  assert.notEqual(await store.epoch('t3'), epoch)
})

test('a crash right after new tabs never gives their numbers out again, under the same epoch', async () => {
  const file = tempFile()
  // A run that opens tabs and dies before its debounced save: no flush, no clean exit.
  const run = `
    import { EventEmitter } from 'node:events'
    import { createBrowserTabStore } from ${JSON.stringify(pathToFileURL(path.resolve('src/main/tools/browser-tab-store.mjs')).href)}
    import { addSessionTab, reserveTabIds, tabIdOf } from ${JSON.stringify(pathToFileURL(path.resolve('src/main/tools/browser-tool-tabs.mjs')).href)}
    const page = () => Object.assign(new EventEmitter(), { url: () => 'about:blank', isClosed: () => false, mainFrame: () => ({}), title: async () => '', opener: async () => null })
    const store = createBrowserTabStore({ file: ${JSON.stringify(file)} })
    const epoch = await store.epoch('t5')
    await store.load()
    const session = { key: 't5', page: page(), live: true }
    addSessionTab(session, session.page)
    session.reserveTabIds = (upTo) => store.reserve('t5', upTo)
    reserveTabIds(session)
    const ids = [tabIdOf(session.page)]
    for (let i = 0; i < 20; i += 1) { const p = page(); addSessionTab(session, p); ids.push(tabIdOf(p)); session.tabs.splice(0, session.tabs.length - 1) }
    console.log(JSON.stringify({ epoch, ids }))
    process.exit(0)
  `
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', run], { encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  const { epoch, ids } = JSON.parse(child.stdout.trim())
  assert.equal(ids.length, 21)
  const store = createBrowserTabStore({ file })
  assert.equal(await store.epoch('t5'), epoch)
  const after = session('t5')
  await restoreSessionTabs(after, await store.get('t5'), { firstPage: after.page, newPage: async () => fakePage() })
  addSessionTab(after, fakePage())
  const fresh = listSessionTabs(after).map(({ id }) => id)
  assert.equal(fresh.every((id) => id > Math.max(...ids)), true, `${fresh} after ${ids}`)
  // A clean exit settles the reservation, so the next run carries on from the last real number.
  await store.set('t5', snapshotSessionTabs(after))
  await store.settle()
  assert.equal((await createBrowserTabStore({ file }).get('t5')).nextTabId, Math.max(...fresh))
})

test('a tab file read back from its backup numbers its threads under a new epoch', async () => {
  const file = tempFile()
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  const epoch = await store.epoch('t6')
  await store.set('t6', { nextTabId: 2, activeId: 2, tabs: [{ id: 2, url: 'https://a.test/' }] })
  await store.flush()
  // The backup is the copy before the last write.
  await store.flush()
  fs.writeFileSync(file, 'torn')
  const fallback = createBrowserTabStore({ file })
  assert.equal((await fallback.get('t6')).tabs[0].url, 'https://a.test/')
  assert.notEqual(await fallback.epoch('t6'), epoch)
})

test('a user name or password in a tab address is never saved; the rest of the address is', async () => {
  const store = createBrowserTabStore({ file: tempFile(), writeDelayMs: 1 })
  await store.set('t4', { nextTabId: 1, activeId: 1, tabs: [{ id: 1, url: 'https://user:secret@site.test:8443/path?q=1#top' }] })
  assert.equal((await store.get('t4')).tabs[0].url, 'https://site.test:8443/path?q=1#top')
})

test('a tab whose number cannot be saved is not opened, and after a restart no number repeats under the epoch', async (t) => {
  const file = tempFile()
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  const epoch = await store.epoch('t7')
  await store.set('t7', { nextTabId: 1, activeId: 1, tabs: [{ id: 1, url: 'https://a.test/' }] })
  await store.flush()
  const before = session('t7')
  await restoreSessionTabs(before, await store.get('t7'), { firstPage: before.page, newPage: async () => fakePage() })
  before.reserveTabIds = (upTo) => store.reserve('t7', upTo)
  failNextWrite(t)
  const page = fakePage()
  assert.throws(() => addSessionTab(before, page), { code: 'browser_tabs_not_saved', message: "Couldn't save the browser tabs, so no new tab was opened." })
  assert.deepEqual(listSessionTabs(before).map(({ id }) => id), [1])
  assert.equal(tabIdOf(page), 0)
  assert.equal(before.nextTabId, 1)
  assert.equal(onDisk(file, 't7').reservedTabId, undefined)

  // A restart: the same epoch, and the next number handed out is saved before it is used.
  const again = createBrowserTabStore({ file })
  assert.equal(await again.epoch('t7'), epoch)
  const after = session('t7')
  await restoreSessionTabs(after, await again.get('t7'), { firstPage: after.page, newPage: async () => fakePage() })
  after.reserveTabIds = (upTo) => again.reserve('t7', upTo)
  const next = fakePage()
  addSessionTab(after, next)
  assert.equal(tabIdOf(next), 2)
  assert.equal(onDisk(file, 't7').reservedTabId >= 2, true)
})

test('a reservation that failed is not kept: the next one is written for real', async (t) => {
  const file = tempFile()
  const store = createBrowserTabStore({ file })
  await store.epoch('t8')
  failNextWrite(t)
  assert.equal(store.reserve('t8', 17), 0)
  assert.equal(onDisk(file, 't8').reservedTabId, undefined)
  assert.equal(store.reserve('t8', 17), 17)
  assert.equal(onDisk(file, 't8').reservedTabId, 17)
  // The session side only counts a reservation that was saved.
  const current = { key: 't8', nextTabId: 18 }
  current.reserveTabIds = (upTo) => store.reserve('t8', upTo)
  failNextWrite(t)
  assert.equal(reserveTabIds(current), false)
  assert.equal(current.reservedTabId, undefined)
  assert.equal(reserveTabIds(current), true)
  assert.equal(current.reservedTabId, 34)
  assert.equal(onDisk(file, 't8').reservedTabId, 34)
})

test('a new epoch that cannot be saved is never handed out', async (t) => {
  const file = tempFile()
  const store = createBrowserTabStore({ file })
  await store.load()
  failNextWrite(t)
  assert.equal(await store.epoch('t9'), '')
  const epoch = await store.epoch('t9')
  assert.match(epoch, /^[0-9a-f-]{36}$/)
  assert.equal(await createBrowserTabStore({ file }).epoch('t9'), epoch)
})

function refuseRenames(t, times, code = 'EPERM') {
  const rename = fs.renameSync
  let refused = 0
  fs.renameSync = (...args) => {
    if (refused < times) {
      refused++
      throw Object.assign(new Error(`${code}: operation not permitted, rename`), { code })
    }
    return rename(...args)
  }
  t.after(() => { fs.renameSync = rename })
  return () => refused
}

test('a rename Windows refuses for a moment is retried, so the tab number is still saved', async (t) => {
  const file = tempFile()
  const store = createBrowserTabStore({ file })
  await store.epoch('t10')
  const refused = refuseRenames(t, 2)
  assert.equal(store.reserve('t10', 5), 5)
  assert.equal(refused(), 2)
  assert.equal(onDisk(file, 't10').reservedTabId, 5)
})

test('a rename that stays refused writes the tab file in place, keeping the backup', async (t) => {
  const file = tempFile()
  const store = createBrowserTabStore({ file })
  const epoch = await store.epoch('t11')
  const refused = refuseRenames(t, 10, 'EBUSY')
  assert.equal(store.reserve('t11', 5), 5)
  assert.equal(refused(), 4)
  assert.equal(onDisk(file, 't11').reservedTabId, 5)
  assert.equal(onDisk(`${file}.bak`, 't11').epoch, epoch)
  assert.equal(fs.existsSync(`${file}.tmp`), false)
})

test('when the in-place write is refused too, the write fails without keeping the reservation', async (t) => {
  const file = tempFile()
  const store = createBrowserTabStore({ file })
  await store.epoch('t12')
  const warn = t.mock.method(console, 'warn', () => {})
  refuseRenames(t, 10, 'EPERM')
  const write = fs.writeFileSync
  fs.writeFileSync = (target, ...rest) => {
    if (target === file) throw Object.assign(new Error('EPERM: operation not permitted, open'), { code: 'EPERM' })
    return write(target, ...rest)
  }
  t.after(() => { fs.writeFileSync = write })
  assert.equal(store.reserve('t12', 5), 0)
  fs.writeFileSync = write
  assert.equal(onDisk(file, 't12').reservedTabId, undefined)
  assert.match(String(warn.mock.calls[0].arguments.join(' ')), /EPERM/)
})

// Chromium's error page has its own address; the tab keeps the address that failed to load.
function failNavigation(page, url, frame = page.frame) {
  page.emit('requestfailed', { isNavigationRequest: () => true, frame: () => frame, url: () => url })
  if (frame !== page.frame) return
  page.address = 'chrome-error://chromewebdata/'
  page.emit('framenavigated', page.frame)
}

test('a tab on Chromium’s error page lists and saves the address that failed, until a page loads', async () => {
  const current = session('t13')
  const page = fakePage('https://ok.test/', 'Ok')
  addSessionTab(current, page)
  current.page = page
  failNavigation(page, 'http://127.0.0.1:5199/app?q=1')
  await settle()
  const listed = listSessionTabs(current).find((tab) => tab.id === tabIdOf(page))
  assert.equal(listed.url, 'http://127.0.0.1:5199/app?q=1')
  assert.equal(snapshotSessionTabs(current).tabs.find((tab) => tab.id === tabIdOf(page)).url, 'http://127.0.0.1:5199/app?q=1')
  assert.match(formatSessionTabs(current), /http:\/\/127\.0\.0\.1:5199\/app\?q=1/)
  assert.doesNotMatch(formatSessionTabs(current), /chrome-error/)

  // A failed load in a frame inside the page is not the tab's address.
  failNavigation(page, 'http://127.0.0.1:5199/frame', {})
  assert.equal(listSessionTabs(current).find((tab) => tab.id === tabIdOf(page)).url, 'http://127.0.0.1:5199/app?q=1')

  // A page that loads ends it, so a later error page never shows an older failure.
  page.address = 'https://ok.test/next'
  page.emit('framenavigated', page.frame)
  assert.equal(listSessionTabs(current).find((tab) => tab.id === tabIdOf(page)).url, 'https://ok.test/next')
  page.address = 'chrome-error://chromewebdata/'
  page.emit('framenavigated', page.frame)
  assert.equal(listSessionTabs(current).find((tab) => tab.id === tabIdOf(page)).url, 'chrome-error://chromewebdata/')
})

test('two first reads at the same moment keep what was saved between them', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-tab-store-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const store = createBrowserTabStore({ file: path.join(dir, 'browser-tabs.json'), writeDelayMs: 1 })
  const [epoch] = await Promise.all([store.epoch('a'), store.get('b')])
  assert.equal(await store.epoch('a'), epoch)
  await store.flush()
})
