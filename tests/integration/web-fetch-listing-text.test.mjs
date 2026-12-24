import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import dns from 'node:dns/promises'
import { fetchPage, MAX_ARCHIVED_PAGE_JSON_CHARS } from '../../src/main/tools/web-fetch-tool.mjs'
import { captureOriginalToolResult, originalToolResult } from '../../src/main/chat/tool-result-original.mjs'

async function fetchFixture(html, options = {}) {
  const originalLookup = dns.lookup, originalFetch = global.fetch
  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }]
  global.fetch = async () => new Response(html, { headers: { 'content-type': 'text/html' } })
  try {
    return await fetchPage('', { url: 'https://shop.example/listing', reason: 'Compare offers' }, options)
  } finally {
    dns.lookup = originalLookup
    global.fetch = originalFetch
  }
}

test('listing prices in cards, spans and table cells survive in document order', async () => {
  const text = await fetchFixture(`<html><head><title>Offers &amp; stock</title></head><body>
    <ul><li><header><h2>Wireless mouse</h2></header><div><span>79,<span>98</span></span><span>&nbsp;&euro;</span></div>
    <div>In stock</div><a href="/offer/mouse">View offer</a></li></ul>
    <table><tr><td>Keyboard</td><td><span>&#8364;49.50</span></td></tr></table>
    <div>Last offer: <b>€29.00</b></div></body></html>`)
  assert.match(text, /Title: Offers & stock/)
  assert.match(text, /Wireless mouse[\s\S]*79,98\s*€[\s\S]*In stock[\s\S]*Keyboard[\s\S]*€49\.50[\s\S]*€29\.00/)
  assert.match(text, /https:\/\/shop\.example\/offer\/mouse/)
  assert.equal((text.match(/79,98/g) || []).length, 1)
})

test('the archived page source retains extracted text beyond the model preview plus typed URL/time/provenance', async () => {
  const facts = []
  const preview = await fetchFixture(`<title>Archived</title><p>${'Extracted evidence '.repeat(1200)}FINAL_ARCHIVE_EVIDENCE</p>`, {
    onExecutionFact: fact => facts.push(fact),
  })
  assert.ok(!preview.includes('FINAL_ARCHIVE_EVIDENCE'))
  const source = facts.find(f => f.type === 'source_archive')?.payload
  assert.equal(source?.kind, 'web_page')
  assert.equal(source.url, 'https://shop.example/listing')
  assert.equal(source.untrusted, true)
  assert.ok(source.fetchedAt > 0)
  assert.ok(source.text.includes('FINAL_ARCHIVE_EVIDENCE'))
  const original = originalToolResult({ content: preview, meta: { originalToolResult: captureOriginalToolResult(preview, 'web', preview), executionFacts: facts } }, 'web')
  assert.equal(original.text, source.text)
  assert.equal(original.provenance, 'archived_extracted_web_text')
})

test('a page too large to store whole is kept up to the limit, and the result says so', async () => {
  const facts = []
  // Quotes double in JSON, so this page outgrows the limit only once it is stored.
  const preview = await fetchFixture(`<title>Large</title><p>${'"a" '.repeat(300_000)}LAST_WORDS</p>`, {
    onExecutionFact: fact => facts.push(fact),
  })
  const { text, contentHash, responseBodyTruncated } = facts.find(f => f.type === 'source_archive').payload
  assert.ok(JSON.stringify(text).length <= MAX_ARCHIVED_PAGE_JSON_CHARS)
  assert.ok(text.length > 900_000)
  assert.equal(text.includes('LAST_WORDS'), false)
  assert.equal(contentHash, createHash('sha256').update(text).digest('hex'))
  assert.equal(responseBodyTruncated, true)
  assert.ok(preview.includes(`Only the first ${text.length.toLocaleString('en-US')} characters are kept`))
  assert.doesNotMatch(preview, /The whole page is kept/)
})

test('hidden content and long redirect links do not displace listing evidence', async () => {
  const cards = Array.from({ length: 48 }, (_, index) => `<li><h2>Offer ${index}</h2>
    <span>€${index + 10}.50</span><a href="https://ads.example/redirect?${'x'.repeat(900)}">Sponsored</a></li>`).join('')
  const text = await fetchFixture(`<title>Listing</title><script>script secret price</script>
    <style>.price { color: red }</style><nav>navigation noise</nav>
    <div hidden>hidden price</div><div aria-hidden="true">duplicate price</div>
    <div style="display: none">invisible price</div><template>template price</template>
    <ul>${cards}</ul><a href="/last-offer">Last offer</a>`)
  assert.match(text, /Offer 47[\s\S]*€57\.50/)
  assert.match(text, /https:\/\/shop\.example\/last-offer/)
  assert.doesNotMatch(text, /script secret|navigation noise|hidden price|duplicate price|invisible price|template price|ads\.example|x{100}|Content truncated/)
  assert.ok(text.length < 12_000)
})

test('a page with no readable text says so, and a long page says where the rest is kept', async () => {
  const empty = await fetchFixture('<html><head><title>App</title><script>render()</script></head><body><div id="root"></div></body></html>')
  assert.match(empty, /Title: App/)
  assert.match(empty, /\[The page has no readable text in its HTML\. It may be built by scripts in the browser; browser_action, if available, can load it\.\]/)
  const long = await fetchFixture(`<html><body>${Array.from({ length: 1500 }, (_, i) => `<p>Paragraph ${i} of the long page.</p>`).join('')}</body></html>`)
  assert.match(long, /\[Content cut at 12,000 of [\d,]+ characters\. The whole page is kept: search_conversation with its URL gives its source_id, and read_source with offset 12000 reads on\.\]$/)
  assert.doesNotMatch(long, /no readable text/)
})
