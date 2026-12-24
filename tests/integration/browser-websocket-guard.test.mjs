import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import dns from 'node:dns/promises'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright-core'

import {
  buildBrowserNavigationPolicy, classifyUrl, handleBrowserRoute, installBrowserWebSocketGuard,
} from '../../src/main/tools/browser-tool-policy.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'


const executablePath = testChromiumPath
const skip = testChromiumSkip

// Synthetic hostnames resolve to a documentation-range public address; nothing leaves the machine.
async function withPublicNames(names, run) {
  const original = dns.lookup
  dns.lookup = async (name, options) => names.includes(name) ? [{ address: '93.184.216.34', family: 4 }] : original(name, options)
  try { return await run() } finally { dns.lookup = original }
}

async function withSocketServer(run) {
  const upgrades = []
  const sockets = new Set()
  const server = http.createServer((_request, response) => response.end('<title>Local page</title>'))
  server.on('upgrade', (request, socket) => {
    upgrades.push(request.url)
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try { return await run({ port: server.address().port, upgrades }) } finally {
    for (const socket of sockets) socket.destroy()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}

async function withGuardedBrowser(publicHost, run, navigationPolicy = { targetClass: 'public_network' }) {
  const browser = await chromium.launch({ executablePath, headless: true,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
  try {
    const context = await browser.newContext()
    const session = { navigationPolicy, navigationPolicyFromUrl: 'about:blank' }
    await context.route('**/*', async route => {
      if (route.request().url() === `http://${publicHost}/`) {
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Synthetic public page</title>' })
      } else await handleBrowserRoute(session, route)
    })
    await installBrowserWebSocketGuard(session, context)
    session.page = await context.newPage()
    return await run({ session, page: session.page })
  } finally { await browser.close() }
}

const openSocket = (page, url) => page.evaluate(target => new Promise(resolve => {
  const socket = new WebSocket(target)
  const timer = setTimeout(() => { socket.close(); resolve('timeout') }, 3000)
  socket.onopen = () => { clearTimeout(timer); socket.close(); resolve('open') }
  socket.onerror = () => { clearTimeout(timer); resolve('error') }
  socket.onclose = () => { clearTimeout(timer); resolve('closed') }
}), url)

test('a public page cannot open a WebSocket to a local address', { skip }, async () => {
  const host = 'ws-guard-public-page.test'
  await withPublicNames([host], () => withSocketServer(({ port, upgrades }) => withGuardedBrowser(host, async ({ session, page }) => {
    await page.goto(`http://${host}/`)
    const outcome = await openSocket(page, `ws://127.0.0.1:${port}/private-socket`)
    assert.notEqual(outcome, 'open')
    assert.deepEqual(upgrades, [], 'the local service never saw a handshake')
    assert.equal(session.lastSubresourceBlock?.reason, 'public_page_private_request')
  })))
})

test('a local page keeps its own WebSocket (dev-server reload)', { skip }, async () => {
  await withSocketServer(async ({ port, upgrades }) => {
    const url = `http://127.0.0.1:${port}/`
    const policy = buildBrowserNavigationPolicy(await classifyUrl(url))
    await withGuardedBrowser('unused.test', async ({ session, page }) => {
      await page.goto(url)
      assert.equal(await openSocket(page, `ws://127.0.0.1:${port}/hmr`), 'open')
      assert.deepEqual(upgrades, ['/hmr'])
      assert.equal(session.lastSubresourceBlock, undefined)
    }, policy)
  })
})

function fakeSocket(url) {
  const calls = []
  return { calls, url: () => url, connectToServer: () => calls.push('connect'), close: async options => { calls.push(['close', options.code]) } }
}

test('a socket the page route has not claimed yet passes only to a public address', async () => {
  const handlers = {}
  const context = { routeWebSocket: async (_match, handler) => { handlers.context = handler }, on() {}, pages: () => [] }
  const session = {}
  await installBrowserWebSocketGuard(session, context)
  const local = fakeSocket('ws://127.0.0.1:9/socket')
  await handlers.context(local)
  assert.deepEqual(local.calls, [['close', 1008]])
  assert.equal(session.lastSubresourceBlock?.url, 'ws://127.0.0.1:9/socket')
  await withPublicNames(['ws-guard-public-target.test'], async () => {
    const remote = fakeSocket('wss://ws-guard-public-target.test/socket')
    await handlers.context(remote)
    assert.deepEqual(remote.calls, ['connect'])
  })
})
