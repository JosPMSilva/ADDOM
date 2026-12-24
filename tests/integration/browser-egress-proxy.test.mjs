import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import http from 'node:http'
import net from 'node:net'
import dns from 'node:dns/promises'
import { chromium } from 'playwright-core'

import { startBrowserEgressProxy } from '../../src/main/tools/browser-egress-proxy.mjs'
import { clearBrowserAddressPins } from '../../src/main/tools/browser-address-pins.mjs'
import { buildBrowserNavigationPolicy, classifyUrl, handleBrowserRoute } from '../../src/main/tools/browser-tool-policy.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

// 93.184.216.34 stands for a public server; the dialer sends it to a loopback fixture, so
// nothing leaves the machine. Any other address goes to the "private" fixture.
const PUBLIC = '93.184.216.34'
const closers = []
afterEach(async () => {
  clearBrowserAddressPins()
  while (closers.length) await closers.pop()()
})


// Only the test's names resolve; Chromium's own background requests find nothing.
function answering(names) {
  const original = dns.lookup
  dns.lookup = async (name) => {
    if (name in names) return [{ address: names[name], family: 4 }]
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' })
  }
  closers.push(async () => { dns.lookup = original })
}

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  closers.push(async () => {
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(() => resolve()))
  })
  return server.address().port
}

async function fixtures() {
  const hits = { public: [], private: [] }
  const page = (name) => http.createServer((request, response) => {
    hits[name].push({ url: request.url, host: request.headers.host })
    response.end(`<title>${name} fixture</title>`)
  })
  return { hits, publicPort: await listen(page('public')), privatePort: await listen(page('private')) }
}

async function proxyWith({ publicPort, privatePort }, resolveUpstream = async () => null) {
  const dials = []
  const proxy = await startBrowserEgressProxy({
    dial: ({ address, port }) => {
      dials.push(`${address}:${port}`)
      return net.connect({ host: '127.0.0.1', port: address === PUBLIC ? publicPort : privatePort })
    },
    resolveUpstream,
  })
  closers.push(() => proxy.close())
  return { proxy, dials }
}

function viaProxy(proxy, url) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    http.get({ host: '127.0.0.1', port: proxy.port, path: url, headers: { host: target.host }, agent: false }, (response) => {
      let body = ''
      response.on('data', chunk => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode, body }))
    }).on('error', reject)
  })
}

function connectHead(port, target, extra = '') {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port }, () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${extra}\r\n`))
    let text = ''
    socket.on('data', (chunk) => {
      text += chunk.toString('latin1')
      if (text.includes('\r\n\r\n')) resolve({ head: text, socket })
    })
    socket.on('error', reject)
    closers.push(async () => socket.destroy())
  })
}

test('a host keeps the address the guard approved, even when a later lookup says loopback', async () => {
  const sites = await fixtures()
  answering({ 'split-dns.test': PUBLIC })
  const url = `http://split-dns.test:${sites.privatePort}/private-endpoint`
  assert.equal((await classifyUrl(url)).targetClass, 'public_network')
  answering({ 'split-dns.test': '127.0.0.1' })
  const { proxy, dials } = await proxyWith(sites)
  const answer = await viaProxy(proxy, url)
  assert.equal(answer.status, 200)
  assert.deepEqual(dials, [`${PUBLIC}:${sites.privatePort}`])
  assert.deepEqual(sites.hits.public, [{ url: '/private-endpoint', host: `split-dns.test:${sites.privatePort}` }])
  assert.deepEqual(sites.hits.private, [])
})

test('a host the guard never looked up may reach a public address only', async () => {
  const sites = await fixtures()
  answering({ 'unseen-private.test': '127.0.0.1', 'unseen-public.test': PUBLIC })
  const { proxy, dials } = await proxyWith(sites)
  const refused = await connectHead(proxy.port, 'unseen-private.test:443')
  assert.match(refused.head, /^HTTP\/1\.1 403 /)
  const plain = await viaProxy(proxy, `http://unseen-private.test:${sites.privatePort}/`)
  assert.equal(plain.status, 403)
  assert.deepEqual(dials, [])
  const allowed = await connectHead(proxy.port, `unseen-public.test:${sites.publicPort}`)
  assert.match(allowed.head, /^HTTP\/1\.1 200 /)
  allowed.socket.write(`GET /through-tunnel HTTP/1.1\r\nHost: unseen-public.test\r\nConnection: close\r\n\r\n`)
  await new Promise(resolve => allowed.socket.once('close', resolve).resume())
  assert.deepEqual(dials, [`${PUBLIC}:${sites.publicPort}`])
  assert.deepEqual(sites.hits.public.map(hit => hit.url), ['/through-tunnel'])
})

test('a blocked address is refused even when the guard looked it up', async () => {
  const sites = await fixtures()
  answering({ 'metadata.test': '169.254.169.254' })
  assert.equal((await classifyUrl('http://metadata.test/')).targetClass, 'blocked')
  const { proxy, dials } = await proxyWith(sites)
  assert.match((await connectHead(proxy.port, 'metadata.test:443')).head, /^HTTP\/1\.1 403 /)
  assert.deepEqual(dials, [])
})

test('through the system proxy, the tunnel asks for the approved address and its credential request reaches the browser', async () => {
  const sites = await fixtures()
  answering({ 'behind-proxy.test': PUBLIC })
  await classifyUrl('https://behind-proxy.test/')
  const asked = []
  const upstream = net.createServer((socket) => {
    socket.once('data', (chunk) => {
      const head = chunk.toString('latin1')
      asked.push({ line: head.split('\r\n')[0], auth: /Proxy-Authorization: (.+)\r\n/.exec(head)?.[1] || '' })
      socket.end(asked.at(-1).auth
        ? 'HTTP/1.1 200 Connection Established\r\n\r\n'
        : 'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="corp"\r\nContent-Length: 0\r\n\r\n')
    })
  })
  const upstreamPort = await listen(upstream)
  const { proxy, dials } = await proxyWith(sites, async () => ({ host: '127.0.0.1', port: upstreamPort }))
  const challenged = await connectHead(proxy.port, 'behind-proxy.test:443')
  assert.match(challenged.head, /^HTTP\/1\.1 407 /)
  assert.match(challenged.head, /Proxy-Authenticate: Basic realm="corp"/)
  const answered = await connectHead(proxy.port, 'behind-proxy.test:443', 'Proxy-Authorization: Basic dGVzdDp0ZXN0\r\n')
  assert.match(answered.head, /^HTTP\/1\.1 200 /)
  assert.deepEqual(asked, [
    { line: `CONNECT ${PUBLIC}:443 HTTP/1.1`, auth: '' },
    { line: `CONNECT ${PUBLIC}:443 HTTP/1.1`, auth: 'Basic dGVzdDp0ZXN0' },
  ])
  assert.deepEqual(dials, [])
})

const executablePath = testChromiumPath

test('Chromium behind the proxy loads the approved server, not the loopback its own resolver names', {
  skip: testChromiumSkip,
}, async () => {
  const sites = await fixtures()
  const host = 'recovery-split-dns.test'
  answering({ [host]: PUBLIC })
  const { proxy } = await proxyWith(sites)
  const url = `http://${host}:${sites.privatePort}/private-endpoint`
  const classified = await classifyUrl(url)
  assert.equal(classified.targetClass, 'public_network')
  // Chromium's own resolver would send this name to the loopback fixture.
  const browser = await chromium.launch({ executablePath, headless: true,
    args: [`--proxy-server=${proxy.proxyServer}`, `--host-resolver-rules=MAP ${host} 127.0.0.1`] })
  closers.push(() => browser.close())
  const context = await browser.newContext()
  const session = { page: await context.newPage(), navigationPolicy: buildBrowserNavigationPolicy(classified), navigationPolicyFromUrl: 'about:blank' }
  await context.route('**/*', route => handleBrowserRoute(session, route))
  await session.page.goto(url)
  assert.equal(await session.page.title(), 'public fixture')
  assert.deepEqual(sites.hits.private, [])
})
