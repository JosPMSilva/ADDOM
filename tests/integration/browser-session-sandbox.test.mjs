import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBrowserLaunchAttempts, headlessBrowserLaunchOptions, linuxSandboxRestrictionHint } from '../../src/main/tools/browser-session-runtime.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

test('the headless browser keeps the Chromium sandbox', () => {
  const options = headlessBrowserLaunchOptions('http://127.0.0.1:5000')
  assert.equal(options.chromiumSandbox, true)
  assert.equal(options.headless, true)
  assert.ok(!options.args.includes('--no-sandbox'))
  assert.ok(!options.args.includes('--disable-setuid-sandbox'))
  assert.ok(options.args.includes('--proxy-server=http://127.0.0.1:5000'))
})

test('the egress proxy flag is always passed, even when empty', () => {
  assert.ok(headlessBrowserLaunchOptions('').args.includes('--proxy-server='))
})

test('self-updating system browsers are tried before the pinned Chromium', () => {
  const base = headlessBrowserLaunchOptions('http://127.0.0.1:5000')
  const attempts = buildBrowserLaunchAttempts(base, '/b/chrome.exe')
  assert.deepEqual(attempts.map((a) => a.label), [
    'Chrome',
    'Microsoft Edge',
    'bundled Chromium (/b/chrome.exe)',
    'Playwright default browser resolution',
  ])
  assert.equal(attempts[0].options.channel, 'chrome')
  assert.equal(attempts[1].options.channel, 'msedge')
  assert.equal(attempts[2].options.executablePath, '/b/chrome.exe')
  for (const attempt of attempts) assert.equal(attempt.options.chromiumSandbox, true)
})

test('without system browsers only the pinned Chromium is tried', () => {
  const base = headlessBrowserLaunchOptions('')
  assert.deepEqual(
    buildBrowserLaunchAttempts(base, '/b/chrome.exe', { allowSystemBrowserFallback: false }).map((a) => a.label),
    ['bundled Chromium (/b/chrome.exe)'],
  )
  assert.deepEqual(buildBrowserLaunchAttempts(base, '', { allowSystemBrowserFallback: false }), [])
  assert.deepEqual(buildBrowserLaunchAttempts(base, '').map((a) => a.label), [
    'Chrome',
    'Microsoft Edge',
    'Playwright default browser resolution',
  ])
})

async function sourceFiles(dir) {
  const out = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await sourceFiles(full))
    else if (/\.(mjs|cjs|js|jsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

test('no app code turns the Chromium sandbox off', async () => {
  const offenders = []
  for (const file of await sourceFiles(path.join(ROOT, 'src'))) {
    const text = await fs.readFile(file, 'utf8')
    if (/--no-sandbox|--disable-setuid-sandbox|chromiumSandbox:\s*false|sandbox:\s*false/.test(text)) {
      offenders.push(path.relative(ROOT, file))
    }
  }
  assert.deepEqual(offenders, [])
})

test('a Linux launch failure names the user-namespace restriction only when the kernel sets it', async () => {
  const read = (value) => async () => value
  const hint = await linuxSandboxRestrictionHint({ platform: 'linux', readFile: read('1\n') })
  assert.match(hint, /apparmor_restrict_unprivileged_userns = 1/)
  assert.match(hint, /chromium\.googlesource\.com\/.*apparmor-userns-restrictions\.md/)
  assert.equal(await linuxSandboxRestrictionHint({ platform: 'linux', readFile: read('0\n') }), '')
  assert.equal(await linuxSandboxRestrictionHint({
    platform: 'linux',
    readFile: async () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }) },
  }), '')
  assert.equal(await linuxSandboxRestrictionHint({ platform: 'win32', readFile: read('1') }), '')
})
