import test from 'node:test'
import assert from 'node:assert/strict'
import {
  browserSearchUrl,
  isBlockedSite,
  isBrowserSearchText,
  normalizeBlockedSite,
  normalizeBrowserSettings,
} from '../../src/common/browser/browser-settings.mjs'

test('a blocked-site entry is a bare host name', () => {
  assert.equal(normalizeBlockedSite('https://www.Example.com/path?q=1'), 'example.com')
  assert.equal(normalizeBlockedSite('news.example.co.uk'), 'news.example.co.uk')
  assert.equal(normalizeBlockedSite('localhost:3000'), 'localhost')
  assert.equal(normalizeBlockedSite('intranet'), '')
  assert.equal(normalizeBlockedSite('   '), '')
})

test('settings keep known values and a deduplicated site list', () => {
  assert.deepEqual(normalizeBrowserSettings({ searchEngine: 'Bing', keepCookies: 'SESSION', blockedSites: ['a.com', 'www.a.com', 'bad', 'b.org'] }), {
    searchEngine: 'bing',
    keepCookies: 'session',
    blockedSites: ['a.com', 'b.org'],
  })
  assert.deepEqual(normalizeBrowserSettings({ searchEngine: 'yahoo', keepCookies: 'forever' }), {
    searchEngine: 'google',
    keepCookies: 'always',
    blockedSites: [],
  })
})

test('a blocked site covers its subdomains, not look-alike hosts', () => {
  const sites = ['example.com']
  assert.equal(isBlockedSite('https://example.com/', sites), true)
  assert.equal(isBlockedSite('https://mail.example.com/inbox', sites), true)
  assert.equal(isBlockedSite('https://notexample.com/', sites), false)
  assert.equal(isBlockedSite('https://example.com.evil.test/', sites), false)
  assert.equal(isBlockedSite('not a url', sites), false)
})

test('address-bar text is a search only when it is not an address', () => {
  for (const text of ['react hooks', 'weather', 'how to tie a tie']) assert.equal(isBrowserSearchText(text), true, text)
  for (const text of ['example.com', 'localhost:5173', 'https://x', 'about:blank', '127.0.0.1', 'host:8080/path', '[::1]']) {
    assert.equal(isBrowserSearchText(text), false, text)
  }
  assert.equal(browserSearchUrl('react hooks', 'duckduckgo'), 'https://duckduckgo.com/?q=react%20hooks')
  assert.equal(browserSearchUrl('a&b', 'unknown'), 'https://www.google.com/search?q=a%26b')
})
