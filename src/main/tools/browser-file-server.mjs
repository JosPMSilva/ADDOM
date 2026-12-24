import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { createAddomDataProtectedError, isAddomDataPath, resolveAddomDataGuard } from './addom-data-paths.mjs'
import { safePath } from './path-guards.mjs'
import { ensureNoSymlinkSegments, toPosixRel } from './file-tools-path-utils.mjs'

const HOST = '127.0.0.1'
// Saves land in bursts (an editor writes, then renames); one reload follows the last of them.
const RELOAD_SETTLE_MS = 200
// Every served page is held to its own grant: scripts, styles, images and fetches load from it
// alone, so a page opened without approval cannot send what it reads anywhere.
// The sandbox leaves out popups (and downloads): a new window would start outside this check.
const CONTENT_SECURITY_POLICY = "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock"
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

const grants = new Map()
// Ended grants by origin, so a page left on one is told its address ended instead of the
// address passing for some other local server.
const ended = new Map()
const listeners = new Set()

function sameRoot(a, b) {
  const left = path.resolve(a)
  const right = path.resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

// Dot files and folders (.env, .git, .ssh) stay private even inside a served folder: a page's
// own scripts could otherwise read them from the same origin.
function isPrivatePath(relPath) {
  return relPath.split('/').some((segment) => segment.startsWith('.'))
}

function requestedSegments(pathname) {
  const segments = []
  for (const raw of pathname.split('/')) {
    if (!raw) continue
    let segment
    try { segment = decodeURIComponent(raw) } catch { return null }
    if (!segment || segment.startsWith('.') || /[\\/:\0]/.test(segment)) return null
    segments.push(segment)
  }
  return segments
}

// The file's own long path under the root. A short (8.3) name such as ENV~1 or GIT~1 spells a
// dot file without a dot, so the dot rule applies to this path, never to the one asked for.
async function realPathInRoot(root, absolutePath) {
  const realRoot = await fsp.realpath(root)
  const realTarget = await fsp.realpath(absolutePath)
  const relPath = path.relative(realRoot, realTarget)
  if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) return null
  return { relPath: toPosixRel(relPath), realTarget }
}

async function longPathInRoot(root, absolutePath) {
  return (await realPathInRoot(root, absolutePath))?.relPath ?? null
}

// ADDOM's own data (the vault, account tokens, memory) is never served, even from inside a
// granted folder: agent tools refuse it, and a page's scripts could read it from the same origin.
function isProtectedData(...targets) {
  const guard = resolveAddomDataGuard()
  return targets.some((target) => isAddomDataPath(target, { guard }))
}

// One file seen two ways: the same volume and file id. Without ids (some file systems report
// none) the size and times must match.
function sameFile(a, b) {
  if (a.dev !== b.dev) return false
  if (a.ino && b.ino) return a.ino === b.ino
  return a.size === b.size && a.mtimeNs === b.mtimeNs && a.birthtimeNs === b.birthtimeNs
}

// A file's version as a page loaded it. Reads leave it alone; saves change it.
function fileVersion(stat) {
  return `${stat.mtimeNs}:${stat.size}`
}

function reply(response, status, text = '') {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(text)
}

async function serve(grant, request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply(response, 405)
  // Only this machine's own address: another name resolving here (DNS rebinding) is refused.
  if (String(request.headers.host || '') !== new URL(grant.origin).host) return reply(response, 421)
  const url = new URL(request.url || '/', grant.origin)
  const [token, ...rest] = url.pathname.split('/').filter(Boolean)
  if (token !== grant.token || !grants.has(token)) return reply(response, 404)
  const segments = requestedSegments(rest.join('/'))
  if (!segments) return reply(response, 403)
  let absolutePath
  try {
    absolutePath = safePath(grant.root, segments.join('/'))
    await ensureNoSymlinkSegments(fsp, grant.root, segments.join('/'), 'serve')
  } catch {
    return reply(response, 403)
  }
  let stat = await fsp.stat(absolutePath).catch(() => null)
  if (stat?.isDirectory()) {
    if (!url.pathname.endsWith('/')) {
      response.writeHead(301, { Location: `${url.pathname}/`, 'Cache-Control': 'no-store' })
      return response.end()
    }
    absolutePath = path.join(absolutePath, 'index.html')
    stat = await fsp.stat(absolutePath).catch(() => null)
  }
  if (!stat?.isFile()) return reply(response, 404)
  // The bytes come from a handle opened first; the checks then prove that handle is the file at
  // the checked place in the root. A folder swapped for a link in between fails the comparison.
  const handle = await fsp.open(absolutePath, 'r').catch(() => null)
  if (!handle) return reply(response, 404)
  let streaming = false
  try {
    const opened = await handle.stat({ bigint: true })
    if (!opened.isFile()) return reply(response, 404)
    const checked = await realPathInRoot(grant.root, absolutePath).catch(() => null)
    if (!checked || isPrivatePath(checked.relPath)) return reply(response, 403)
    if (isProtectedData(absolutePath, checked.realTarget)) return reply(response, 403)
    const named = await fsp.stat(checked.realTarget, { bigint: true }).catch(() => null)
    if (!named || !sameFile(opened, named)) return reply(response, 403)
    if ((await fsp.realpath(absolutePath).catch(() => '')) !== checked.realTarget) return reply(response, 403)
    const relPath = checked.relPath
    if (grant.only && relPath.toLowerCase() !== grant.only.toLowerCase()) return reply(response, 404)
    grant.served.set(relPath.toLowerCase(), { file: checked.realTarget, version: fileVersion(opened) })
    sendFileHeaders(response, absolutePath, Number(opened.size))
    if (request.method === 'HEAD') return response.end()
    streaming = true
    handle.createReadStream({ autoClose: true }).on('error', () => response.destroy()).pipe(response)
  } finally {
    if (!streaming) await handle.close().catch(() => {})
  }
}

function sendFileHeaders(response, absolutePath, size) {
  response.writeHead(200, {
    'Content-Type': CONTENT_TYPES[path.extname(absolutePath).toLowerCase()] || 'application/octet-stream',
    'Content-Length': size,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    // The secret path never travels to the sites a page links to or loads from.
    'Referrer-Policy': 'no-referrer',
    // Looking up a name the page mentions would tell that name's server what the page read.
    'X-DNS-Prefetch-Control': 'off',
  })
}

// Each grant listens on a port of its own, so pages of different projects and threads never
// share an origin, and with it storage or same-origin access.
function listen(grant) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      serve(grant, request, response).catch(() => { if (!response.headersSent) reply(response, 500); else response.destroy() })
    })
    server.once('error', reject)
    server.listen(0, HOST, () => {
      grant.server = server
      grant.origin = `http://${HOST}:${server.address().port}`
      resolve()
    })
  })
}

function watchGrant(grant) {
  try {
    grant.watcher = fs.watch(grant.root, { recursive: !grant.only }, (_event, filename) => {
      const changed = toPosixRel(String(filename || '')).toLowerCase()
      if (!changed || !grant.served.has(changed)) return
      grant.pending.add(changed)
      clearTimeout(grant.timer)
      grant.timer = setTimeout(() => void reloadChanged(grant), RELOAD_SETTLE_MS)
    })
    grant.watcher.on('error', () => {})
  } catch {
    // Without a watcher pages still load; they just do not reload by themselves.
  }
}

// A watch event alone is no change: where the system records the last access (Windows does),
// reading a file raises one, and a reload then would break whatever the page was doing.
async function reloadChanged(grant) {
  const paths = [...grant.pending]
  grant.pending.clear()
  let changed = ''
  for (const relPath of paths) {
    const served = grant.served.get(relPath)
    if (!served) continue
    const stat = await fsp.stat(served.file, { bigint: true }).catch(() => null)
    const version = stat ? fileVersion(stat) : ''
    if (version === served.version) continue
    served.version = version
    changed ||= relPath
  }
  if (!changed || !grants.has(grant.token)) return
  for (const listener of listeners) listener({ key: grant.key, token: grant.token, path: changed })
}

function endGrant(grant) {
  clearTimeout(grant.timer)
  grant.watcher?.close?.()
  grants.delete(grant.token)
  ended.set(grant.origin, grant.token)
  return new Promise((resolve) => (grant.server ? grant.server.close(() => resolve()) : resolve()))
}

/**
 * Serves a folder to one browser session at a secret address on this machine. The address
 * works until the session closes; only that folder's files load, never dot files or links out.
 * With `only`, the grant serves that one file of the folder and nothing else.
 */
export async function grantBrowserFiles(key, root, { only = '' } = {}) {
  const sessionKey = String(key || '')
  const single = toPosixRel(only)
  for (const grant of grants.values()) {
    if (grant.key === sessionKey && sameRoot(grant.root, root) && grant.only === single) return grant
  }
  const grant = {
    key: sessionKey, root: path.resolve(root), only: single, token: crypto.randomBytes(18).toString('base64url'),
    origin: '', server: null, served: new Map(), pending: new Set(), watcher: null, timer: null,
  }
  await listen(grant)
  grants.set(grant.token, grant)
  watchGrant(grant)
  return grant
}

/** A file the browser may open from `root`, as its long path relative to it; throws a reason otherwise. */
export async function resolveBrowserFile(root, requested = '') {
  const absolutePath = safePath(root, String(requested || ''))
  const relPath = toPosixRel(path.relative(path.resolve(root), absolutePath))
  if (!relPath) throw new Error('Give the path of a file to open, like mockups/home.html.')
  await ensureNoSymlinkSegments(fsp, root, relPath, 'open')
  const stat = await fsp.stat(absolutePath).catch(() => null)
  if (!stat?.isFile()) throw new Error(`File not found: ${relPath}`)
  const longPath = await longPathInRoot(root, absolutePath).catch(() => null)
  if (longPath === null) throw new Error(`Path "${relPath}" resolves outside the project root. Access denied.`)
  if (isPrivatePath(relPath) || isPrivatePath(longPath)) {
    throw new Error(`${longPath} is in a dot file or folder, which the browser never opens.`)
  }
  if (isProtectedData(absolutePath)) throw createAddomDataProtectedError()
  return longPath
}

/** The page address for a file in a granted folder. */
export function browserFileAddress(grant, relPath = '') {
  const encoded = toPosixRel(relPath).split('/').filter(Boolean).map(encodeURIComponent).join('/')
  return `${grant.origin}/${grant.token}/${encoded}`
}

/** Closing a session ends its addresses; a page left on one gets no answer. */
export function revokeBrowserFiles(key) {
  for (const grant of [...grants.values()]) {
    if (grant.key === String(key || '')) void endGrant(grant)
  }
}

/**
 * Any address on a file server: `null` when the URL is elsewhere, else whether its grant is
 * live. Addresses with an unknown or ended grant are never a page target.
 */
export function classifyBrowserFileUrl(rawUrl = '') {
  let url
  try { url = new URL(String(rawUrl || '')) } catch { return null }
  const token = url.pathname.split('/').filter(Boolean)[0] || ''
  for (const grant of grants.values()) {
    if (grant.origin !== url.origin) continue
    return grant.token === token
      ? { live: true, key: grant.key, token, root: grant.root, origin: grant.origin }
      : { live: false, token, origin: grant.origin }
  }
  return token && ended.get(url.origin) === token ? { live: false, token, origin: url.origin } : null
}

/**
 * The file a live grant address shows, as its folder and its path in it, for saving a tab without
 * its address: the token is a secret and ends with the session. Null for any other address.
 */
export function browserFileOfUrl(rawUrl = '') {
  let url
  try { url = new URL(String(rawUrl || '')) } catch { return null }
  const [token, ...rest] = url.pathname.split('/').filter(Boolean)
  const grant = grants.get(token || '')
  if (!grant || grant.origin !== url.origin) return null
  const segments = requestedSegments(rest.join('/'))
  if (!segments) return null
  return { root: grant.root, path: segments.join('/') || grant.only, single: Boolean(grant.only) }
}

/** Called after a file a page loaded from a grant changes on disk. */
export function onBrowserFilesChanged(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export async function closeBrowserFileServer() {
  await Promise.all([...grants.values()].map(endGrant))
}
