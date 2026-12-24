import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import { fetchPage, fetchedContentKind } from '../../src/main/tools/web-fetch-tool.mjs'

async function fetchAs(body, contentType) {
  const originalLookup = dns.lookup, originalFetch = global.fetch
  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }]
  global.fetch = async () => new Response(body, { headers: contentType ? { 'content-type': contentType } : {} })
  try {
    return await fetchPage('', { url: 'https://docs.example/api.md', reason: 'Read the docs' }, {})
  } finally {
    dns.lookup = originalLookup
    global.fetch = originalFetch
  }
}

test('a Markdown page is returned as sent, with its URL', async () => {
  const text = await fetchAs('# Streaming\n\nSet `stream: true`.\n', 'text/markdown; charset=utf-8')
  assert.match(text, /^URL: https:\/\/docs\.example\/api\.md\nResponse: HTTP 200, text\/markdown\n/)
  assert.match(text, /# Streaming\n\nSet `stream: true`\./)
})

test('a failed connection says why', async () => {
  const originalLookup = dns.lookup, originalFetch = global.fetch
  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }]
  global.fetch = async () => {
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('self-signed certificate'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }) })
  }
  try {
    await assert.rejects(fetchPage('', { url: 'https://docs.example/', reason: 'Read the docs' }, {}), {
      message: 'Could not connect to https://docs.example/: self-signed certificate, DEPTH_ZERO_SELF_SIGNED_CERT',
      code: 'WEB_FETCH_CONNECTION_FAILED',
    })
  } finally {
    dns.lookup = originalLookup
    global.fetch = originalFetch
  }
})

test('an HTML page names its status and media type too', async () => {
  const text = await fetchAs('<html><head><title>Docs</title></head><body><p>Hello</p></body></html>', 'text/html; charset=utf-8')
  assert.match(text, /^URL: https:\/\/docs\.example\/api\.md\nResponse: HTTP 200, text\/html\n/)
})

test('text formats are read; HTML is reduced to its text; binary types are refused', async () => {
  for (const type of ['text/plain', 'text/markdown', 'text/x-markdown', 'text/csv', 'text/xml', 'application/json',
    'application/problem+json', 'application/atom+xml', 'application/x-ndjson', 'application/yaml']) {
    assert.equal(fetchedContentKind(type), 'text', type)
  }
  assert.equal(fetchedContentKind('text/html; charset=utf-8'), 'html')
  assert.equal(fetchedContentKind('application/xhtml+xml'), 'html')
  for (const type of ['application/pdf', 'image/png', 'application/octet-stream', 'application/zip', '']) {
    assert.equal(fetchedContentKind(type), null, type)
  }
  const json = await fetchAs('{"models":["a"]}', 'application/json')
  assert.match(json, /\{"models":\["a"\]\}/)
  await assert.rejects(fetchAs('%PDF-1.7', 'application/pdf'), { code: 'WEB_FETCH_UNSUPPORTED_CONTENT' })
})

test('a page with broken surrogate characters is read, not refused', async () => {
  const { extractWebPageText } = await import('../../src/main/tools/web-fetch-html-text.mjs')
  const page = extractWebPageText('<title>Odd</title><p>before \uDC00\uDC00 after</p><p>next</p>', 'https://example.com/')
  assert.equal(page.title, 'Odd')
  assert.equal(page.bodyLines.length, 2)
  assert.match(page.bodyLines[0], /^before .* after$/)
})
