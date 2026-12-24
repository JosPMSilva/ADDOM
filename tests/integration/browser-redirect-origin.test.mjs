import test from 'node:test'
import assert from 'node:assert/strict'

import { isEquivalentRedirectOrigin } from '../../src/main/utils/ssrf-guard.mjs'
import { withApprovedBrowserDocument } from '../../src/main/tools/browser-tool-origin-binding.mjs'

test('an apex <-> www redirect and an https upgrade stay within the approved origin', () => {
  assert.equal(isEquivalentRedirectOrigin('https://addom.app', 'https://www.addom.app'), true)
  assert.equal(isEquivalentRedirectOrigin('https://www.example.test', 'https://example.test'), true)
  assert.equal(isEquivalentRedirectOrigin('http://example.test', 'https://www.example.test'), true)
})

test('other host, scheme or port changes are still drift', () => {
  assert.equal(isEquivalentRedirectOrigin('https://addom.app', 'https://evil.addom.app'), false)
  assert.equal(isEquivalentRedirectOrigin('https://addom.app', 'https://addom.app.evil.test'), false)
  assert.equal(isEquivalentRedirectOrigin('https://addom.app', 'https://wwwaddom.app'), false)
  assert.equal(isEquivalentRedirectOrigin('https://example.test', 'http://example.test'), false)
  assert.equal(isEquivalentRedirectOrigin('https://example.test', 'https://www.example.test:8443'), false)
  assert.equal(isEquivalentRedirectOrigin('about:blank', 'https://example.test'), false)
  assert.equal(isEquivalentRedirectOrigin('', ''), false)
})

function pageAt(href, protocol) {
  const documentElement = { asElement: () => documentElement, dispose: async () => {} }
  return {
    evaluateHandle: async (fn, arg) => {
      const saved = { location: globalThis.location, document: globalThis.document }
      globalThis.location = { href, protocol, origin: 'null' }
      globalThis.document = { documentElement }
      try { return fn(arg) } finally { Object.assign(globalThis, saved) }
    },
  }
}

test('the error page left by a blocked load counts as the blank page the session reports', async () => {
  const approval = (targetOrigin) => ({ action: 'get_page_info', targetOrigin })
  const page = pageAt('chrome-error://chromewebdata/', 'chrome-error:')
  assert.equal(await withApprovedBrowserDocument(page, approval('about:blank'), 'get_page_info', async () => 'ok'), 'ok')
  await assert.rejects(
    () => withApprovedBrowserDocument(page, approval('https://addom.app'), 'get_page_info', async () => 'ok'),
    /origin changed/,
  )
})
