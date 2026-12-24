import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

import { createBrowserTabStore } from '../../src/main/tools/browser-tab-store.mjs'
import {
  closeAllBrowserTools,
  configureBrowserTabStore,
  listBrowserToolTabs,
  openBrowserToolPage,
  registerNativeBrowserHost,
} from '../../src/main/tools/browser-tool.mjs'

// The tray close of the native preview, without Electron: the host window's close callback is
// driven by hand, in each order it can meet a reopen, so the check does not hang on timing.
function fakePage(context) {
  const page = new EventEmitter()
  page.address = 'about:blank'
  page.closed = false
  page.frame = {}
  page.mainFrame = () => page.frame
  page.url = () => page.address
  page.title = async () => ''
  page.opener = async () => null
  page.isClosed = () => page.closed
  page.setViewportSize = async () => {}
  page.goto = async (url) => { page.address = url; page.emit('framenavigated', page.frame) }
  page.close = async () => {
    if (page.closed) return
    page.closed = true
    page.emit('close')
    context.emit('close-page', page)
  }
  return page
}

function fakeBrowser() {
  const context = new EventEmitter()
  const pages = []
  context.pages = () => pages.filter((page) => !page.closed)
  context.addInitScript = async () => {}
  context.newPage = async () => {
    const page = fakePage(context)
    pages.push(page)
    context.emit('page', page)
    return page
  }
  pages.push(fakePage(context))
  let connected = true
  const browser = {
    contexts: () => [context],
    isConnected: () => connected,
    // The host window is gone: its pages and the client's connection go with it.
    drop: async () => {
      connected = false
      for (const page of [...pages]) await page.close()
    },
    close: async () => { await browser.drop() },
  }
  return browser
}

function harness(t) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'addom-tray-close-')), 'tabs.json')
  const store = createBrowserTabStore({ file, writeDelayMs: 1 })
  const hosts = []
  t.mock.method(chromium, 'connectOverCDP', async () => hosts.at(-1).browser)
  t.mock.method(chromium, 'launch', () => assert.fail('This test must never launch a browser'))
  registerNativeBrowserHost(async (options) => {
    const host = { browser: fakeBrowser(), closed: options.onHostWindowClosed, lost: options.onConnectionLost, disposed: 0, endpoint: `mock://tray-${hosts.length}`, dispose: async () => { host.disposed += 1 } }
    hosts.push(host)
    return host
  })
  configureBrowserTabStore(store)
  t.after(async () => {
    await closeAllBrowserTools({ keepTabs: true })
    configureBrowserTabStore(null)
    registerNativeBrowserHost(null)
  })
  return { store, hosts }
}

// Each order says whether the thread's tabs are still open when the close callback saves them.
const ORDERS = {
  // The window's close callback saves and closes, then the preview opens the thread again.
  'close, then reopen': { keepsTabs: true, run: async (host, reopen) => {
    await host.closed()
    return await reopen()
  } },
  // The preview opens the thread while the close callback is still saving and closing.
  'reopen while the close runs': { keepsTabs: true, run: async (host, reopen) => {
    const closing = host.closed()
    const reopened = await reopen()
    await closing
    return reopened
  } },
  // The window's pages die first, the thread opens again, and the close callback comes last.
  'pages gone, reopen, then the close callback': { keepsTabs: false, run: async (host, reopen) => {
    await host.browser.drop()
    const reopened = await reopen()
    await host.closed()
    return reopened
  } },
}

test('two callers opening a thread at once share one browser and bring back every saved tab', async (t) => {
  const { store, hosts } = harness(t)
  const options = { threadId: 'restore-together' }
  await store.set('restore-together', {
    nextTabId: 60,
    activeId: 60,
    tabs: [
      { id: 1, title: 'Board', url: 'https://site.test/board' },
      { id: 59, title: 'Today', url: 'https://site.test/today' },
      { id: 60, title: '', url: '' },
    ],
  })

  const [first, second] = await Promise.all([
    openBrowserToolPage(options, { reveal: false }),
    openBrowserToolPage(options, { reveal: false }),
  ])

  assert.equal(hosts.length, 1)
  assert.equal(first, second)
  assert.deepEqual(listBrowserToolTabs(first).map((tab) => tab.id), [1, 59, 60])
  assert.equal(first.page, first.tabs[2])
  assert.deepEqual((await store.get('restore-together')).tabs.map((tab) => tab.id), [1, 59, 60])
})

test('a browser whose connection is lost leaves the panel at once and brings its tabs back', async (t) => {
  const { hosts } = harness(t)
  const options = { threadId: 'connection-lost' }
  const first = await openBrowserToolPage(options, { reveal: false })
  await first.page.goto('https://site.test/form')
  const tabs = listBrowserToolTabs(first).map((tab) => tab.id)

  hosts[0].lost()
  await hosts[0].browser.drop()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(hosts[0].disposed, 1, 'its pages go without waiting for the next browser')

  const reopened = await openBrowserToolPage(options, { reveal: false })
  assert.equal(hosts.length, 2)
  assert.deepEqual(listBrowserToolTabs(reopened).map((tab) => tab.id), tabs)
})

for (const [order, { keepsTabs, run }] of Object.entries(ORDERS)) {
  test(`a tray close keeps the thread's tab epoch: ${order}`, async (t) => {
    const { store, hosts } = harness(t)
    const options = { threadId: `tray-${Object.keys(ORDERS).indexOf(order)}` }
    const first = await openBrowserToolPage(options, { reveal: false })
    await first.page.goto('https://site.test/')
    await store.flush()
    const saved = structuredClone(await store.get(options.threadId))
    assert.ok(saved.epoch, 'the first open saves an epoch')
    const reopened = await run(hosts[0], () => openBrowserToolPage(options, { reveal: false }))
    await store.flush()
    assert.equal(reopened.tabEpoch, saved.epoch)
    assert.equal((await store.get(options.threadId)).epoch, saved.epoch)
    if (keepsTabs) assert.deepEqual(listBrowserToolTabs(reopened).map((tab) => tab.id), saved.tabs.map((tab) => tab.id))
  })
}
