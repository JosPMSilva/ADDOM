import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createRequire } from 'node:module'

import { createNativeCdpBridge, listenNativeCdpBridge } from '../../src/main/tools/browser-native-bridge.mjs'
import { MAX_INLINE_UPLOAD_BYTES } from '../../src/main/tools/browser-tool-upload.mjs'

const flush = () => new Promise((resolve) => setImmediate(resolve))

function createFakeDebugger(results = {}) {
  const debuggerApi = new EventEmitter()
  debuggerApi.calls = []
  debuggerApi.sendCommand = async (method, params, sessionId) => {
    debuggerApi.calls.push(sessionId ? [method, params, sessionId] : [method, params])
    const result = results[method]
    return typeof result === 'function' ? await result(params) : (result || {})
  }
  debuggerApi.sent = (method) => debuggerApi.calls.filter(([name]) => name === method)
  return debuggerApi
}

function createClient(bridge) {
  const client = { messages: [], closed: null }
  const binding = bridge.connect({
    send: (text) => client.messages.push(JSON.parse(text)),
    close: (code, reason) => { client.closed = { code, reason } },
  })
  let nextId = 1
  client.binding = binding
  client.send = async (method, params = {}, sessionId = '') => {
    const id = nextId++
    await binding.receive(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    const reply = client.messages.find((message) => message.id === id)
    if (reply.error) throw new Error(reply.error.message)
    return reply.result
  }
  client.events = (method) => client.messages.filter((message) => message.method === method)
  return client
}

function addPage(bridge, targetId = 'T1', extra = {}) {
  const debuggerApi = createFakeDebugger(extra.results)
  const target = bridge.addTarget({ targetId, debugger: debuggerApi, describe: () => ({ title: `Page ${targetId}`, url: 'http://127.0.0.1/' }), ...extra.options })
  return { debuggerApi, target }
}

test('auto-attach announces each page before the reply, with its real id', async () => {
  const bridge = createNativeCdpBridge({ version: { product: 'Chrome/1', userAgent: 'ADDOM/1.0 Browser Tool' } })
  const { target } = addPage(bridge)
  const client = createClient(bridge)

  assert.equal((await client.send('Browser.getVersion')).userAgent, 'ADDOM/1.0 Browser Tool')
  assert.deepEqual(client.events('Target.attachedToTarget'), [], 'nothing is announced before auto-attach')
  await client.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  const attached = client.messages.findIndex((message) => message.method === 'Target.attachedToTarget')
  const reply = client.messages.findIndex((message) => message.id === 2)
  assert.ok(attached >= 0 && attached < reply)
  const { params } = client.messages[attached]
  assert.equal(params.sessionId, target.sessionId)
  assert.equal(params.targetInfo.targetId, 'T1')
  assert.equal(params.targetInfo.title, 'Page T1')
  assert.equal(params.waitingForDebugger, false)
  assert.deepEqual((await client.send('Target.getTargets')).targetInfos.map((info) => info.targetId), ['T1'])
})

test('commands reach the page debugger and events come back on the page session and its aliases', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge, 'T1', { results: { 'Runtime.evaluate': { result: { value: 2 } } } })
  const client = createClient(bridge)
  await client.send('Target.setAutoAttach', { autoAttach: true })

  assert.deepEqual(await client.send('Runtime.evaluate', { expression: '1+1' }, target.sessionId), { result: { value: 2 } })
  assert.deepEqual(debuggerApi.sent('Runtime.evaluate'), [['Runtime.evaluate', { expression: '1+1' }]])

  const { sessionId: alias } = await client.send('Target.attachToTarget', { targetId: 'T1', flatten: true })
  assert.notEqual(alias, target.sessionId)
  debuggerApi.emit('message', {}, 'Page.loadEventFired', { timestamp: 1 })
  assert.deepEqual(client.events('Page.loadEventFired').map((event) => event.sessionId).sort(), [alias, target.sessionId].sort())

  // An extra session shares the page's debugger, so disabling a domain there must not disable it.
  assert.deepEqual(await client.send('Network.disable', {}, alias), {})
  assert.equal(debuggerApi.sent('Network.disable').length, 0)
  await client.send('Network.disable', {}, target.sessionId)
  assert.equal(debuggerApi.sent('Network.disable').length, 1)

  assert.deepEqual(await client.send('Target.detachFromTarget', { sessionId: alias }), {})
  await assert.rejects(client.send('Target.detachFromTarget', { sessionId: target.sessionId }), /close the page instead/)
  await assert.rejects(client.send('Runtime.evaluate', {}, alias), /No session/)
})

test('frames and workers in their own process are routed by their child session', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi } = addPage(bridge)
  const client = createClient(bridge)
  await client.send('Target.setAutoAttach', { autoAttach: true })

  debuggerApi.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'child-1', targetInfo: { type: 'iframe' } })
  debuggerApi.emit('message', {}, 'Runtime.consoleAPICalled', { type: 'log' }, 'child-1')
  assert.equal(client.events('Runtime.consoleAPICalled')[0].sessionId, 'child-1')
  await client.send('Runtime.enable', {}, 'child-1')
  assert.deepEqual(debuggerApi.sent('Runtime.enable'), [['Runtime.enable', {}, 'child-1']])

  debuggerApi.emit('message', {}, 'Target.detachedFromTarget', { sessionId: 'child-1' })
  await assert.rejects(client.send('Runtime.enable', {}, 'child-1'), /No session/)
})

test('a preset larger than the box renders sharp and scaled, and input lands where it was aimed', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge)
  const client = createClient(bridge)
  await bridge.resize({ width: 960, height: 540 })

  await client.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }, target.sessionId)
  const [, applied] = debuggerApi.sent('Emulation.setDeviceMetricsOverride').at(-1)
  assert.equal(applied.width, 1920)
  assert.equal(applied.height, 1080)
  assert.equal(applied.deviceScaleFactor, 0, 'the screen pixel ratio is kept')
  assert.equal(applied.dontSetVisibleSize, true, 'native bounds stay authoritative across preset changes')
  assert.equal(applied.scale, 0.5)
  assert.equal(bridge.scaleOf('T1'), 0.5)

  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 400, y: 300, button: 'left' }, target.sessionId)
  assert.deepEqual(debuggerApi.sent('Input.dispatchMouseEvent')[0][1], { type: 'mousePressed', x: 200, y: 150, button: 'left' })
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 60 }] }, target.sessionId)
  assert.deepEqual(debuggerApi.sent('Input.dispatchTouchEvent')[0][1].touchPoints, [{ x: 50, y: 30 }])
  await client.send('Input.insertText', { text: 'hi' }, target.sessionId)
  assert.deepEqual(debuggerApi.sent('Input.insertText')[0][1], { text: 'hi' })

  // A preset that fits is drawn at full size.
  await client.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 450, deviceScaleFactor: 1, mobile: false }, target.sessionId)
  assert.equal(debuggerApi.sent('Emulation.setDeviceMetricsOverride').at(-1)[1].scale, 1)

  // Playwright's window resize is answered with the box, never applied.
  assert.deepEqual((await client.send('Browser.getWindowForTarget', {}, target.sessionId)).bounds.width, 960)
  assert.deepEqual(await client.send('Browser.setWindowBounds', { windowId: 1, bounds: { width: 10 } }, target.sessionId), {})
})

test('in fit mode the page has no emulated size, so it follows its view like a browser tab', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge)
  const client = createClient(bridge)
  await bridge.resize({ width: 900, height: 700 })
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }, target.sessionId)
  assert.equal(debuggerApi.sent('Emulation.setDeviceMetricsOverride').length, 1)

  // Fitting drops the fixed size; sizes Playwright asks for meanwhile are kept, not applied.
  await bridge.setFit(true)
  assert.equal(debuggerApi.sent('Emulation.clearDeviceMetricsOverride').length, 1)
  await client.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 480, deviceScaleFactor: 1, mobile: false }, target.sessionId)
  await bridge.resize({ width: 960, height: 720 })
  assert.equal(debuggerApi.sent('Emulation.setDeviceMetricsOverride').length, 1)
  assert.equal(debuggerApi.sent('Emulation.clearDeviceMetricsOverride').length, 1, 'nothing to clear twice')
  assert.equal(bridge.scaleOf('T1'), 1)
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 200 }, target.sessionId)
  assert.deepEqual(debuggerApi.sent('Input.dispatchMouseEvent')[0][1], { type: 'mouseMoved', x: 300, y: 200 })

  // Leaving fit applies the last size asked for, and a fixed size is scaled into the box.
  await bridge.setFit(false)
  const [, kept] = debuggerApi.sent('Emulation.setDeviceMetricsOverride').at(-1)
  assert.deepEqual([kept.width, kept.height, kept.scale], [640, 480, 1])
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }, target.sessionId)
  await bridge.resize({ width: 480, height: 270 })
  const [, fixed] = debuggerApi.sent('Emulation.setDeviceMetricsOverride').at(-1)
  assert.deepEqual([fixed.width, fixed.height, fixed.scale], [1920, 1080, 0.25])
})

test('screenshots run inside the host capture hook', async () => {
  const bridge = createNativeCdpBridge()
  const hooks = []
  const { debuggerApi, target } = addPage(bridge, 'T1', {
    results: { 'Page.captureScreenshot': { data: 'AAAA' } },
    options: { whileCapturing: async (run) => { hooks.push('start'); const result = await run(); hooks.push('end'); return result } },
  })
  const client = createClient(bridge)
  assert.deepEqual(await client.send('Page.captureScreenshot', { format: 'jpeg' }, target.sessionId), { data: 'AAAA' })
  assert.deepEqual(hooks, ['start', 'end'])
  assert.equal(debuggerApi.sent('Page.captureScreenshot').length, 1)
})

test('a clip too tall to capture is taken in full-resolution strips and joined', async () => {
  // mf1 2026-10-28: minimized, a 10,967 CSS px page at 1.5 DPR (16,450 device px) failed full-page and element shots.
  const stitched = []
  const bridge = createNativeCdpBridge({
    stitchImages: (parts, options) => { stitched.push({ parts: parts.map(String), options }); return Buffer.from('JOINED') },
  })
  const { debuggerApi, target } = addPage(bridge, 'T1', {
    results: {
      // Live, the layout metrics gave 625 / 416.67 = 1.4999996, which no strip height matches.
      'Page.getLayoutMetrics': { visualViewport: { clientWidth: 625 }, cssVisualViewport: { clientWidth: 416.66668701171875 } },
      'Runtime.evaluate': { result: { type: 'number', value: 1.5 } },
      'Page.captureScreenshot': (params) => {
        if (params.clip && params.clip.height * params.clip.scale * 1.5 > 16384) throw new Error('Unable to capture screenshot')
        return { data: Buffer.from(`y${params.clip.y}`).toString('base64') }
      },
    },
    options: { whileCapturing: (run) => run() },
  })
  const client = createClient(bridge)
  const clip = { x: 0, y: 40, width: 432, height: 10967, scale: 1 }
  const shot = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: true, clip }, target.sessionId)
  assert.equal(Buffer.from(shot.data, 'base64').toString(), 'JOINED')
  const strips = debuggerApi.sent('Page.captureScreenshot').slice(1).map(([, params]) => params)
  // 10,922 CSS px is the tallest strip under 16,384 device px that covers whole device rows.
  assert.deepEqual(strips.map((params) => [params.clip.y, params.clip.height, params.clip.scale]), [[40, 10922, 1], [10962, 45, 1]])
  assert.ok(strips.every((params) => params.format === 'png' && params.quality === undefined && params.captureBeyondViewport === true))
  assert.deepEqual(stitched, [{ parts: ['y40', 'y10962'], options: { format: 'jpeg', quality: 70 } }])

  // Other failures, and failures without a clip, are not retried.
  const plain = addPage(bridge, 'T2', { results: { 'Page.captureScreenshot': () => { throw new Error('Unable to capture screenshot') } },
    options: { whileCapturing: (run) => run() } })
  await assert.rejects(client.send('Page.captureScreenshot', { format: 'png' }, plain.target.sessionId), /Unable to capture screenshot/)
  assert.equal(plain.debuggerApi.sent('Page.captureScreenshot').length, 1)
})

test('new pages open blank only, closing goes through the host, and permissions stay denied', async () => {
  const created = []
  const closed = []
  let bridge
  bridge = createNativeCdpBridge({
    createTarget: async () => {
      const { target } = addPage(bridge, `N${created.length + 1}`)
      created.push(target.targetId)
      return target
    },
    closeTarget: async (targetId) => { closed.push(targetId); return true },
  })
  const client = createClient(bridge)
  await client.send('Target.setAutoAttach', { autoAttach: true })

  await assert.rejects(client.send('Target.createTarget', { url: 'https://example.com/' }), /about:blank/)
  assert.deepEqual(created, [])
  assert.deepEqual(await client.send('Target.createTarget', { url: 'about:blank' }), { targetId: 'N1' })
  assert.equal(client.events('Target.attachedToTarget').length, 1)
  assert.deepEqual(await client.send('Target.closeTarget', { targetId: 'N1' }), { success: true })
  assert.deepEqual(closed, ['N1'])

  assert.ok(bridge.removeTarget('N1'))
  assert.equal(client.events('Target.detachedFromTarget')[0].params.targetId, 'N1')
  await assert.rejects(client.send('Browser.grantPermissions', { permissions: ['geolocation'] }), /denies every permission/)
  await assert.rejects(client.send('SystemInfo.getInfo'), /not available in the ADDOM browser panel/)
  assert.deepEqual(await client.send('Browser.setDownloadBehavior', { behavior: 'allow' }), {})
})

test('one client at a time; malformed messages are dropped and a new client starts fresh', async () => {
  const bridge = createNativeCdpBridge()
  addPage(bridge)
  const first = createClient(bridge)
  const second = createClient(bridge)
  assert.equal(second.binding, null)
  assert.equal(second.closed.code, 1008)

  await first.binding.receive('{not json')
  await first.binding.receive(JSON.stringify({ id: 'x', method: 'Browser.getVersion' }))
  await first.binding.receive(JSON.stringify({ id: 1 }))
  assert.deepEqual(first.messages, [])

  await first.send('Target.setAutoAttach', { autoAttach: true })
  first.binding.disconnect()
  const third = createClient(bridge)
  assert.ok(third.binding)
  await third.send('Target.setAutoAttach', { autoAttach: true })
  assert.equal(third.events('Target.attachedToTarget').length, 1, 'pages are announced again to the new client')
})

test('the socket serves loopback only, behind a random path, and refuses web pages', async (t) => {
  const { ws: WebSocket } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle')
  const bridge = createNativeCdpBridge({ version: { product: 'Chrome/1' } })
  const server = await listenNativeCdpBridge(bridge)
  t.after(() => server.close())
  const url = new URL(server.endpoint)
  assert.equal(url.hostname, '127.0.0.1')
  assert.match(url.pathname, /^\/devtools\/browser\/[0-9a-f]{48}$/)

  const refused = async (endpoint, options) => {
    const socket = new WebSocket(endpoint, options)
    const outcome = await new Promise((resolve) => {
      socket.once('open', () => resolve('open'))
      socket.once('error', () => resolve('refused'))
    })
    socket.terminate()
    return outcome
  }
  assert.equal(await refused(server.endpoint, { origin: 'http://127.0.0.1:5173' }), 'refused')
  assert.equal(await refused(`ws://127.0.0.1:${url.port}/devtools/browser/guess`), 'refused')

  const socket = new WebSocket(server.endpoint)
  await once(socket, 'open')
  socket.send(JSON.stringify({ id: 1, method: 'Browser.getVersion' }))
  const [raw] = await once(socket, 'message')
  assert.equal(JSON.parse(String(raw)).result.product, 'Chrome/1')
  socket.close()
  await flush()
})

test('a host target descriptor is announced once, with its registered session', async () => {
  let bridge
  bridge = createNativeCdpBridge({ createTarget: async () => {
    addPage(bridge, 'NEW')
    return { targetId: 'NEW' }
  } })
  const client = createClient(bridge)
  await client.send('Target.setAutoAttach', { autoAttach: true })
  assert.deepEqual(await client.send('Target.createTarget', { url: 'about:blank' }), { targetId: 'NEW' })
  const events = client.events('Target.attachedToTarget')
  assert.equal(events.length, 1)
  assert.match(events[0].params.sessionId, /^S/)
})

test('page and child sessions cannot escape the owned target and browser surface', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge, 'OWNED')
  const client = createClient(bridge)
  const { sessionId: alias } = await client.send('Target.attachToTarget', { targetId: 'OWNED' })
  debuggerApi.emit('message', {}, 'Target.attachedToTarget', {
    sessionId: 'child-1', targetInfo: { targetId: 'IFRAME', type: 'iframe', title: 'Frame', url: 'https://example.com/frame' },
  })
  for (const sessionId of [target.sessionId, alias, 'child-1']) {
    assert.deepEqual((await client.send('Target.getTargets', {}, sessionId)).targetInfos.map((info) => info.targetId), ['OWNED'])
    assert.equal((await client.send('Target.getTargetInfo', {}, sessionId)).targetInfo.targetId, sessionId === 'child-1' ? 'IFRAME' : 'OWNED')
    for (const method of ['Target.getTargetInfo', 'Target.attachToTarget', 'Target.closeTarget', 'Target.autoAttachRelated']) {
      await assert.rejects(client.send(method, { targetId: 'FOREIGN', flatten: true }, sessionId), /No page|not available/)
    }
    await assert.rejects(client.send('Browser.close', {}, sessionId), /not available/)
    await assert.rejects(client.send('Target.setDiscoverTargets', { discover: true }, sessionId), /not available/)
    await client.send('Target.setAutoAttach', { autoAttach: true, flatten: true }, sessionId)
  }
  assert.equal(debuggerApi.sent('Target.getTargets').length, 0)
  assert.equal(debuggerApi.sent('Target.closeTarget').length, 0)
  assert.equal(debuggerApi.sent('Browser.close').length, 0)
  assert.equal(debuggerApi.sent('Target.setAutoAttach').length, 3, 'related frame/worker discovery still reaches Chromium')
})

test('closing a target detaches each alias on its parent session before the page', async () => {
  const bridge = createNativeCdpBridge()
  const { target } = addPage(bridge, 'OWNED')
  const client = createClient(bridge)
  await client.send('Target.setAutoAttach', { autoAttach: true })
  const root = (await client.send('Target.attachToBrowserTarget')).sessionId
  const { sessionId: alias } = await client.send('Target.attachToTarget', { targetId: 'OWNED', flatten: true }, root)
  const { sessionId: nested } = await client.send('Target.attachToTarget', { targetId: 'OWNED', flatten: true }, alias)
  bridge.removeTarget('OWNED')
  assert.deepEqual(client.events('Target.detachedFromTarget').map(({ sessionId, params }) => [sessionId || '', params.sessionId]), [
    [alias, nested], [root, alias], ['', target.sessionId],
  ])
})


test('related child detach is forwarded to its own parent while unknown sessions are refused', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge)
  const client = createClient(bridge)
  debuggerApi.emit('message', {}, 'Target.attachedToTarget', {
    sessionId: 'child-1', targetInfo: { targetId: 'IFRAME', type: 'iframe' },
  })
  debuggerApi.emit('message', {}, 'Target.attachedToTarget', {
    sessionId: 'child-2', targetInfo: { targetId: 'WORKER', type: 'worker' },
  }, 'child-1')
  assert.equal((await client.send('Target.getTargetInfo', { targetId: 'IFRAME' }, target.sessionId)).targetInfo.type, 'iframe')
  await client.send('Target.detachFromTarget', { sessionId: 'child-1' }, target.sessionId)
  await client.send('Target.detachFromTarget', { sessionId: 'child-2' }, 'child-1')
  assert.deepEqual(debuggerApi.sent('Target.detachFromTarget'), [
    ['Target.detachFromTarget', { sessionId: 'child-1' }],
    ['Target.detachFromTarget', { sessionId: 'child-2' }, 'child-1'],
  ])
  await assert.rejects(client.send('Target.detachFromTarget', { sessionId: 'FOREIGN' }, target.sessionId), /Only extra sessions/)
})


test('child browser-window commands see only the virtual pane and never mutate the host window', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge)
  const client = createClient(bridge)
  await bridge.resize({ width: 800, height: 600 })
  debuggerApi.emit('message', {}, 'Target.attachedToTarget', {
    sessionId: 'child-window', targetInfo: { targetId: 'IFRAME', type: 'iframe' },
  })
  const expected = { left: 0, top: 0, width: 800, height: 600, windowState: 'normal' }
  for (const sessionId of [target.sessionId, 'child-window']) {
    assert.deepEqual(await client.send('Browser.getWindowForTarget', { targetId: 'HOST' }, sessionId), { windowId: 1, bounds: expected })
    assert.deepEqual(await client.send('Browser.getWindowBounds', { windowId: 99 }, sessionId), { bounds: expected })
    assert.deepEqual(await client.send('Browser.setWindowBounds', { windowId: 99, bounds: { windowState: 'minimized' } }, sessionId), {})
  }
  for (const method of ['Browser.getWindowForTarget', 'Browser.getWindowBounds', 'Browser.setWindowBounds']) {
    assert.equal(debuggerApi.sent(method).length, 0)
  }
})


test('page aliases and child sessions cannot access host Storage or SystemInfo domains', async () => {
  const bridge = createNativeCdpBridge()
  const { debuggerApi, target } = addPage(bridge)
  const client = createClient(bridge)
  const { sessionId: alias } = await client.send('Target.attachToTarget', { targetId: target.targetId })
  debuggerApi.emit('message', {}, 'Target.attachedToTarget', {
    sessionId: 'child-storage', targetInfo: { targetId: 'IFRAME', type: 'iframe' },
  })
  const commands = [
    ['Storage.getCookies', {}],
    ['Storage.setCookies', { cookies: [{ name: 'host', value: 'changed', url: 'https://example.com' }] }],
    ['Storage.clearCookies', {}],
    ['Storage.clearDataForOrigin', { origin: 'https://example.com', storageTypes: 'all' }],
    ['SystemInfo.getInfo', {}],
    ['SystemInfo.getProcessInfo', {}],
  ]
  for (const sessionId of [target.sessionId, alias, 'child-storage']) {
    for (const [method, params] of commands) {
      await assert.rejects(client.send(method, params, sessionId), /not available in the ADDOM browser panel/)
    }
  }
  for (const [method] of commands) assert.equal(debuggerApi.sent(method).length, 0)
})

test('the connection carries the largest file sent as bytes, and its end is reported', async (t) => {
  const { ws: WebSocket } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle')
  let lost = 0
  let reportLost
  const ended = new Promise((resolve) => { reportLost = resolve })
  const server = await listenNativeCdpBridge(createNativeCdpBridge({ version: { product: 'Chrome/1' } }), { onLost: () => { lost += 1; reportLost() } })
  t.after(() => server.close())
  const socket = new WebSocket(server.endpoint)
  await once(socket, 'open')
  const data = 'A'.repeat(Math.ceil(MAX_INLINE_UPLOAD_BYTES / 3) * 4)
  socket.send(JSON.stringify({ id: 1, method: 'Browser.getVersion', params: { data } }))
  const [raw] = await once(socket, 'message')
  assert.equal(JSON.parse(String(raw)).id, 1)
  assert.equal(lost, 0)
  socket.close()
  await ended
  assert.equal(lost, 1)
})
