import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { createBrowserPreviewManager } from '../../src/main/tools/browser-preview.mjs'
import { normalizeBrowserPreviewAddress } from '../../src/main/tools/browser-preview-address.mjs'
import { previewFailure } from '../../src/main/ipc-handlers/browser-preview.mjs'
import { configureBrowserContextHost, runBrowserContextEffect } from '../../src/main/tools/browser-context-host.mjs'
import { normalizeBrowserPreviewState } from '../../src/renderer/components/chat/browser-preview-view-model.mjs'
import { addSessionTab } from '../../src/main/tools/browser-tool-tabs.mjs'

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('panel housekeeping succeeds without an error when recording fails; its typed quiet state reaches the panel', async () => {
  let effects = 0
  const run = (session, action) => runBrowserContextEffect({ session, options: { actor: 'user' },
    action, target: { kind: 'none' } }, async () => { effects++ })
  const h = createHarness({ tabs: {
    openTab: session => run(session, 'new_tab'), switchTab: session => run(session, 'switch_tab'),
    closeTab: session => run(session, 'close_tab'), openFile: session => run(session, 'open_file'),
    moveTab: session => run(session, 'move_tab'),
  } })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.open({ threadId: 't1', url: 'https://example.test/' })
  try {
    for (const failure of ['identity', 'storage']) {
      configureBrowserContextHost({ captureAction() {
        if (failure === 'identity') throw new Error('Invalid epoch internal detail')
        return async () => { throw new Error('SQLite internal path') }
      } })
      for (const action of ['new', 'switch', 'close', 'move', 'open_file']) {
        let state
        if (action === 'open_file') {
          state = await h.manager.openLocalFile({ threadId: 't1', root: '/fixture', relPath: 'page.html' })
        } else {
          state = await h.manager.tab({ threadId: 't1', action, tabId: 1, index: 0 })
        }
        assert.equal(state.error, '')
        assert.equal(normalizeBrowserPreviewState(state).recording.reason, 'unrecorded_user_tab_action')
        assert.equal(state.recording.lastMarkerPersisted, false)
        assert.doesNotMatch(JSON.stringify(state.recording), /SQLite|epoch|internal/)
        assert.equal(h.sessions.get('t1').page.url(), 'https://example.test/')
      }
    }
    assert.equal(effects, 10)
  } finally { configureBrowserContextHost(null) }
})

function createFakeCdp(targetId = 'target-1') {
  const cdp = new EventEmitter()
  cdp.calls = []
  cdp.history = { currentIndex: 0, entries: [{}] }
  cdp.send = async (method, params) => {
    cdp.calls.push([method, params])
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main-frame' } } }
    if (method === 'Target.getTargetInfo') return { targetInfo: { targetId } }
    if (method === 'Page.getNavigationHistory') return cdp.history
    return {}
  }
  cdp.detached = false
  cdp.detach = async () => {
    cdp.detached = true
  }
  cdp.count = (method) => cdp.calls.filter(([name]) => name === method).length
  return cdp
}

function createFakePage() {
  const page = new EventEmitter()
  const mainFrame = {}
  page.calls = []
  page.address = 'about:blank'
  page.closed = false
  page.url = () => page.address
  page.title = async () => 'Fake page'
  page.isClosed = () => page.closed
  page.mainFrame = () => mainFrame
  page.goto = async (url, options) => {
    page.calls.push(['goto', url, options.waitUntil])
    page.address = url
  }
  page.goBack = async () => page.calls.push(['goBack'])
  page.goForward = async () => page.calls.push(['goForward'])
  page.reload = async () => page.calls.push(['reload'])
  page.mouse = {
    move: async (x, y) => page.calls.push(['move', x, y]),
    down: async (options) => page.calls.push(['down', options.button, options.clickCount]),
    up: async (options) => page.calls.push(['up', options.button, options.clickCount]),
    wheel: async (x, y) => page.calls.push(['wheel', x, y]),
  }
  page.keyboard = {
    down: async (key) => {
      if (key === 'ç') throw new Error('Unknown key: "ç"')
      page.calls.push(['keyDown', key])
    },
    up: async (key) => page.calls.push(['keyUp', key]),
    insertText: async (text) => page.calls.push(['insertText', text]),
  }
  return page
}

function createFakeNative() {
  const native = { calls: [], box: { width: 0, height: 0 }, still: 'data:image/jpeg;base64,AAAA' }
  native.show = (targetId) => native.calls.push(['show', targetId])
  native.setFit = (fit) => native.calls.push(['fit', fit])
  native.setSurface = async (surface) => {
    native.calls.push(['surface', surface])
    if (surface.width > 0 && surface.height > 0) native.box = { width: surface.width, height: surface.height }
  }
  native.size = () => ({ ...native.box })
  native.snapshot = async () => {
    native.calls.push(['snapshot'])
    return native.still
  }
  native.focus = () => native.calls.push(['focus'])
  native.last = (name) => native.calls.filter(([call]) => call === name).at(-1)?.[1]
  native.all = (name) => native.calls.filter(([call]) => call === name).map(([, value]) => value)
  return native
}

function createHarness({ blocked = false, native = false, tabs = {} } = {}) {
  const events = new EventEmitter()
  const sessions = new Map()
  const cdps = []
  const sent = []
  const broadcasts = []
  const timers = []
  const opened = []
  const viewports = []
  // While on, each viewport change waits until it is let through, one at a time.
  const gate = { on: false, waiting: [] }
  const sender = new EventEmitter()

  function createSession(key, viewport) {
    const page = createFakePage()
    const session = {
      key,
      page,
      viewport,
      native: native ? createFakeNative() : null,
      context: {
        newCDPSession: async () => {
          const cdp = createFakeCdp(`target-${cdps.length + 1}`)
          cdps.push(cdp)
          return cdp
        },
      },
    }
    sessions.set(key, session)
    return session
  }

  const manager = createBrowserPreviewManager({
    send: (target, channel, payload) => sent.push({ target, channel, payload }),
    broadcast: (channel, payload) => broadcasts.push({ channel, payload }),
    events,
    getSession: ({ threadId } = {}) => sessions.get(threadId || 'global') || null,
    openPage: async ({ threadId }, createOptions) => {
      opened.push(createOptions)
      return sessions.get(threadId) || createSession(threadId, createOptions.viewport)
    },
    setViewport: async (session, size) => {
      if (gate.on) await new Promise((resolve) => gate.waiting.push(resolve))
      viewports.push(size)
      session.viewport = size
      return size
    },
    classifyUrl: async () => ({ targetClass: blocked ? 'blocked' : 'public' }),
    withNavigationPolicy: async (_session, policy, run) => {
      assert.equal(policy.targetClass, 'user_preview')
      assert.ok(!policy.targetUrl || /^https?:/.test(policy.targetUrl))
      return run()
    },
    setTimer: (callback) => {
      timers.push(callback)
      return timers.length
    },
    clearTimer: () => {},
    ...tabs,
  })

  const states = () => sent.filter((entry) => entry.channel === 'browser-preview:state').map((entry) => entry.payload)
  const frames = () => sent.filter((entry) => entry.channel === 'browser-preview:frame').map((entry) => entry.payload)
  const runTimers = async () => {
    while (timers.length > 0) await timers.shift()()
  }
  return { manager, events, sessions, cdps, sent, broadcasts, opened, viewports, gate, timers, sender, createSession, states, frames, runTimers }
}

test('typed addresses get http for local hosts and https for others', () => {
  assert.equal(normalizeBrowserPreviewAddress('localhost:5173/app'), 'http://localhost:5173/app')
  assert.equal(normalizeBrowserPreviewAddress('site.localhost'), 'http://site.localhost')
  assert.equal(normalizeBrowserPreviewAddress('192.168.1.20:8080'), 'http://192.168.1.20:8080')
  assert.equal(normalizeBrowserPreviewAddress('[::1]:3000'), 'http://[::1]:3000')
  assert.equal(normalizeBrowserPreviewAddress('example.com/docs'), 'https://example.com/docs')
  assert.equal(normalizeBrowserPreviewAddress('https://example.com'), 'https://example.com')
  assert.equal(normalizeBrowserPreviewAddress('  '), '')
})

test('opening an address starts a headless page at the pane size, like a browser tab, and streams it', async () => {
  const h = createHarness()
  const initial = await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1.5 } })
  assert.equal(initial.open, false)
  assert.equal(initial.preset, 'fit')

  const state = await h.manager.open({ threadId: 't1', url: 'localhost:5173' })
  assert.deepEqual(h.opened, [{ headless: true, reveal: false, viewport: { width: 600, height: 400 } }])
  assert.deepEqual(h.sessions.get('t1').page.calls[0], ['goto', 'http://localhost:5173/', 'commit'])
  assert.equal(state.open, true)
  assert.equal(state.url, 'http://localhost:5173/')
  assert.equal(state.title, 'Fake page')
  assert.equal(state.preset, 'fit')
  const start = h.cdps[0].calls.find(([method]) => method === 'Page.startScreencast')
  assert.deepEqual(start[1], { format: 'jpeg', quality: 70, maxWidth: 900, maxHeight: 600, everyNthFrame: 1 })
})

test('a page load that fails on its own says why, and a later load that commits clears it', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  await h.manager.open({ threadId: 't1', url: 'localhost:3001' })
  const page = h.sessions.get('t1').page
  const main = page.mainFrame()
  const failed = (url, errorText, frame = main) => ({ isNavigationRequest: () => true, frame: () => frame, url: () => url, failure: () => ({ errorText }) })
  const errorOf = async () => (await h.manager.attach({ threadId: 't1', sender: h.sender })).error
  // A cancelled load and a subframe's failure say nothing.
  page.emit('requestfailed', failed('http://localhost:3001/', 'net::ERR_ABORTED'))
  page.emit('requestfailed', failed('http://localhost:3001/frame', 'net::ERR_CONNECTION_REFUSED', {}))
  assert.equal(await errorOf(), '')
  page.emit('requestfailed', failed('http://localhost:3001/', 'net::ERR_CONNECTION_REFUSED'))
  assert.equal(await errorOf(), 'net::ERR_CONNECTION_REFUSED at http://localhost:3001/')
  // The browser's own error page keeps the message; the server's page coming back clears it.
  main.url = () => 'chrome-error://chromewebdata/'
  page.emit('framenavigated', main)
  assert.equal(await errorOf(), 'net::ERR_CONNECTION_REFUSED at http://localhost:3001/')
  main.url = () => 'http://localhost:3001/'
  page.emit('framenavigated', main)
  assert.equal(await errorOf(), '')
  // A load the policy blocked names the policy's reason; a stale block for another address does not.
  const session = h.sessions.get('t1')
  session.lastNavigationBlock = { url: 'http://localhost:3001/x', reason: 'blocked_target' }
  page.emit('requestfailed', failed('http://localhost:3001/x', 'net::ERR_BLOCKED_BY_CLIENT'))
  assert.equal(await errorOf(), 'blocked_target')
  page.emit('requestfailed', failed('http://localhost:3001/y', 'net::ERR_CONNECTION_REFUSED'))
  assert.equal(await errorOf(), 'net::ERR_CONNECTION_REFUSED at http://localhost:3001/y')
})

test('a committed load clears only the message a failed load set, never another error', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  await h.manager.open({ threadId: 't1', url: 'localhost:3001' })
  const page = h.sessions.get('t1').page
  const main = page.mainFrame()
  page.emit('requestfailed', { isNavigationRequest: () => true, frame: () => main, url: () => 'http://localhost:3001/',
    failure: () => ({ errorText: 'net::ERR_CONNECTION_REFUSED' }) })
  const blocked = await h.manager.open({ threadId: 't1', url: 'file:///C:/x.html' })
  assert.notEqual(blocked.error, '')
  main.url = () => 'http://localhost:3001/'
  page.emit('framenavigated', main)
  assert.equal((await h.manager.attach({ threadId: 't1', sender: h.sender })).error, blocked.error)
})

test('a pane without a size yet opens the page at the desktop size', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.open({ threadId: 't1', url: 'https://example.com' })
  assert.deepEqual(h.opened[0].viewport, { width: 1440, height: 900 })
  assert.equal(h.states().at(-1).preset, 'fit')
})

test('a blocked address is refused before any page opens', async () => {
  const h = createHarness({ blocked: true })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  const state = await h.manager.open({ threadId: 't1', url: 'http://169.254.169.254/latest' })
  assert.equal(state.error, 'blocked_target')
  assert.equal(h.opened.length, 0)
  const invalid = await h.manager.open({ threadId: 't1', url: 'ftp://example.com' })
  assert.notEqual(invalid.error, '')
  assert.equal(h.opened.length, 0)
})

test('frames wait for the pane: one in flight, only the newest kept, every frame acked to the browser', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  const cdp = h.cdps[0]
  for (const id of [1, 2, 3]) cdp.emit('Page.screencastFrame', { sessionId: id, data: `frame-${id}`, metadata: { deviceWidth: 1440, deviceHeight: 900 } })
  assert.equal(cdp.count('Page.screencastFrameAck'), 3)
  assert.deepEqual(h.frames().map((frame) => frame.data), ['frame-1'])
  h.manager.ackFrame({ threadId: 't1' })
  assert.deepEqual(h.frames().map((frame) => frame.data), ['frame-1', 'frame-3'])
  assert.deepEqual(h.frames()[1], { threadId: 't1', data: 'frame-3', width: 1440, height: 900 })
})

test('a hidden pane pauses the stream and showing it again restarts it at the new size', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  const cdp = h.cdps[0]
  h.manager.setDisplay({ threadId: 't1', width: 0, height: 0 })
  await flush()
  cdp.emit('Page.screencastFrame', { sessionId: 9, data: 'hidden', metadata: {} })
  assert.equal(h.frames().length, 0)
  const startsBefore = cdp.count('Page.startScreencast')
  h.manager.setDisplay({ threadId: 't1', width: 800, height: 500, scale: 2 })
  await h.runTimers()
  const starts = cdp.calls.filter(([method]) => method === 'Page.startScreencast')
  assert.equal(starts.length, startsBefore + 1)
  assert.equal(starts.at(-1)[1].maxWidth, 1600)
  assert.equal(starts.at(-1)[1].maxHeight, 1000)
})

test('fit follows the pane, presets and sizes chosen before a page opens are kept for it', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 520, height: 610, scale: 1 } })
  const early = await h.manager.changeViewport({ threadId: 't1', preset: 'phone' })
  assert.equal(early.open, false)
  await h.manager.open({ threadId: 't1', url: 'https://example.com' })
  assert.deepEqual(h.opened[0].viewport, { width: 390, height: 844 })

  const fitted = await h.manager.changeViewport({ threadId: 't1', preset: 'fit' })
  assert.deepEqual(h.viewports.at(-1), { width: 520, height: 610 })
  assert.equal(fitted.preset, 'fit')
  h.manager.setDisplay({ threadId: 't1', width: 700, height: 450, scale: 1 })
  await h.runTimers()
  assert.deepEqual(h.viewports.at(-1), { width: 700, height: 450 })

  const custom = await h.manager.changeViewport({ threadId: 't1', width: 1000, height: 700 })
  assert.deepEqual(custom.viewport, { width: 1000, height: 700 })
  assert.equal(custom.preset, '')
})

test('a size the agent sets turns the pane fit off', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 500, height: 500, scale: 1 } })
  await h.manager.changeViewport({ threadId: 't1', preset: 'fit' })
  h.sessions.get('t1').viewport = { width: 768, height: 1024 }
  h.events.emit('viewport', { key: 't1', viewport: { width: 768, height: 1024 } })
  assert.equal(h.states().at(-1).preset, 'tablet')
})

test('the agent\'s fit request turns the pane fit on and answers that the pane shows', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 390, height: 844 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 640, height: 480, scale: 1 } })
  h.sessions.get('t1').viewport = { width: 390, height: 844 }
  h.events.emit('viewport', { key: 't1', viewport: { width: 390, height: 844 } })
  assert.equal(h.states().at(-1).preset, 'phone')

  const request = { key: 't1', done: null }
  h.events.emit('viewport-fit-request', request)
  assert.equal(await request.done, true)
  assert.deepEqual(h.viewports.at(-1), { width: 640, height: 480 })
  assert.equal(h.states().at(-1).preset, 'fit')

  // No pane for the thread: nobody answers; a pane that opens later starts in fit.
  const orphan = { key: 't9', done: null }
  h.events.emit('viewport-fit-request', orphan)
  assert.equal(orphan.done, null)
})

test('user input reaches the page in order, inside the page bounds', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  const page = h.sessions.get('t1').page
  h.manager.input({ threadId: 't1', event: { type: 'mouse-move', x: 1, y: 1 } })
  h.manager.input({ threadId: 't1', event: { type: 'mouse-move', x: 2, y: 2 } })
  h.manager.input({ threadId: 't1', event: { type: 'mouse-move', x: 3, y: 3 } })
  h.manager.input({ threadId: 't1', event: { type: 'mouse-down', x: 5000, y: -4, button: 'left', clickCount: 2 } })
  h.manager.input({ threadId: 't1', event: { type: 'mouse-up', x: 10, y: 20, button: 'left', clickCount: 2 } })
  h.manager.input({ threadId: 't1', event: { type: 'key-down', key: 'Shift' } })
  h.manager.input({ threadId: 't1', event: { type: 'key-down', key: 'ç' } })
  h.manager.input({ threadId: 't1', event: { type: 'key-up', key: 'ç' } })
  h.manager.input({ threadId: 't1', event: { type: 'release-keys' } })
  h.manager.input({ threadId: 't1', event: { type: 'text', text: 'pasted' } })
  h.manager.input({ threadId: 't1', event: { type: 'wheel', x: 4, y: 5, deltaX: 0, deltaY: 120 } })
  await h.manager.input({ threadId: 'other', event: { type: 'text', text: 'ignored' } })
  for (let index = 0; index < 20; index += 1) await flush()
  assert.deepEqual(page.calls, [
    ['move', 3, 3],
    ['move', 1439, 0],
    ['down', 'left', 2],
    ['move', 10, 20],
    ['up', 'left', 2],
    ['keyDown', 'Shift'],
    ['insertText', 'ç'],
    ['keyUp', 'Shift'],
    ['insertText', 'pasted'],
    ['move', 4, 5],
    ['wheel', 0, 120],
  ])
})

test('a page event and an open bind the page once', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  const opening = h.manager.open({ threadId: 't1', url: 'https://example.com' })
  await flush()
  h.events.emit('page', { key: 't1', session: h.sessions.get('t1') })
  await opening
  assert.equal(h.cdps.length, 1)
})

test('a new tab streams in the pane, and closing it streams the page that opened it again', async () => {
  const h = createHarness()
  const session = h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  const opener = session.page
  const popup = createFakePage()
  session.page = popup
  h.events.emit('page', { key: 't1', session })
  await flush()
  await flush()
  assert.equal(h.cdps.length, 2)
  assert.equal(h.cdps[0].detached, true)

  // The tab's close can reach the pane before the session's 'page' event does.
  session.page = opener
  popup.closed = true
  popup.emit('close')
  await flush()
  await flush()
  assert.equal(h.cdps.length, 3)
  assert.equal(h.cdps[1].detached, true)
  assert.equal(h.cdps[2].count('Page.startScreencast'), 1)
  assert.equal(h.states().at(-1).open, true)
})

test('closing the browser releases the stream and reports the preview closed', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  h.sessions.delete('t1')
  h.events.emit('closed', { key: 't1' })
  await flush()
  await flush()
  assert.equal(h.cdps[0].detached, true)
  assert.equal(h.states().at(-1).open, false)
})

test('the agent showing its browser asks the app to open the preview for that thread', () => {
  const h = createHarness()
  h.events.emit('show', { key: 't7' })
  assert.deepEqual(h.broadcasts, [{ channel: 'browser-preview:show', payload: { threadId: 't7' } }])
})

test('a closed window detaches its preview; the browser stays open for the agent', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  h.sender.emit('destroyed')
  await flush()
  await flush()
  assert.equal(h.manager.stateFor('t1'), null)
  assert.equal(h.cdps[0].detached, true)
  assert.ok(h.sessions.get('t1'))
  await assert.rejects(() => h.manager.open({ threadId: 't1', url: 'https://example.com' }), /not attached/)
})

test('reattaching previews does not retain destroyed listeners on the window', async () => {
  const h = createHarness()
  for (let index = 0; index < 20; index += 1) {
    await h.manager.attach({ threadId: 't1', sender: h.sender })
    await h.manager.detach({ threadId: 't1' })
  }
  assert.equal(h.sender.listenerCount('destroyed'), 0)
})

test('a preview attached hidden does not start a screencast', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 0, height: 0 } })
  assert.equal(h.cdps[0].count('Page.startScreencast'), 0)
})

test('display pixel ratio cannot request screencast dimensions above the supported page bound', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 16000, height: 16000, scale: 16000 } })
  const start = h.cdps[0].calls.find(([method]) => method === 'Page.startScreencast')
  assert.equal(start[1].maxWidth, 3840)
  assert.equal(start[1].maxHeight, 3840)
})

test('detach releases held input and cancels commands queued behind an in-flight key', async () => {
  const h = createHarness()
  const { page } = h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  let finishKey
  page.keyboard.down = async (key) => {
    page.calls.push(['keyDown', key])
    await new Promise((resolve) => { finishKey = resolve })
  }
  h.manager.input({ threadId: 't1', event: { type: 'key-down', key: 'Control' } })
  await flush()
  h.manager.input({ threadId: 't1', event: { type: 'text', text: 'stale queued text' } })
  const detached = h.manager.detach({ threadId: 't1' })
  finishKey()
  await detached
  await flush()
  assert.deepEqual(page.calls, [['keyDown', 'Control'], ['keyUp', 'Control']])
})

test('a title the page sets without navigating reaches the pane with the next frame', async () => {
  const h = createHarness()
  const session = h.createSession('t1', { width: 1440, height: 900 })
  let title = 'Inbox'
  let reads = 0
  session.page.title = async () => {
    reads += 1
    return title
  }
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  await flush()
  const cdp = h.cdps[0]
  const readsAfterBind = reads
  title = 'Inbox (3)'
  cdp.emit('Page.screencastFrame', { sessionId: 1, data: 'a', metadata: {} })
  await flush()
  assert.equal(h.states().at(-1).title, 'Inbox (3)')
  // Frames within a second do not read the title again.
  h.manager.ackFrame({ threadId: 't1' })
  cdp.emit('Page.screencastFrame', { sessionId: 2, data: 'b', metadata: {} })
  await flush()
  assert.equal(reads, readsAfterBind + 1)
})

test('a native page is shown over the pane instead of streamed, and takes input itself', async () => {
  const h = createHarness({ native: true })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1.5 } })
  const state = await h.manager.open({ threadId: 't1', url: 'localhost:5173' })
  const { native, page } = h.sessions.get('t1')
  assert.equal(state.native, true)
  assert.deepEqual(native.all('show'), ['target-1'])
  assert.equal(h.cdps[0].count('Page.startScreencast'), 0)

  h.manager.setDisplay({ threadId: 't1', width: 700, height: 450, scale: 1 })
  await h.runTimers()
  await h.manager.input({ threadId: 't1', event: { type: 'text', text: 'typed' } })
  for (let index = 0; index < 5; index += 1) await flush()
  assert.equal(h.cdps[0].count('Page.startScreencast'), 0)
  assert.deepEqual(page.calls.filter(([name]) => name !== 'goto'), [])
  assert.deepEqual(h.frames(), [])
})

test('a native page follows the pane box in fit mode and a covered pane gets a still for its generation', async () => {
  const h = createHarness({ native: true })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.open({ threadId: 't1', url: 'https://example.com' })
  await h.manager.changeViewport({ threadId: 't1', preset: 'fit' })
  const { native } = h.sessions.get('t1')
  assert.equal(native.last('fit'), true)

  await h.manager.setSurface({ threadId: 't1', x: 10.4, y: 20, width: 900, height: 700, mode: 'live', generation: 1 })
  assert.deepEqual(native.last('surface'), { x: 10.4, y: 20, width: 900, height: 700, mode: 'live' })
  await h.runTimers()
  assert.deepEqual(h.viewports.at(-1), { width: 900, height: 700 })
  await h.manager.setSurface({ threadId: 't1', x: 10, y: 20, width: 960, height: 720, mode: 'live', generation: 1 })
  await h.runTimers()
  assert.deepEqual(h.viewports.at(-1), { width: 960, height: 720 })

  await h.manager.setSurface({ threadId: 't1', x: 10, y: 20, width: 960, height: 720, mode: 'covered', generation: 4 })
  const stills = h.sent.filter((entry) => entry.channel === 'browser-preview:snapshot').map((entry) => entry.payload)
  assert.deepEqual(stills, [{ threadId: 't1', generation: 4, data: native.still }])
  // Native input leaves the screen before the asynchronous capture.
  assert.deepEqual(native.calls.slice(-2).map(([name, value]) => (name === 'surface' ? value.mode : name)), ['covered', 'snapshot'])
  // Under a menu the still is taken while the page stays on screen; the pane parks it later.
  await h.manager.setSurface({ threadId: 't1', x: 10, y: 20, width: 960, height: 720, mode: 'capturing', generation: 5 })
  assert.deepEqual(native.calls.slice(-2).map(([name, value]) => (name === 'surface' ? value.mode : name)), ['live', 'snapshot'])
  assert.deepEqual(h.sent.filter((entry) => entry.channel === 'browser-preview:snapshot').at(-1).payload,
    { threadId: 't1', generation: 5, data: native.still })
  await h.manager.setSurface({ threadId: 't1', mode: 'unknown' })
  assert.equal(native.last('surface').mode, 'hidden')

  // A size the agent sets keeps its own size in the host too.
  h.events.emit('viewport', { key: 't1', viewport: { width: 1280, height: 800 } })
  assert.equal(native.last('fit'), false)
})

test('fit stays on while one pane size is still applied after the one before it', async () => {
  const h = createHarness({ native: true })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.open({ threadId: 't1', url: 'https://example.com' })
  await h.manager.changeViewport({ threadId: 't1', preset: 'fit' })
  await h.runTimers()
  const { native } = h.sessions.get('t1')

  h.gate.on = true
  await h.manager.setSurface({ threadId: 't1', x: 0, y: 0, width: 900, height: 700, mode: 'live', generation: 1 })
  const first = h.timers.shift()()
  await h.manager.setSurface({ threadId: 't1', x: 0, y: 0, width: 960, height: 720, mode: 'live', generation: 1 })
  const second = h.timers.shift()()
  await flush()
  assert.equal(h.gate.waiting.length, 2)

  h.gate.waiting.shift()()
  await first
  // The page reports the size that was just set; the next size is still on its way.
  h.events.emit('viewport', { key: 't1', viewport: { width: 960, height: 720 }, source: 'preview' })
  assert.equal(native.last('fit'), true)
  assert.equal(h.states().at(-1).preset, 'fit')
  h.gate.waiting.shift()()
  await second
})

test('a native new tab is shown in place of its opener, and Ctrl+L in the page reaches the pane', async () => {
  const h = createHarness({ native: true })
  const session = h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  session.page = createFakePage()
  h.events.emit('page', { key: 't1', session })
  for (let index = 0; index < 5; index += 1) await flush()
  assert.deepEqual(session.native.all('show'), ['target-1', 'target-2'])

  h.manager.focusPage({ threadId: 't1' })
  h.manager.focusPage({ threadId: 'other' })
  assert.equal(session.native.calls.filter(([name]) => name === 'focus').length, 1)

  h.events.emit('focus-address', { key: 't1' })
  h.events.emit('focus-address', { key: 'other' })
  const focus = h.sent.filter((entry) => entry.channel === 'browser-preview:focus-address')
  assert.deepEqual(focus.map((entry) => entry.payload), [{ threadId: 't1' }])

  await h.manager.detach({ threadId: 't1' })
  assert.equal(session.native.last('surface').mode, 'hidden')
})

test('a streamed page ignores surface reports', async () => {
  const h = createHarness()
  h.createSession('t1', { width: 1440, height: 900 })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.setSurface({ threadId: 't1', x: 0, y: 0, width: 900, height: 700, mode: 'covered', generation: 1 })
  assert.deepEqual(h.sent.filter((entry) => entry.channel === 'browser-preview:snapshot'), [])
  assert.equal(h.manager.stateFor('t1').native, false)
})

test('a delayed native still cannot override a newer surface or a detached pane', async () => {
  for (const next of ['live', 'detach', 'new-page']) {
    const h = createHarness({ native: true })
    const session = h.createSession('t1', { width: 800, height: 600 })
    await h.manager.attach({ threadId: 't1', sender: h.sender })
    let finishSnapshot
    session.native.snapshot = () => new Promise((resolve) => { finishSnapshot = resolve })
    const pending = h.manager.setSurface({ threadId: 't1', mode: 'covered', width: 800, height: 600, generation: 1 })
    await flush()
    assert.equal(session.native.last('surface')?.mode, 'covered', 'native input is hidden before capture finishes')
    if (next === 'detach') await h.manager.detach({ threadId: 't1' })
    else if (next === 'live') await h.manager.setSurface({ threadId: 't1', mode: 'live', width: 900, height: 600 })
    else {
      session.page = createFakePage()
      h.events.emit('page', { key: 't1', session })
      await flush()
      await flush()
    }
    const surface = session.native.last('surface')
    finishSnapshot('stale image')
    await pending
    assert.equal(session.native.last('surface'), surface, next)
    assert.equal(h.sent.some(({ channel }) => channel === 'browser-preview:snapshot'), false, next)
  }
})

test('renderer reload and crash park native pages without closing the agent browser', async () => {
  for (const event of ['reload', 'render-process-gone']) {
    const h = createHarness({ native: true })
    const session = h.createSession('t1', { width: 800, height: 600 })
    await h.manager.attach({ threadId: 't1', sender: h.sender })
    if (event === 'reload') {
      h.sender.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
      h.sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
      assert.ok(h.manager.stateFor('t1'), 'subframes and same-document navigation leave the preview alone')
      h.sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    } else h.sender.emit(event)
    await flush()
    await flush()
    assert.equal(h.manager.stateFor('t1'), null, event)
    assert.equal(session.native.last('surface')?.mode, 'hidden', event)
    assert.equal(h.sessions.get('t1'), session)
    for (const name of ['destroyed', 'render-process-gone', 'did-start-navigation']) assert.equal(h.sender.listenerCount(name), 0)
  }
})

test('the tab row opens, switches and closes tabs, and every tab change reaches the pane', async () => {
  const calls = []
  let list = [{ id: 1, title: 'One', url: 'https://one.test/', active: true }]
  const h = createHarness({ tabs: {
    maxTabs: 10,
    listTabs: () => list,
    openTab: async () => calls.push(['new']),
    switchTab: (_session, id) => calls.push(['switch', id]),
    closeTab: async (_session, id) => calls.push(['close', id]),
    moveTab: (_session, id, index) => calls.push(['move', id, index]),
  } })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  const closed = await h.manager.tab({ threadId: 't1', action: 'new' })
  assert.deepEqual(closed.tabs, [])
  assert.deepEqual(calls, [])

  await h.manager.open({ threadId: 't1', url: 'one.test' })
  await h.manager.tab({ threadId: 't1', action: 'new' })
  await h.manager.tab({ threadId: 't1', action: 'switch', tabId: 1 })
  await h.manager.tab({ threadId: 't1', action: 'move', tabId: 1, index: 1 })
  const state = await h.manager.tab({ threadId: 't1', action: 'close', tabId: 2 })
  assert.deepEqual(calls, [['new'], ['switch', 1], ['move', 1, 1], ['close', 2]])
  assert.equal(state.maxTabs, 10)
  // The tab in use carries the title the pane tracks for its page.
  assert.deepEqual(state.tabs, [{ id: 1, title: 'Fake page', url: 'https://one.test/', active: true }])
  await assert.rejects(h.manager.tab({ threadId: 't1', action: 'reorder' }), /browser_preview_tab_action/)

  list = [...list, { id: 2, title: 'Two', url: 'https://two.test/', active: false }]
  const before = h.states().length
  h.events.emit('tabs', { key: 't1' })
  assert.equal(h.states().length, before + 1)
  assert.equal(h.states().at(-1).tabs.length, 2)
})

test('a tab the browser could not save shows in the pane, whether a page or the tab row opened it', async () => {
  const h = createHarness({ tabs: {
    maxTabs: 10,
    listTabs: () => [],
    openTab: async () => { throw Object.assign(new Error("Couldn't save the browser tabs, so no new tab was opened."), { code: 'browser_tabs_not_saved' }) },
  } })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  await h.manager.open({ threadId: 't1', url: 'one.test' })
  h.events.emit('tabs-not-saved', { key: 't1' })
  assert.equal(h.states().at(-1).error, 'browser_tabs_not_saved')
  await assert.rejects(h.manager.tab({ threadId: 't1', action: 'new' }), { code: 'browser_tabs_not_saved' })
  assert.deepEqual(previewFailure(Object.assign(new Error('x'), { code: 'browser_tabs_not_saved' })), { ok: false, error: 'browser_tabs_not_saved' })
  assert.deepEqual(previewFailure(new Error('other')), { ok: false, error: 'other' })
})

test('a picked file opens in the tab in use through the file opener, and a failure shows as the pane error', async () => {
  const files = []
  const h = createHarness({
    tabs: {
      openFile: async (session, root, relPath) => {
        files.push([session.key, root, relPath])
        if (relPath === 'broken.html') throw new Error('File not found: broken.html')
        session.page.address = `http://127.0.0.1:1/token/${relPath}`
      },
    },
  })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  const state = await h.manager.openLocalFile({ threadId: 't1', root: 'C:/site', relPath: 'mock/index.html' })
  assert.deepEqual(files, [['t1', 'C:/site', 'mock/index.html']])
  assert.equal(state.open, true)
  assert.equal(state.url, 'http://127.0.0.1:1/token/mock/index.html')
  assert.equal(state.error, '')
  const failed = await h.manager.openLocalFile({ threadId: 't1', root: 'C:/site', relPath: 'broken.html' })
  assert.equal(failed.error, 'File not found: broken.html')
})

test('a screenshot is taken of the tab in use, with its title; with no page there is none', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  assert.equal(await h.manager.capture({ threadId: 't1' }), null)
  await h.manager.open({ threadId: 't1', url: 'localhost:5173' })
  h.sessions.get('t1').page.screenshot = async (options) => Buffer.from(JSON.stringify(options))
  const shot = await h.manager.capture({ threadId: 't1' })
  assert.equal(shot.title, 'Fake page')
  assert.equal(shot.data.toString(), '{"type":"png"}')
})

test('leaving a thread and coming back keeps its tabs: ids, order and the tab in use', async () => {
  const calls = []
  const lists = {
    t1: [
      { id: 3, title: 'Three', url: 'https://three.test/', active: false },
      { id: 1, title: 'One', url: 'https://one.test/', active: true },
      { id: 2, title: 'Two', url: 'https://two.test/', active: false },
    ],
    t2: [{ id: 1, title: 'Other', url: 'https://other.test/', active: true }],
  }
  const h = createHarness({ tabs: {
    maxTabs: 10,
    listTabs: (session) => lists[session.key],
    openTab: async () => calls.push('new'),
    switchTab: () => calls.push('switch'),
    closeTab: async () => calls.push('close'),
    moveTab: () => calls.push('move'),
  } })
  const display = { width: 600, height: 400, scale: 1 }
  await h.manager.attach({ threadId: 't1', sender: h.sender, display })
  await h.manager.open({ threadId: 't1', url: 'one.test' })
  const before = h.manager.stateFor('t1').tabs.map(({ id, active }) => [id, active])
  await h.manager.detach({ threadId: 't1' })
  await h.manager.attach({ threadId: 't2', sender: h.sender, display })
  await h.manager.open({ threadId: 't2', url: 'other.test' })
  await h.manager.detach({ threadId: 't2' })
  const back = await h.manager.attach({ threadId: 't1', sender: h.sender, display })
  assert.deepEqual(back.tabs.map(({ id, active }) => [id, active]), before)
  assert.deepEqual(before, [[3, false], [1, true], [2, false]])
  assert.deepEqual(calls, [])
  assert.equal(h.sessions.has('t1'), true)
})

test('a thread with tabs saved from the last run gets them back when the panel attaches; the tab in use loads', async () => {
  const loads = []
  const h = createHarness({ tabs: {
    hasSavedTabs: async ({ threadId }) => threadId === 't1',
    loadRestoredTab: async (session) => { loads.push(session.key); return true },
    switchTab: () => {},
  } })
  const display = { width: 600, height: 400, scale: 1 }
  await h.manager.attach({ threadId: 't2', sender: h.sender, display })
  assert.equal(h.sessions.has('t2'), false, 'a thread without saved tabs starts no browser')
  await h.manager.detach({ threadId: 't2' })
  await h.manager.attach({ threadId: 't1', sender: h.sender, display })
  assert.equal(h.sessions.has('t1'), true)
  assert.deepEqual(loads, ['t1'])
  // Picking another tab loads it if it was restored and not loaded yet.
  await h.manager.tab({ threadId: 't1', action: 'switch', tabId: 2 })
  assert.deepEqual(loads, ['t1', 't1'])
})

test('after a failed load the pane shows the address that failed, not Chromium’s error page', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  await h.manager.open({ threadId: 't1', url: 'https://example.test/' })
  const session = h.sessions.get('t1')
  addSessionTab(session, session.page)
  session.page.emit('requestfailed', { isNavigationRequest: () => true, frame: () => session.page.mainFrame(), url: () => 'http://127.0.0.1:5199/app' })
  session.page.address = 'chrome-error://chromewebdata/'
  session.page.emit('framenavigated', session.page.mainFrame())
  await flush()
  assert.equal(h.states().at(-1).url, 'http://127.0.0.1:5199/app')
})

test('a load error leaves with the browser that showed it, so the empty pane has no stale banner', async () => {
  const h = createHarness()
  await h.manager.attach({ threadId: 't1', sender: h.sender, display: { width: 600, height: 400, scale: 1 } })
  await h.manager.open({ threadId: 't1', url: 'localhost:5174' })
  const page = h.sessions.get('t1').page
  const main = page.mainFrame()
  page.emit('requestfailed', { isNavigationRequest: () => true, frame: () => main, url: () => 'http://localhost:5174/', failure: () => ({ errorText: 'net::ERR_CONNECTION_REFUSED' }) })
  assert.match((await h.manager.attach({ threadId: 't1', sender: h.sender })).error, /ERR_CONNECTION_REFUSED/)
  h.sessions.delete('t1')
  h.events.emit('closed', { key: 't1' })
  await flush()
  await flush()
  const state = h.states().at(-1)
  assert.deepEqual([state.open, state.error], [false, ''])
})

test('the pane hears that its page is a PDF, which is known only after it loaded', async () => {
  const h = createHarness({ native: true })
  let pdf = false
  let tell = null
  let stopped = 0
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.open({ threadId: 't1', url: 'https://example.test/' })
  const { native } = h.sessions.get('t1')
  native.showsPdf = () => pdf
  native.onPageChange = (listener) => { tell = listener; return () => { stopped += 1 } }
  await h.manager.detach({ threadId: 't1' })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await flush()
  assert.equal(h.states().at(-1).pdf, false)
  pdf = true
  tell()
  assert.equal(h.states().at(-1).pdf, true)
  await h.manager.detach({ threadId: 't1' })
  assert.equal(stopped, 1)
})

test('the page is covered from the agent\'s first input until the pane says its turn ended', async () => {
  const h = createHarness({ native: true })
  await h.manager.attach({ threadId: 't1', sender: h.sender })
  await h.manager.open({ threadId: 't1', url: 'https://example.test/' })
  const session = h.sessions.get('t1')
  const looks = []
  session.native.setControl = (look) => { looks.push(look) }
  let inputs = 0
  session.noteAgentInput = () => { inputs += 1; session.agentControl = true; h.events.emit('tabs', { key: 't1' }) }
  const act = (action, options) => runBrowserContextEffect({ session, options, action, target: { kind: 'none' } }, async () => {})
  await act('navigate', {})
  await act('click', { actor: 'user' })
  assert.equal(inputs, 0)
  await act('click', {})
  assert.equal(inputs, 1)
  const last = () => h.sent.filter((entry) => entry.channel === 'browser-preview:state').at(-1).payload.agentControl
  assert.equal(last(), true)
  h.manager.setControl({ threadId: 't1', look: { message: 'Working' } })
  assert.equal(session.agentControl, true)
  h.events.emit('stop-turn', { key: 't1' })
  assert.deepEqual(h.sent.at(-1), { ...h.sent.at(-1), channel: 'browser-preview:stop-turn', payload: { threadId: 't1' } })
  h.manager.setControl({ threadId: 't1' })
  assert.deepEqual(looks, [{ message: 'Working' }, null])
  assert.equal(last(), false)
  h.manager.setControl({ threadId: 'other', look: {} })
})
