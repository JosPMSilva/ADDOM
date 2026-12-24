import http from 'node:http'
import net from 'node:net'
import { resolveAndClassifyHostAddresses } from '../utils/ssrf-guard.mjs'
import { pinnedHost } from './browser-address-pins.mjs'

/**
 * The browser's way out (DR-09). Chromium hands every request that does not stay on this machine
 * to this local proxy instead of looking the host up itself, and the proxy connects to the
 * address the navigation guard approved for that host. HTTPS and secure WebSockets pass as
 * CONNECT tunnels, so TLS, SNI and certificate checks stay in Chromium. A host the guard has not
 * looked up (a service worker's request, say) is looked up here and may reach a public address
 * only. When the system sends a request through a proxy of its own, it still goes there, with
 * the approved address in place of the name.
 */

const CONNECT_TIMEOUT_MS = 15_000
const HEAD_LIMIT = 64 * 1024
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'])

class EgressRefused extends Error {}

function hostOnly(hostname = '') {
  const host = String(hostname || '').trim()
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

function authority(address, port) {
  return net.isIPv6(address) ? `[${address}]:${port}` : `${address}:${port}`
}

function parseAuthority(value = '', fallbackPort = 443) {
  const url = new URL(`http://${String(value || '').trim()}`)
  return { hostname: hostOnly(url.hostname), port: Number(url.port) || fallbackPort }
}

async function approvedAddresses(hostname) {
  const pinned = pinnedHost(hostname)
  const result = pinned || await resolveAndClassifyHostAddresses(hostname)
  if (result.targetClass === 'blocked' || (!pinned && result.targetClass !== 'public_network')) {
    throw new EgressRefused(`ADDOM blocked a browser connection to ${hostname}: it is not an approved address.`)
  }
  return result.addresses
}

function connectWithin(socket) {
  return new Promise((resolve, reject) => {
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => socket.destroy(new Error('Connection timed out.')))
    socket.once('error', reject)
    socket.once('connect', () => {
      socket.setTimeout(0)
      socket.removeListener('error', reject)
      // A reset before the socket is spliced to its peer only closes it.
      socket.on('error', () => socket.destroy())
      resolve(socket)
    })
  })
}

async function connectFirst(addresses, port, dial) {
  let lastError = null
  for (const address of addresses) {
    const socket = dial({ address, port })
    try {
      return await connectWithin(socket)
    } catch (error) {
      socket.destroy()
      lastError = error
    }
  }
  throw lastError || new Error('No address to connect to.')
}

// Reads a response head off a raw socket; whatever follows it goes back to the socket.
function readHead(socket) {
  return new Promise((resolve, reject) => {
    let buffered = Buffer.alloc(0)
    const onData = (chunk) => {
      buffered = Buffer.concat([buffered, chunk])
      const end = buffered.indexOf('\r\n\r\n')
      if (end < 0) {
        if (buffered.length > HEAD_LIMIT) done(new Error('The proxy answer is too long.'))
        return
      }
      done(null, buffered.subarray(0, end + 4), buffered.subarray(end + 4))
    }
    const onEnd = () => done(new Error('The proxy closed the connection.'))
    function done(error, head, rest) {
      socket.removeListener('data', onData)
      socket.removeListener('error', onEnd)
      socket.removeListener('end', onEnd)
      if (error) return reject(error)
      socket.pause()
      if (rest?.length) socket.unshift(rest)
      resolve(head)
    }
    socket.on('data', onData)
    socket.once('error', onEnd)
    socket.once('end', onEnd)
  })
}

// A tunnel through the system's proxy to the approved address. A refusal (407 asking for
// credentials included) goes back to Chromium as it came, so Chromium can answer it.
async function tunnelThroughProxy(via, address, port, proxyAuthorization, client) {
  const socket = await connectWithin(net.connect({ host: via.host, port: via.port }))
  const target = authority(address, port)
  socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n`
    + (proxyAuthorization ? `Proxy-Authorization: ${proxyAuthorization}\r\n` : '') + '\r\n')
  const head = await readHead(socket)
  if (/^HTTP\/1\.[01] 200 /.test(head.toString('latin1'))) return socket
  client.end(head)
  socket.destroy()
  return null
}

async function openStream({ hostname, port, url, proxyAuthorization, client }, { dial, resolveUpstream }) {
  const addresses = await approvedAddresses(hostname)
  const via = await resolveUpstream(url)
  return via
    ? tunnelThroughProxy(via, addresses[0], port, proxyAuthorization, client)
    : connectFirst(addresses, port, dial)
}

function splice(left, right) {
  left.on('error', () => right.destroy())
  right.on('error', () => left.destroy())
  left.on('close', () => right.destroy())
  right.on('close', () => left.destroy())
  left.pipe(right)
  right.pipe(left)
  left.resume()
  right.resume()
}

function refuseSocket(client, error) {
  const refused = error instanceof EgressRefused
  const body = String(error?.message || 'The connection failed.')
  client.end(`HTTP/1.1 ${refused ? '403 Forbidden' : '502 Bad Gateway'}\r\nContent-Type: text/plain; charset=utf-8\r\n`
    + `Content-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`)
}

function forwardedHeaders(rawHeaders = [], { keepUpgrade = false } = {}) {
  const named = new Set(HOP_BY_HOP)
  for (let index = 0; index < rawHeaders.length; index += 2) {
    if (rawHeaders[index].toLowerCase() === 'connection') {
      for (const token of rawHeaders[index + 1].split(',')) named.add(token.trim().toLowerCase())
    }
  }
  if (keepUpgrade) {
    named.delete('connection')
    named.delete('upgrade')
  }
  const kept = []
  for (let index = 0; index < rawHeaders.length; index += 2) {
    if (!named.has(rawHeaders[index].toLowerCase())) kept.push(rawHeaders[index], rawHeaders[index + 1])
  }
  return kept
}

async function tunnel(request, client, head, options) {
  let upstream = null
  try {
    const { hostname, port } = parseAuthority(request.url)
    upstream = await openStream({ hostname, port, url: `https://${authority(hostname, port)}/`,
      proxyAuthorization: request.headers['proxy-authorization'], client }, options)
  } catch (error) {
    refuseSocket(client, error)
    return
  }
  if (!upstream) return
  client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  if (head?.length) upstream.write(head)
  splice(client, upstream)
}

async function forward(request, response, options) {
  let target
  try {
    target = new URL(request.url)
    if (target.protocol !== 'http:') throw new EgressRefused('The browser proxy forwards http addresses only.')
  } catch (error) {
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error?.message || 'Bad request.'))
    return
  }
  const port = Number(target.port) || 80
  let addresses, via
  try {
    addresses = await approvedAddresses(hostOnly(target.hostname))
    via = await options.resolveUpstream(target.href)
  } catch (error) {
    response.writeHead(error instanceof EgressRefused ? 403 : 502, { 'content-type': 'text/plain; charset=utf-8' })
      .end(String(error?.message || 'The connection failed.'))
    return
  }
  const path = `${target.pathname}${target.search}`
  const headers = forwardedHeaders(request.rawHeaders)
  if (via && request.headers['proxy-authorization']) headers.push('Proxy-Authorization', request.headers['proxy-authorization'])
  const outgoing = { method: request.method, headers, setHost: false }
  if (via) Object.assign(outgoing, { host: via.host, port: via.port, path: `http://${authority(addresses[0], port)}${path}`, agent: false })
  else {
    try {
      const socket = await connectFirst(addresses, port, options.dial)
      Object.assign(outgoing, { path, createConnection: () => socket })
    } catch (error) {
      response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(String(error?.message || 'The connection failed.'))
      return
    }
  }
  const upstream = http.request(outgoing, (answer) => {
    response.writeHead(answer.statusCode, answer.statusMessage, forwardedHeaders(answer.rawHeaders))
    answer.pipe(response)
  })
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(502).end()
    else response.destroy()
  })
  request.pipe(upstream)
}

// A plain ws:// upgrade sent to the proxy in absolute form, should Chromium send one.
async function upgrade(request, client, head, options) {
  let upstream = null
  let target
  try {
    target = new URL(request.url)
    const port = Number(target.port) || 80
    upstream = await openStream({ hostname: hostOnly(target.hostname), port, url: target.href,
      proxyAuthorization: request.headers['proxy-authorization'], client }, options)
  } catch (error) {
    refuseSocket(client, error)
    return
  }
  if (!upstream) return
  const headers = forwardedHeaders(request.rawHeaders, { keepUpgrade: true })
  let lines = `${request.method} ${target.pathname}${target.search} HTTP/1.1\r\n`
  for (let index = 0; index < headers.length; index += 2) lines += `${headers[index]}: ${headers[index + 1]}\r\n`
  upstream.write(`${lines}\r\n`)
  if (head?.length) upstream.write(head)
  splice(client, upstream)
}

function parseProxyRule(rule = '') {
  const [kind, server = ''] = String(rule || '').trim().split(/\s+/)
  if (!kind || kind.toUpperCase() === 'DIRECT') return null
  if (kind.toUpperCase() !== 'PROXY' || !server) throw new Error(`The system proxy rule "${rule}" is not supported by the browser.`)
  const { hostname, port } = parseAuthority(server, 80)
  return { host: hostname, port }
}

// The proxy the system would use for this address, if any: the first entry of its answer.
async function systemProxyFor(url) {
  if (!process.versions?.electron) return null
  const { session } = await import('electron')
  const answer = await session.defaultSession.resolveProxy(url)
  return parseProxyRule(String(answer || '').split(';')[0])
}

export async function startBrowserEgressProxy({
  dial = ({ address, port }) => net.connect({ host: address, port }),
  resolveUpstream = systemProxyFor,
} = {}) {
  const options = { dial, resolveUpstream }
  const sockets = new Set()
  const server = http.createServer((request, response) => {
    request.on('error', () => response.destroy())
    response.on('error', () => request.destroy())
    forward(request, response, options).catch(() => response.destroy())
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    // A tunnel's client socket leaves the server's care; a reset only closes it.
    socket.on('error', () => socket.destroy())
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('connect', (request, client, head) => { tunnel(request, client, head, options).catch(() => client.destroy()) })
  server.on('upgrade', (request, client, head) => { upgrade(request, client, head, options).catch(() => client.destroy()) })
  server.on('clientError', (_error, socket) => socket.destroy())
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve()
    })
  })
  // The app outlives every browser session; the proxy never keeps a test process alive.
  server.unref()
  const { port } = server.address()
  return {
    port,
    proxyServer: `http://127.0.0.1:${port}`,
    async close() {
      for (const socket of sockets) socket.destroy()
      await new Promise(resolve => server.close(() => resolve()))
    },
  }
}

let shared = null

/** The one proxy every browser session of this process uses, started on first need. */
export function ensureBrowserEgressProxy() {
  shared ||= startBrowserEgressProxy().catch((error) => {
    shared = null
    throw error
  })
  return shared
}
