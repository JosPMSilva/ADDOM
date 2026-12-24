import test from 'node:test'
import assert from 'node:assert/strict'
import dgram from 'node:dgram'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'


import { createBrowserTabStore } from '../../src/main/tools/browser-tab-store.mjs'
import {
  browserAction,
  closeAllBrowserTools,
  closeBrowserTool,
  configureBrowserTabStore,
  getBrowserTabEpoch,
  getBrowserToolSession,
  openBrowserFile,
  openBrowserToolTab,
} from '../../src/main/tools/browser-tool.mjs'
import { tabIdOf } from '../../src/main/tools/browser-tool-tabs.mjs'
import { testChromiumSkip } from '../helpers/test-chromium.mjs'

// Real pages in a real Chromium, through the same browser actions the agent uses.

const skip = testChromiumSkip

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-pages-'))
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text)
  return root
}

function options(root, threadId) {
  return { threadId, projectRoot: root, userDataPath: path.join(root, 'profile') }
}

async function outsideServer(t) {
  const hits = []
  const server = http.createServer((request, response) => { hits.push(request.url); response.end('<title>Outside</title>') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return { hits, origin: `http://127.0.0.1:${server.address().port}` }
}

test.afterEach(() => closeAllBrowserTools())

test('a file page in a background tab is still held to its grant', { skip }, async (t) => {
  const outside = await outsideServer(t)
  const root = project({ 'a.html': '<title>File A</title>' })
  const opts = options(root, 'isolation-background')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const session = getBrowserToolSession(opts)
  const fileTab = session.page
  await openBrowserToolTab(session)
  await session.page.goto(`${outside.origin}/active`)
  assert.notEqual(session.page, fileTab)
  // The file page moves itself while another tab is in use: it is judged as itself.
  await fileTab.evaluate((url) => { location.href = url }, `${outside.origin}/export?data=SYNTHETIC`)
  await fileTab.waitForTimeout(500)
  assert.equal(outside.hits.includes('/export?data=SYNTHETIC'), false)
  assert.equal(fileTab.url().startsWith(outside.origin), false)
  assert.equal(session.lastNavigationBlock?.reason, 'project_file_navigation_left')
})

test('a file page has no WebRTC, in its own frame or a blank one it adds, and opens no popups', { skip }, async () => {
  const root = project({ 'a.html': '<title>File A</title><body></body>' })
  const opts = options(root, 'isolation-webrtc')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const page = getBrowserToolSession(opts).page
  const seen = await page.evaluate(() => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    return {
      top: typeof window.RTCPeerConnection,
      legacy: typeof window.webkitRTCPeerConnection,
      blankFrame: typeof frame.contentWindow.RTCPeerConnection,
      popup: window.open('about:blank') === null,
    }
  })
  assert.deepEqual(seen, { top: 'undefined', legacy: 'undefined', blankFrame: 'undefined', popup: true })
})

test('pages that are not opened from files keep WebRTC', { skip }, async (t) => {
  const outside = await outsideServer(t)
  const root = project({ 'a.html': '<title>File A</title>' })
  const opts = options(root, 'isolation-webrtc-other')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const session = getBrowserToolSession(opts)
  await openBrowserToolTab(session)
  await session.page.goto(`${outside.origin}/app`)
  assert.equal(await session.page.evaluate(() => typeof window.RTCPeerConnection), 'function')
})

async function udpReceiver(t) {
  const packets = []
  const socket = dgram.createSocket('udp4')
  socket.on('message', (bytes) => packets.push(bytes.toString('latin1')))
  await new Promise((resolve) => socket.bind(0, '127.0.0.1', resolve))
  t.after(() => socket.close())
  return { packets, port: socket.address().port }
}

// A child frame that reports whether it has WebRTC and, if it has, tries to reach a TURN server
// with what its parent read; nested, it does the same from a frame of its own.
function opaqueChildren(port, marker) {
  const probe = `<script>const rtc = typeof RTCPeerConnection; top.postMessage({ kind: KIND, rtc }, '*');
if (rtc === 'function') { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.1:${port}?transport=udp', username: '${marker}', credential: 'x' }], iceTransportPolicy: 'relay' });
  pc.createDataChannel('x'); pc.createOffer().then((offer) => pc.setLocalDescription(offer)) }
NESTED</script>`
  const frame = (kind, nested = '') => probe.replace('KIND', JSON.stringify(kind)).replace('NESTED', nested)
  const nestedChild = JSON.stringify(frame('nested')).replaceAll('</script', '<\\/script')
  const nestedParent = frame('sandbox-parent', `const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.srcdoc = ${nestedChild}; document.documentElement.append(f)`)
  const literal = (html) => JSON.stringify(html).replaceAll('</script', '<\\/script')
  return `<body><script>window.reports = []; addEventListener('message', (e) => reports.push(e.data));
const add = (setup) => { const f = document.createElement('iframe'); setup(f); document.body.append(f) };
add((f) => { f.sandbox = 'allow-scripts'; f.srcdoc = ${literal(frame('srcdoc'))} });
add((f) => { f.src = 'data:text/html,' + encodeURIComponent(${literal(frame('data'))}) });
add((f) => { f.sandbox = 'allow-scripts'; f.srcdoc = ${literal(nestedParent)} });
</script></body>`
}

const reportsOf = async (page) => {
  await page.waitForFunction(() => window.reports?.length >= 4, null, { timeout: 10_000 })
  return Object.fromEntries((await page.evaluate(() => window.reports)).map(({ kind, rtc }) => [kind, rtc]))
}

test('opaque frames in a file page, sandboxed, data: or nested, get no WebRTC and send nothing', { skip }, async (t) => {
  const udp = await udpReceiver(t)
  const root = project({ 'a.html': `<title>File A</title>${opaqueChildren(udp.port, 'SYNTHETIC_FILE_BYTES')}` })
  const opts = options(root, 'isolation-opaque-frames')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const page = getBrowserToolSession(opts).page
  assert.deepEqual(await reportsOf(page), { srcdoc: 'undefined', data: 'undefined', 'sandbox-parent': 'undefined', nested: 'undefined' })
  await page.waitForTimeout(1500)
  assert.equal(udp.packets.length, 0)
})

test('opaque frames in a website keep WebRTC', { skip }, async (t) => {
  const udp = await udpReceiver(t)
  const hits = []
  const server = http.createServer((request, response) => { hits.push(request.url); response.end(`<title>Site</title>${opaqueChildren(udp.port, 'SITE')}`) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const root = project({ 'a.html': '<title>File A</title>' })
  const opts = options(root, 'isolation-opaque-site')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const session = getBrowserToolSession(opts)
  await openBrowserToolTab(session)
  await session.page.goto(`http://127.0.0.1:${server.address().port}/site`)
  assert.deepEqual(await reportsOf(session.page), { srcdoc: 'function', data: 'function', 'sandbox-parent': 'function', nested: 'function' })
})

test('a thread keeps its tab epoch when its browser closes and opens again', { skip }, async (t) => {
  const root = project({ 'a.html': '<title>File A</title>' })
  const opts = options(root, 'isolation-epoch')
  configureBrowserTabStore(createBrowserTabStore({ file: path.join(root, 'profile', 'browser-tabs.json'), writeDelayMs: 1 }))
  t.after(() => configureBrowserTabStore(null))
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const epoch = getBrowserTabEpoch(opts)
  assert.match(epoch, /^[0-9a-f-]{36}$/)
  await closeBrowserTool(opts)
  assert.equal(getBrowserTabEpoch(opts), '')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  assert.equal(getBrowserTabEpoch(opts), epoch)
  assert.equal(tabIdOf(getBrowserToolSession(opts).page) > 1, true, 'the numbers carry on too')
})

test('a browser whose tab numbers cannot be saved does not open, and the agent is told', { skip }, async (t) => {
  const root = project({ 'a.html': '<title>File A</title>' })
  const opts = options(root, 'isolation-unsaved')
  const file = path.join(root, 'profile', 'browser-tabs.json')
  configureBrowserTabStore(createBrowserTabStore({ file, writeDelayMs: 1 }))
  t.after(() => configureBrowserTabStore(null))
  const rename = fs.renameSync
  fs.renameSync = () => { throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' }) }
  try {
    await assert.rejects(browserAction(root, { action: 'open_file', path: 'a.html' }, opts), /Couldn't save the browser tabs, so the browser did not start and nothing was done./)
  } finally {
    fs.renameSync = rename
  }
  assert.equal(getBrowserToolSession(opts), null)
  assert.equal(getBrowserTabEpoch(opts), '')
  assert.equal(fs.existsSync(file), false)
  // With the disk back, the browser opens on a saved epoch and saved numbers.
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')).threads['isolation-unsaved']
  assert.equal(saved.epoch, getBrowserTabEpoch(opts))
  assert.equal(saved.reservedTabId >= tabIdOf(getBrowserToolSession(opts).page), true)
})

test('a slow read names the tab it read, though the user switched tabs meanwhile', { skip }, async () => {
  // What the read waits for appears in page A only once the switch has landed.
  const root = project({
    'a.html': '<title>Source A</title><div>Waiting</div>',
    'b.html': '<title>Active B</title><div>B_TEXT</div>',
  })
  const opts = options(root, 'isolation-read')
  await browserAction(root, { action: 'open_file', path: 'a.html' }, opts)
  const session = getBrowserToolSession(opts)
  const pageA = session.page
  const urlA = pageA.url()
  const reading = browserAction(root, { action: 'read_text', selector: '#late' }, {
    ...opts,
    browserActionApproval: { action: 'read_text', targetOrigin: new URL(urlA).origin },
  })
  let settled = false
  void reading.finally(() => { settled = true }).catch(() => {})
  await openBrowserToolTab(session)
  await openBrowserFile(session, root, 'b.html')
  assert.notEqual(tabIdOf(session.page), tabIdOf(pageA))
  assert.equal(settled, false, 'the switch lands while the read still waits')
  await pageA.evaluate(() => {
    const div = document.createElement('div')
    div.id = 'late'
    div.textContent = 'A_TEXT'
    document.body.append(div)
  })
  const result = await reading
  assert.match(result, new RegExp(`^Read from tab ${tabIdOf(pageA)}: ${urlA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n`))
  assert.match(result, /A_TEXT/)
  assert.doesNotMatch(result, /B_TEXT/)
})
