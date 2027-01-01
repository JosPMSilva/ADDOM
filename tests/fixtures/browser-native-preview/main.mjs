// Electron main for browser-native-preview.test.mjs: drives the real native host, bridge and
// browser tool against two loopback servers and prints one RESULT line of JSON.
import dgram from 'node:dgram'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { app, BaseWindow, BrowserWindow, nativeImage, session as electronSession } from 'electron'

const profile = process.argv.find((arg) => arg.startsWith('--profile='))?.slice('--profile='.length)
if (profile) app.setPath('userData', profile)
app.disableHardwareAcceleration()

const tools = new URL('../../../src/main/tools/', import.meta.url)
const results = {}
const record = (key, value) => { results[key] = value }

async function waitForTabState(field, ready) {
  const deadline = Date.now() + 10_000
  while (!ready()) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${field} after 10000 ms`)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

function serve(name, handler) {
  const hits = []
  const server = http.createServer((req, res) => {
    hits.push(req.url)
    handler(req, res)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ name, hits, server, origin: `http://127.0.0.1:${server.address().port}` })
  }))
}

function html(res, body) {
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(body)
}

// The colour at a CSS point of a capture of a page `cssWidth` wide.
function pixelAt(buffer, x, y, cssWidth) {
  const image = nativeImage.createFromBuffer(buffer)
  const { width } = image.getSize()
  const scale = width / cssWidth
  const bitmap = image.toBitmap()
  const offset = (Math.floor(y * scale) * width + Math.floor(x * scale)) * 4
  return [bitmap[offset + 2], bitmap[offset + 1], bitmap[offset]]
}

function centerPixel(buffer) {
  const image = nativeImage.createFromBuffer(buffer)
  const { width, height } = image.getSize()
  const bitmap = image.toBitmap()
  const offset = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4
  return { width, height, rgb: [bitmap[offset + 2], bitmap[offset + 1], bitmap[offset]] }
}

app.whenReady().then(async () => {
  const outside = await serve('outside', (_req, res) => html(res, '<title>LEAKED</title>leaked'))
  const site = await serve('site', (req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: `${outside.origin}/via-redirect` })
      return res.end()
    }
    // A plain file server: no cache rule, only the file's date, so the browser may keep its copy.
    if (req.url.startsWith('/plain')) {
      const css = req.url.endsWith('.css')
      res.writeHead(200, { 'content-type': css ? 'text/css' : 'text/html', 'last-modified': new Date(Date.now() - 30 * 86_400_000).toUTCString() })
      return res.end(css ? `p{width:${site.version}px}` : `<title>v${site.version}</title><link rel="stylesheet" href="/plain.css"><p>x</p>`)
    }
    if (req.url === '/tab') return html(res, '<title>Tab</title><p>tab</p>')
    if (req.url === '/card') return html(res, `<title>Card</title><style>html,body{margin:0;background:#fff}</style>
      <div style="position:absolute;left:20px;top:20px;width:400px;height:300px;background:rgb(220,20,20)"></div>`)
    if (req.url === '/frames') return html(res, site.framesPage || '')
    html(res, `<title>Fixture</title>
      <style>html,body{margin:0;background:rgb(10,200,30)} button{position:absolute;width:200px;height:100px}</style>
      <button id="left" style="left:100px;top:100px" onclick="document.title='left'">left</button>
      <button id="right" style="left:1500px;top:800px" onclick="document.title='right'">right</button>
      <a id="out-link" href="${outside.origin}/via-link" target="_blank" style="position:absolute;left:0;top:300px">out</a>
      <a id="redirect" href="/redirect" style="position:absolute;left:0;top:340px">redirect</a>
      <button id="out-open" style="left:0;top:400px;width:80px;height:30px" onclick="window.w=window.open('${outside.origin}/via-open')">open out</button>
      <button id="tab-open" style="left:0;top:450px;width:80px;height:30px" onclick="window.w=window.open('/tab')">open tab</button>`)
  })

  const window = new BrowserWindow({ width: 1000, height: 800, show: false })
  await window.loadURL('data:text/html,<title>host</title>')
  const initialWindows = BaseWindow.getAllWindows().length
  const initialClosedListeners = window.listenerCount('closed')
  const { createNativeBrowserHost } = await import(new URL('browser-native-host.mjs', tools))
  const browserTool = await import(new URL('browser-tool.mjs', tools))
  const policy = await import(new URL('browser-tool-policy.mjs', tools))
  const binding = await import(new URL('browser-tool-origin-binding.mjs', tools))
  browserTool.registerNativeBrowserHost((options) => createNativeBrowserHost({ ...options, window }))

  try {
    const one = await browserTool.openBrowserToolPage({ threadId: 'one' }, { viewport: { width: 1920, height: 1080 } })
    const two = await browserTool.openBrowserToolPage({ threadId: 'two' }, { viewport: { width: 800, height: 600 } })
    record('native', Boolean(one.native && two.native))
    record('views', window.contentView.children.length)

    await one.page.goto(`${site.origin}/`)
    await one.page.evaluate(() => { localStorage.setItem('k', 'one'); document.cookie = 'c=one' })
    await two.page.goto(`${site.origin}/`)
    record('isolated', await two.page.evaluate(() => [localStorage.getItem('k'), document.cookie]))
    record('approvedScript', await browserTool.browserAction('', { action: 'execute_js',
      code: 'window.approvedCalls = (window.approvedCalls || 0) + 1; return await Promise.resolve(window.approvedCalls)' }, {
      threadId: 'one', browserActionApproval: { action: 'execute_js', targetOrigin: site.origin, documentIdentity: await binding.browserDocumentIdentity(one.page) },
    }))
    record('driftedScript', await browserTool.browserAction('', { action: 'execute_js', code: 'document.title = "wrong"' }, {
      threadId: 'one', browserActionApproval: { action: 'execute_js', targetOrigin: outside.origin, documentIdentity: await binding.browserDocumentIdentity(one.page) },
    }).then(() => 'allowed', () => 'refused'))

    const localEdits = []
    for (site.version of [1, 2]) {
      await browserTool.browserAction('', { action: 'navigate', url: `${site.origin}/plain` }, { threadId: 'two' })
      await two.page.waitForLoadState('load')
      localEdits.push(await two.page.evaluate(() => [document.title, document.querySelector('p').offsetWidth]))
    }
    record('localEdits', localEdits)

    const extraPage = await one.context.newPage()
    record('createdPage', await extraPage.evaluate(() => location.href))
    const extraAlias = await one.context.newCDPSession(extraPage)
    await extraPage.close()
    record('closedPageAlias', await extraAlias.send('Runtime.evaluate', { expression: '1' }).then(() => 'allowed', () => 'refused'))

    // A preset larger than the pane draws scaled; clicks still land where Playwright aims.
    const cdp = await one.context.newCDPSession(one.page)
    // A page's debugger must not reach the app/default profile through browser-wide
    // Storage commands; its own partition continues to hold its ordinary page cookies.
    await electronSession.defaultSession.cookies.set({ url: site.origin, name: 'COOKIE_D91_APP_PROFILE', value: 'fixture-only' })
    record('defaultStorageRead', await cdp.send('Storage.getCookies').then(() => 'allowed', () => 'refused'))
    record('defaultStorageClear', await cdp.send('Storage.clearCookies').then(() => 'allowed', () => 'refused'))
    const appCookies = await electronSession.defaultSession.cookies.get({ url: site.origin, name: 'COOKIE_D91_APP_PROFILE' })
    record('defaultCookieIntact', appCookies.some((cookie) => cookie.value === 'fixture-only'))
    record('ownCookiesIntact', await one.page.evaluate(() => document.cookie))
    one.native.show((await cdp.send('Target.getTargetInfo')).targetInfo.targetId)
    const foreignCdp = await two.context.newCDPSession(two.page)
    const foreignTarget = (await foreignCdp.send('Target.getTargetInfo')).targetInfo.targetId
    const visibleTargets = await cdp.send('Target.getTargets')
    record('foreignTargetHidden', !visibleTargets.targetInfos.some((target) => target.targetId === foreignTarget))
    record('foreignTargetClose', await cdp.send('Target.closeTarget', { targetId: foreignTarget }).then(() => 'allowed', () => 'refused'))
    record('foreignPageAlive', !two.page.isClosed())
    await foreignCdp.detach()
    await cdp.detach()
    record('aliasDetachPageAlive', !one.page.isClosed())
    await one.native.setSurface({ x: 0, y: 0, width: 800, height: 450, mode: 'live' })
    record('liveViews', window.contentView.children.length)
    await one.page.click('#right')
    await one.page.click('#left')
    record('scaledClicks', await one.page.title())
    record('innerSize', await one.page.evaluate(() => [innerWidth, innerHeight]))
    const shot = await one.page.screenshot({ type: 'jpeg' })
    record('scaledShot', centerPixel(shot))
    record('cssShot', centerPixel(one.native.cssScreenshot(shot, one.viewport)))
    // The 1920x1080 preset is drawn scaled into the 800x450 box. A capture taken off the box's
    // own texture repeats the page with that period; one card must appear exactly once.
    await one.page.goto(`${site.origin}/card`)
    const cardShots = {}
    for (const [name, input] of [['full', { full_page: true }], ['view', {}]]) {
      const taken = await browserTool.browserAction('', { action: 'screenshot', ...input },
        { threadId: 'one', browserActionApproval: { action: 'screenshot', targetOrigin: site.origin } })
      const png = fs.readFileSync(String(taken.filepath))
      const { width, height } = nativeImage.createFromBuffer(png).getSize()
      cardShots[name] = { ratio: width / height, card: pixelAt(png, 220, 170, 1920),
        boxRight: pixelAt(png, 220 + 800, 170, 1920), boxBelow: pixelAt(png, 220, 170 + 450, 1920) }
    }
    record('cardShots', cardShots)
    await one.page.goto(site.origin)

    await one.native.setSurface({ mode: 'hidden' })
    record('hiddenViews', window.contentView.children.length)
    const started = Date.now()
    const hidden = centerPixel(await one.page.screenshot({ type: 'jpeg' }))
    record('hiddenShot', { ...hidden, ms: Date.now() - started })

    await one.native.setSurface({ x: 0, y: 0, width: 800, height: 450, mode: 'covered' })
    const still = await one.native.snapshot()
    record('snapshot', still ? centerPixel(Buffer.from(still.split(',')[1], 'base64')) : null)

    // Fit: a size equal to the box is no emulation, and the page follows the box live.
    one.native.setFit(true)
    await one.native.setSurface({ x: 0, y: 0, width: 900, height: 700, mode: 'live' })
    await browserTool.setBrowserToolViewport(one, one.native.size(), { source: 'preview', fit: true })
    await one.page.waitForFunction(() => innerWidth === 900, null, { timeout: 5000 }).catch(() => {})
    record('fitSize', await one.page.evaluate(() => [innerWidth, innerHeight]))
    await one.native.setSurface({ x: 0, y: 0, width: 960, height: 720, mode: 'live' })
    await one.page.waitForFunction(() => innerWidth === 960, null, { timeout: 5000 }).catch(() => {})
    record('fitLive', await one.page.evaluate(() => [innerWidth, innerHeight]))

    // Use the real preview manager and browser-tool boundary, not only the bridge.
    const { createBrowserPreviewManager } = await import(new URL('browser-preview.mjs', tools))
    const panelFrames = []
    const manager = createBrowserPreviewManager({
      send: (_sender, channel, payload) => { if (channel === 'browser-preview:frame') panelFrames.push(payload) }, events: browserTool.browserToolSessionEvents,
      getSession: browserTool.getBrowserToolSession, openPage: browserTool.openBrowserToolPage,
      setViewport: browserTool.setBrowserToolViewport, classifyUrl: policy.classifyUrl,
    })
    await manager.attach({ threadId: 'one', sender: new EventEmitter(), display: { width: 960, height: 720 } })
    await manager.setSurface({ threadId: 'one', x: 0, y: 0, width: 800, height: 180, mode: 'live' })
    await manager.changeViewport({ threadId: 'one', preset: 'fit' })
    // In fit mode the page follows the box as the native view resizes, as for fitSize above.
    await one.page.waitForFunction(() => innerWidth === 800 && innerHeight === 180, null, { timeout: 5000 }).catch(() => {})
    record('smallFitActual', await one.page.evaluate(() => [innerWidth, innerHeight]))
    record('smallFitCached', one.page.viewportSize())
    record('smallFitReported', one.viewport)
    const smallShot = await one.page.screenshot({ type: 'jpeg' })
    record('smallFitShot', centerPixel(one.native.cssScreenshot(smallShot, one.viewport)))
    await browserTool.browserAction('', { action: 'set_viewport', preset: 'phone' }, { threadId: 'one' })
    record('agentPresetActual', await one.page.evaluate(() => [innerWidth, innerHeight]))
    record('agentPresetState', manager.stateFor('one').preset)
    await manager.setSurface({ threadId: 'one', x: 0, y: 0, width: 700, height: 450, mode: 'live' })
    record('presetAfterResize', await one.page.evaluate(() => [innerWidth, innerHeight]))
    await manager.changeViewport({ threadId: 'one', preset: 'fit' })
    await one.page.waitForFunction(() => innerWidth === 700 && innerHeight === 450, null, { timeout: 2000 }).catch(() => {})
    record('fitAfterPreset', await one.page.evaluate(() => [innerWidth, innerHeight]))
    // A recording films this page, off screen at the video's size, and the pane shows its pictures.
    // Pictures only: the video file would need Playwright's ffmpeg.
    const { startSessionRecording, stopSessionRecording } = await import(new URL('browser-tool-recording.mjs', tools))
    const filmed = one.page
    const startScreencast = filmed.screencast.start.bind(filmed.screencast)
    let filmedFrames = 0
    filmed.screencast.start = ({ onFrame, size }) => startScreencast({ size, onFrame: (frame) => { filmedFrames += 1; onFrame(frame) } })
    await filmed.evaluate(() => { window.kept = 'yes' })
    await startSessionRecording(one, { viewport: { width: 1280, height: 800 },
      onStarted: (session) => browserTool.browserToolSessionEvents.emit('recording-started', { key: session.key }) })
    await waitForTabState('a recorded picture in the pane', () => panelFrames.length > 0)
    const picture = nativeImage.createFromBuffer(Buffer.from(panelFrames[0].data, 'base64')).getSize()
    record('recordedPicture', [panelFrames[0].width, panelFrames[0].height, picture.width, picture.height])
    record('recordedPage', await filmed.evaluate(() => [innerWidth, innerHeight, document.documentElement.clientWidth]))
    record('recordedNative', manager.stateFor('one').native)
    record('recordedViews', window.contentView.children.length)
    // Leaving the thread and coming back shows the newest picture at once and does not end the recording.
    await manager.detach({ threadId: 'one' })
    panelFrames.length = 0
    await manager.attach({ threadId: 'one', sender: new EventEmitter(), display: { width: 700, height: 450 } })
    record('recordedReattach', panelFrames.length)
    const framesBefore = filmedFrames
    await filmed.evaluate(() => { document.body.style.background = 'rgb(1, 2, 3)' })
    await waitForTabState('a picture after coming back', () => filmedFrames > framesBefore)
    await stopSessionRecording(one)
    browserTool.browserToolSessionEvents.emit('recording-stopped', { key: 'one' })
    await manager.setSurface({ threadId: 'one', x: 0, y: 0, width: 700, height: 450, mode: 'live' })
    await filmed.waitForFunction(() => innerWidth === 700 && innerHeight === 450, null, { timeout: 5000 }).catch(() => {})
    record('afterRecording', [manager.stateFor('one').native, one.page === filmed, await filmed.evaluate(() => [innerWidth, innerHeight, window.kept])])
    record('afterRecordingViews', window.contentView.children.length)
    const fitOpener = one.page
    const [fitPopup] = await Promise.all([
      fitOpener.waitForEvent('popup'),
      fitOpener.evaluate(() => { window.open('/tab') }),
    ])
    await fitPopup.waitForLoadState()
    record('popupFit', await fitPopup.evaluate(() => [innerWidth, innerHeight]))
    await fitPopup.close()
    await manager.detach({ threadId: 'one' })
    one.native.setFit(false)

    const confirmed = one.page.evaluate(() => confirm('sure?'))
    await one.native.requests.until(() => one.native.requests.questions().length > 0, 5000)
    one.native.requests.answer(one.native.requests.questions()[0].id, { accept: true })
    record('confirm', await confirmed)
    record('permission', await one.page.evaluate(() => Notification.requestPermission()))

    // Every top-level load outside the approved origin is refused before it leaves.
    const opener = one.page
    const approved = policy.buildBrowserNavigationPolicy({ targetClass: 'private_network', targetOrigin: site.origin })
    await policy.withSessionNavigationPolicy(one, approved, async () => {
      await opener.click('#out-link')
      await opener.click('#out-open')
      await opener.waitForTimeout(800)
      await opener.click('#redirect').catch(() => {})
      await opener.waitForTimeout(800)
      record('block', one.lastNavigationBlock?.reason || '')
    })
    record('outsideHits', outside.hits)
    record('afterBlockPage', opener.url().replace(site.origin, ''))

    // A new tab becomes the session's page, keeps its opener, and closing it returns.
    while (one.page !== opener) await one.page.close()
    await opener.goto(`${site.origin}/`)
    await opener.click('#tab-open')
    await waitForTabState('tabFollowed', () => one.page !== opener && one.page?.url().endsWith('/tab'))
    record('tabFollowed', one.page !== opener && one.page.url().endsWith('/tab'))
    record('tabOpener', await one.page.evaluate(() => Boolean(window.opener)))
    await one.page.close()
    await waitForTabState('backToOpener', () => one.page === opener)
    record('backToOpener', one.page === opener)

    const { ws: WebSocket } = await import('playwright-core/lib/utilsBundle')
    const endpoint = one.native.endpoint
    record('secondClient', await new Promise((resolve) => {
      const socket = new WebSocket(endpoint)
      socket.on('close', (code) => resolve(code))
      socket.on('error', () => resolve('error'))
    }))
    record('webOrigin', await new Promise((resolve) => {
      const socket = new WebSocket(endpoint, { headers: { origin: site.origin } })
      socket.on('close', (code) => resolve(code))
      socket.on('error', () => resolve('refused'))
    }))

    // Frames of a page opened from files, sandboxed, data: or nested ones (often in a process of
    // their own), get no WebRTC and send nothing; a website's frames keep it.
    const udp = dgram.createSocket('udp4')
    const packets = []
    udp.on('message', () => packets.push(1))
    await new Promise((resolve) => udp.bind(0, '127.0.0.1', resolve))
    const probe = (kind) => `<script>const rtc = typeof RTCPeerConnection; top.postMessage({ kind: '${kind}', rtc }, '*');
if (rtc === 'function') { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.1:${udp.address().port}?transport=udp', username: 'u', credential: 'x' }], iceTransportPolicy: 'relay' }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)) }
NESTED</script>`
    const literal = (text) => JSON.stringify(text).replaceAll('</script', '<\\/script')
    const nested = probe('sandbox-parent').replace('NESTED', `const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.srcdoc = ${literal(probe('nested').replace('NESTED', ''))}; document.documentElement.append(f)`)
    const framesPage = `<title>Frames</title><body><script>window.reports = []; addEventListener('message', (e) => reports.push(e.data));
const add = (setup) => { const f = document.createElement('iframe'); setup(f); document.body.append(f) };
add((f) => { f.sandbox = 'allow-scripts'; f.srcdoc = ${literal(probe('srcdoc').replace('NESTED', ''))} });
add((f) => { f.src = 'data:text/html,' + encodeURIComponent(${literal(probe('data').replace('NESTED', ''))}) });
add((f) => { f.sandbox = 'allow-scripts'; f.srcdoc = ${literal(nested)} });
</script></body>`
    const filesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-native-frames-'))
    fs.writeFileSync(path.join(filesRoot, 'frames.html'), framesPage)
    const reportsOf = async (page) => {
      await page.waitForFunction(() => window.reports?.length >= 4, null, { timeout: 10_000 }).catch(() => {})
      return Object.fromEntries((await page.evaluate(() => window.reports || [])).map(({ kind, rtc }) => [kind, rtc]))
    }
    await browserTool.browserAction(filesRoot, { action: 'open_file', path: 'frames.html' }, { threadId: 'one', projectRoot: filesRoot })
    record('fileFrames', await reportsOf(one.page))
    await one.page.waitForTimeout(1500)
    record('fileFramesUdp', packets.length)
    site.framesPage = framesPage
    // A file page may not move itself elsewhere: the website opens in a tab of its own.
    await browserTool.openBrowserToolTab(one)
    await one.page.goto(`${site.origin}/frames`)
    record('siteFrames', await reportsOf(one.page))
    udp.close()

    await browserTool.closeAllBrowserTools()
    record('viewsAfterClose', window.contentView.children.length)
    // Closing the last page invalidates a session; reopening must release its old host,
    // including the parking window and the main window's shutdown subscription.
    const last = await browserTool.openBrowserToolPage({ threadId: 'last-page' })
    await last.page.close()
    await browserTool.openBrowserToolPage({ threadId: 'last-page' })
    await browserTool.closeAllBrowserTools()

    // Hold a newly created target before discovery finishes, then dispose its host.
    // A BaseWindow's destruction alone leaves that view's WebContents running.
    const pending = await browserTool.openBrowserToolPage({ threadId: 'pending-page' })
    let resumeDiscovery
    let discoveryStarted
    let pendingContents
    const discoveryGate = new Promise((resolve) => { resumeDiscovery = resolve })
    const discoveryPending = new Promise((resolve) => { discoveryStarted = resolve })
    app.once('web-contents-created', (_event, contents) => {
      pendingContents = contents
      const send = contents.debugger.sendCommand.bind(contents.debugger)
      contents.debugger.sendCommand = async (method, ...args) => {
        if (method === 'Target.getTargetInfo') {
          discoveryStarted()
          await discoveryGate
        }
        return await send(method, ...args)
      }
    })
    const creating = pending.context.newPage().catch(() => null)
    await discoveryPending
    await pending.native.dispose()
    resumeDiscovery()
    await creating
    record('pendingPageDestroyed', pendingContents.isDestroyed())
    await browserTool.closeAllBrowserTools()
    record('windowsAfterClose', BaseWindow.getAllWindows().length - initialWindows)
    record('closedListenersAfterClose', window.listenerCount('closed') - initialClosedListeners)

    // Closing the host window leaves the app in the tray. Preserve the session
    // before releasing native targets; then restore from the same saved store.
    const { createBrowserTabStore } = await import(new URL('browser-tab-store.mjs', tools))
    const store = createBrowserTabStore({ file: path.join(profile, 'close-tabs.json') })
    browserTool.configureBrowserTabStore(store)
    let hostWindow = new BrowserWindow({ show: false })
    await hostWindow.loadURL('data:text/html,host')
    let windowCleanup = Promise.resolve()
    browserTool.registerNativeBrowserHost(options => createNativeBrowserHost({ ...options, window: hostWindow,
      onHostWindowClosed: () => { windowCleanup = options.onHostWindowClosed(); return windowCleanup } }))
    const closing = await browserTool.openBrowserToolPage({ threadId: 'close-to-tray' })
    await closing.page.goto(site.origin)
    await browserTool.openBrowserToolTab(closing)
    await closing.page.goto(`${site.origin}/tab`)
    await store.flush()
    const saved = structuredClone(await store.get('close-to-tray'))
    const closingHost = closing.native
    const pageCdp = await closing.context.newCDPSession(closing.page)
    const targetId = (await pageCdp.send('Target.getTargetInfo')).targetInfo.targetId
    closingHost.show(targetId)
    const { webContents } = await import('electron')
    const targetContents = webContents.getAllWebContents().find(contents => contents.getURL() === `${site.origin}/tab`)
    const isFocused = targetContents.isFocused, isDestroyed = hostWindow.webContents.isDestroyed
    const focus = hostWindow.webContents.focus
    targetContents.isFocused = () => true
    hostWindow.webContents.isDestroyed = () => true
    hostWindow.webContents.focus = () => { throw new Error('Object has been destroyed') }
    try { closingHost.show(''); record('destroyedFocusSafe', true) }
    catch { record('destroyedFocusSafe', false) }
    finally {
      targetContents.isFocused = isFocused
      hostWindow.webContents.isDestroyed = isDestroyed
      hostWindow.webContents.focus = focus
    }
    const rejections = []
    const captureRejection = error => rejections.push(String(error?.message || error))
    process.on('unhandledRejection', captureRejection)
    hostWindow.destroy()
    await windowCleanup
    await new Promise(resolve => setImmediate(resolve))
    await store.flush()
    record('tabsAfterWindowClose', (await store.get('close-to-tray')).tabs.map(tab => tab.id))
    record('expectedWindowCloseTabs', saved.tabs.map(tab => tab.id))
    record('windowCloseRejections', rejections)
    process.removeListener('unhandledRejection', captureRejection)
    hostWindow = new BrowserWindow({ show: false })
    await hostWindow.loadURL('data:text/html,host-again')
    const reopened = await browserTool.openBrowserToolPage({ threadId: 'close-to-tray' })
    record('restoredAfterWindowClose', browserTool.listBrowserToolTabs(reopened).map(tab => tab.id))
    await browserTool.closeAllBrowserTools()
    browserTool.configureBrowserTabStore(null)
    hostWindow.destroy()
  } catch (error) {
    record('error', String(error?.stack || error).slice(0, 1500))
  }
  console.log(`RESULT ${JSON.stringify(results)}`)
  for (const { server } of [site, outside]) server.close()
  app.exit(0)
}).catch((error) => {
  console.error(error)
  app.exit(1)
})
