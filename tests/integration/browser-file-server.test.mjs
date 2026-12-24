import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import {
  browserFileAddress,
  classifyBrowserFileUrl,
  closeBrowserFileServer,
  grantBrowserFiles,
  onBrowserFilesChanged,
  resolveBrowserFile,
  revokeBrowserFiles,
} from '../../src/main/tools/browser-file-server.mjs'
import { classifyUrl, evaluateBrowserNavigationRequestPolicy, filePageMayLoad } from '../../src/main/tools/browser-tool-policy.mjs'
import { browserFileGrantRoot, browserScreenshotFileName } from '../../src/main/ipc-handlers/browser-preview.mjs'

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-files-'))
  fs.mkdirSync(path.join(root, 'mock', 'assets'), { recursive: true })
  fs.mkdirSync(path.join(root, '.git'))
  fs.writeFileSync(path.join(root, 'mock', 'index.html'), '<title>Home</title><link rel=stylesheet href="assets/site.css">')
  fs.writeFileSync(path.join(root, 'mock', 'assets', 'site.css'), 'h1{color:red}')
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=1')
  fs.writeFileSync(path.join(root, '.git', 'config'), '[core]')
  return root
}

function get(url, { host } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    http.get({ host: target.hostname, port: target.port, path: target.pathname, headers: host ? { host } : {} }, (response) => {
      let body = ''
      response.on('data', (chunk) => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }))
    }).on('error', reject)
  })
}

test.after(() => closeBrowserFileServer())

test('a granted folder serves its files at a secret local address, without caching or referrers', async () => {
  const root = project()
  const grant = await grantBrowserFiles('t1', root)
  const page = await get(browserFileAddress(grant, 'mock/index.html'))
  assert.equal(page.status, 200)
  assert.equal(page.headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(page.headers['cache-control'], 'no-store')
  assert.equal(page.headers['referrer-policy'], 'no-referrer')
  // Scripts, styles, fetches and form posts load from this grant alone, so a page cannot send
  // what it reads to another site.
  assert.equal(page.headers['content-security-policy'], "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock")
  assert.equal(page.headers['cross-origin-resource-policy'], 'same-origin')
  assert.equal(page.headers['x-dns-prefetch-control'], 'off')
  assert.equal((await get(browserFileAddress(grant, 'mock/assets/site.css'))).headers['content-type'], 'text/css; charset=utf-8')
  // A folder shows its index page, at an address that ends in a slash so relative links resolve.
  const folder = await get(browserFileAddress(grant, 'mock'))
  assert.equal(folder.status, 301)
  assert.equal((await get(`${browserFileAddress(grant, 'mock')}/`)).body.includes('<title>Home</title>'), true)
  assert.equal(await grantBrowserFiles('t1', root), grant)
})

test('dot files, paths out of the folder, unknown grants and other host names are refused', async () => {
  const root = project()
  const grant = await grantBrowserFiles('t2', root)
  const base = browserFileAddress(grant)
  assert.equal((await get(`${base}.env`)).status, 403)
  assert.equal((await get(`${base}.git/config`)).status, 403)
  assert.equal((await get(`${base}mock/%2E%2E/.env`)).status, 403)
  assert.equal((await get(`${base}mock%2F..%2F.env`)).status, 403)
  assert.equal((await get(`${base}missing.html`)).status, 404)
  assert.equal((await get(base.replace(grant.token, 'not-a-grant'))).status, 404)
  assert.equal((await get(`${base}mock/index.html`, { host: 'rebound.example:80' })).status, 421)
})

test('only files inside the folder open, never dot files or missing ones', async () => {
  const root = project()
  assert.equal(await resolveBrowserFile(root, 'mock/index.html'), 'mock/index.html')
  assert.equal(await resolveBrowserFile(root, path.join(root, 'mock', 'index.html')), 'mock/index.html')
  await assert.rejects(resolveBrowserFile(root, '.env'), /dot file or folder/)
  await assert.rejects(resolveBrowserFile(root, '../outside.html'), /escapes the project root/)
  await assert.rejects(resolveBrowserFile(root, 'mock/missing.html'), /File not found/)
  await assert.rejects(resolveBrowserFile(root, ''), /Give the path of a file/)
})

test('a live address is the project_file class; once the session closes it is blocked', async () => {
  const root = project()
  const grant = await grantBrowserFiles('t3', root)
  const url = browserFileAddress(grant, 'mock/index.html')
  const live = await classifyUrl(url)
  assert.equal(live.targetClass, 'project_file')
  assert.equal(live.fileToken, grant.token)
  revokeBrowserFiles('t3')
  assert.equal(classifyBrowserFileUrl(url).live, false)
  const ended = await classifyUrl(url)
  assert.equal(ended.targetClass, 'blocked')
  assert.equal(ended.reason, 'ended_file_address')
  // The grant's server is closed with it: nothing answers at the old address.
  await new Promise((resolve) => setTimeout(resolve, 50))
  await assert.rejects(get(url))
})

test('every grant is its own origin, so pages of different folders share no storage', async () => {
  const one = await grantBrowserFiles('t7', project())
  const two = await grantBrowserFiles('t7', project())
  assert.notEqual(one.origin, two.origin)
  // One grant's address does not open at another grant's origin.
  assert.equal((await get(`${one.origin}/${two.token}/mock/index.html`)).status, 404)
})

test('a single-file grant serves that file and nothing else of its folder', async () => {
  const root = project()
  fs.writeFileSync(path.join(root, 'mock', 'other.html'), 'other')
  const grant = await grantBrowserFiles('t8', path.join(root, 'mock'), { only: 'index.html' })
  assert.equal((await get(browserFileAddress(grant, 'index.html'))).status, 200)
  assert.equal((await get(browserFileAddress(grant, 'other.html'))).status, 404)
  assert.equal((await get(browserFileAddress(grant, 'assets/site.css'))).status, 404)
  assert.notEqual(await grantBrowserFiles('t8', path.join(root, 'mock')), grant)
})

test('a dot file asked for by its short (8.3) name is still refused', async (t) => {
  if (process.platform !== 'win32') return t.skip('short names are a Windows feature')
  const root = project()
  fs.writeFileSync(path.join(root, '.secrets'), 'SECRET=1')
  const listing = execFileSync('cmd', ['/c', 'dir', '/x', '/a', root], { encoding: 'utf8' })
  const line = listing.split('\n').find((entry) => entry.trim().endsWith(' .secrets'))
  const short = line?.trim().split(/\s+/).at(-2) || ''
  if (!short || short === '.secrets' || short.startsWith('.')) return t.skip('short names are off on this volume')
  const grant = await grantBrowserFiles('t9', root)
  assert.equal((await get(browserFileAddress(grant, short))).status, 403)
  await assert.rejects(resolveBrowserFile(root, short), /dot file or folder/)
})

test('a page opened from files loads only its own grant; other pages are not held', async () => {
  const one = await grantBrowserFiles('t10', project())
  const two = await grantBrowserFiles('t10b', project())
  const page = browserFileAddress(one, 'mock/index.html')
  assert.equal(filePageMayLoad(page, browserFileAddress(one, 'mock/assets/site.css')), true)
  assert.equal(filePageMayLoad(page, 'https://example.com/?data=secret'), false)
  assert.equal(filePageMayLoad(page, browserFileAddress(two, 'mock/index.html')), false)
  assert.equal(filePageMayLoad(page, 'about:blank'), false)
  assert.equal(filePageMayLoad('https://example.com/', 'https://example.org/'), true)
  assert.equal(filePageMayLoad('', 'https://example.org/'), true)
})

test('from opened files the agent moves among the same grant only, and approved sites cannot load them', async () => {
  const one = await grantBrowserFiles('t4', project())
  const two = await grantBrowserFiles('t5', project())
  const policy = { targetClass: 'project_file', fileToken: one.token }
  assert.equal((await evaluateBrowserNavigationRequestPolicy(policy, browserFileAddress(one, 'mock/index.html'))).allowed, true)
  assert.equal((await evaluateBrowserNavigationRequestPolicy(policy, browserFileAddress(two, 'mock/index.html'))).reason, 'project_file_navigation_left')
  assert.equal((await evaluateBrowserNavigationRequestPolicy(policy, 'https://example.com/')).reason, 'project_file_navigation_left')
  const site = { targetClass: 'public_network', targetOrigin: 'https://example.com' }
  assert.equal((await evaluateBrowserNavigationRequestPolicy(site, browserFileAddress(one, 'mock/index.html'))).allowed, false)
})

test('a change to a file a page loaded asks for a reload; other files in the folder do not', async () => {
  const root = project()
  const grant = await grantBrowserFiles('t6', root)
  await get(browserFileAddress(grant, 'mock/assets/site.css'))
  const changes = []
  const stop = onBrowserFilesChanged((change) => changes.push(change))
  try {
    fs.writeFileSync(path.join(root, 'notes.txt'), 'unrelated')
    fs.writeFileSync(path.join(root, 'mock', 'assets', 'site.css'), 'h1{color:blue}')
    const deadline = Date.now() + 3000
    while (!changes.length && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.deepEqual(changes, [{ key: 't6', token: grant.token, path: 'mock/assets/site.css' }])
  } finally {
    stop()
  }
})

test('a page reloads for a new version of its file, never for a read of it', async () => {
  const root = project()
  const file = path.join(root, 'mock', 'index.html')
  // Whole seconds, so setting the times again below keeps the modified time exactly.
  const saved = Math.floor(Date.now() / 1000) - 60
  fs.utimesSync(file, saved, saved)
  const grant = await grantBrowserFiles('t-read', root)
  await get(browserFileAddress(grant, 'mock/index.html'))
  const changes = []
  const stop = onBrowserFilesChanged((change) => changes.push(change))
  const settle = async (until) => {
    const deadline = Date.now() + 1500
    while (!until() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  try {
    // Windows records the last access of a file on read, and the watcher sees it as a change.
    fs.utimesSync(file, saved + 30, saved)
    await settle(() => changes.length > 0)
    assert.deepEqual(changes, [])
    fs.writeFileSync(file, '<title>Home v2</title>')
    await settle(() => changes.length > 0)
    assert.deepEqual(changes, [{ key: 't-read', token: grant.token, path: 'mock/index.html' }])
  } finally {
    stop()
  }
})

test('a picked file in the project opens from the project; one elsewhere opens alone', () => {
  const root = project()
  assert.deepEqual(browserFileGrantRoot(root, path.join(root, 'mock', 'index.html')), { root, relPath: path.join('mock', 'index.html') })
  const outside = path.join(os.tmpdir(), 'elsewhere', 'page.html')
  assert.deepEqual(browserFileGrantRoot(root, outside), { root: path.dirname(outside), relPath: 'page.html', single: true })
  assert.deepEqual(browserFileGrantRoot('', outside), { root: path.dirname(outside), relPath: 'page.html', single: true })
})

test('a screenshot is named after the page, without characters Windows refuses', () => {
  assert.equal(browserScreenshotFileName('Mock: home / v2?'), 'Mock home v2.png')
  assert.equal(browserScreenshotFileName('a\\b\u0007c'), 'abc.png')
  assert.equal(browserScreenshotFileName(''), 'Page.png')
})

test("ADDOM's own data is never served from a granted folder, nor opened", async (t) => {
  const root = project()
  const profile = path.join(root, 'profile')
  fs.mkdirSync(profile)
  fs.writeFileSync(path.join(profile, 'vault.json'), 'SYNTHETIC_VAULT')
  fs.writeFileSync(path.join(profile, 'index.html'), '<title>Profile</title>')
  const before = process.env.ADDOM_USER_DATA_PATH
  process.env.ADDOM_USER_DATA_PATH = profile
  t.after(() => { if (before === undefined) delete process.env.ADDOM_USER_DATA_PATH; else process.env.ADDOM_USER_DATA_PATH = before })
  const grant = await grantBrowserFiles('t-protected', root)
  const vault = await get(browserFileAddress(grant, 'profile/vault.json'))
  assert.equal(vault.status, 403)
  assert.equal(vault.body.includes('SYNTHETIC_VAULT'), false)
  // A folder's index page is checked the same way as a file asked for by name.
  assert.equal((await get(`${browserFileAddress(grant, 'profile')}/`)).status, 403)
  await assert.rejects(resolveBrowserFile(root, 'profile/vault.json'), /protected/)
  assert.equal((await get(browserFileAddress(grant, 'mock/index.html'))).status, 200)
})

test('a folder swapped for a link while a file is served never serves the link target', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-files-race-'))
  const root = path.join(base, 'root')
  const outside = path.join(base, 'outside')
  fs.mkdirSync(path.join(root, 'mock'), { recursive: true })
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(root, 'mock', 'index.html'), 'INSIDE_FILE')
  fs.writeFileSync(path.join(outside, 'index.html'), 'OUTSIDE_FILE')
  const grant = await grantBrowserFiles('t-race', root)
  const target = path.join(root, 'mock', 'index.html')
  // Windows refuses to rename a folder while a file in it is open; either way the swap fails.
  const swap = () => {
    try { fs.renameSync(path.join(root, 'mock'), path.join(root, `old-${Date.now()}`)) } catch { return false }
    fs.symlinkSync(outside, path.join(root, 'mock'), 'junction')
    return true
  }
  const unswap = () => {
    fs.rmdirSync(path.join(root, 'mock'))
    const old = fs.readdirSync(root).find((name) => name.startsWith('old-'))
    fs.renameSync(path.join(root, old), path.join(root, 'mock'))
  }
  const { default: fsp } = await import('node:fs/promises')
  const realpath = fsp.realpath
  const open = fsp.open
  t.after(() => { fsp.realpath = realpath; fsp.open = open })

  // Swapped after the file is open and its place checked: the place no longer holds that file.
  let once = true
  let swapped = false
  fsp.realpath = async function (value, ...rest) {
    const resolved = await realpath.call(this, value, ...rest)
    if (once && String(value) === target) { once = false; swapped = swap() }
    return resolved
  }
  let answer = await get(browserFileAddress(grant, 'mock/index.html'))
  assert.equal(once, false)
  assert.equal(answer.body.includes('OUTSIDE_FILE'), false)
  assert.equal(answer.status, swapped ? 403 : 200)
  fsp.realpath = realpath
  if (swapped) unswap()

  // Swapped just for the open and put back before the checks: the open file is not the checked one.
  fsp.open = async function (value, ...rest) {
    if (String(value) !== target) return await open.call(this, value, ...rest)
    assert.equal(swap(), true)
    try { return await open.call(this, value, ...rest) } finally { unswap() }
  }
  answer = await get(browserFileAddress(grant, 'mock/index.html'))
  assert.equal(answer.status, 403)
  assert.equal(answer.body.includes('OUTSIDE_FILE'), false)
  fsp.open = open
  assert.equal((await get(browserFileAddress(grant, 'mock/index.html'))).body, 'INSIDE_FILE')
})

test('a policy set for another tab cannot free a page opened from files', async () => {
  const { allowMainFrameNavigation, withSessionNavigationPolicy } = await import('../../src/main/tools/browser-tool-policy.mjs')
  const grant = await grantBrowserFiles('t11', project())
  const filePage = browserFileAddress(grant, 'mock/index.html')
  const session = { page: { url: () => 'https://other-tab.example/' }, navigationPolicy: null }
  await withSessionNavigationPolicy(session, { targetClass: 'user_preview' }, async () => {
    assert.equal(await allowMainFrameNavigation(session, 'https://example.com/?data=secret', filePage), false)
    assert.equal(session.lastNavigationBlock.reason, 'project_file_navigation_left')
    assert.equal(await allowMainFrameNavigation(session, 'https://example.com/', 'https://other-tab.example/'), true)
  })
  // The file tab itself navigating under its own deliberate policy stays possible.
  const own = { page: { url: () => filePage }, navigationPolicy: null }
  await withSessionNavigationPolicy(own, { targetClass: 'user_preview' }, async () => {
    assert.equal(await allowMainFrameNavigation(own, 'https://example.com/', filePage), true)
  })
})
