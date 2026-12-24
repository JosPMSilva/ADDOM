import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownParseCache, markdownParseCache } from '../../src/common/chat/markdown-parse-cache.mjs'
import { projectStreamingFinalDocument } from '../../src/common/chat/final-document-stream-projector.mjs'

test('identical message text is parsed once and cached trees are isolated from transforms', () => {
  const cache = createMarkdownParseCache()
  const first = cache.parse('reply', '**Authored** text.\n\n- Item')
  first.children[0].children.length = 0
  const second = cache.parse('reply', '**Authored** text.\n\n- Item')
  assert.ok(second.children[0].children.length > 0)
  assert.equal(cache.parseCount, 1)
  cache.parse('reply', 'Changed text')
  cache.parse('another-reply', 'Changed text')
  assert.equal(cache.parseCount, 3)
})

test('streaming prefixes do not retain cloned trees or evict settled replies', () => {
  const cache = createMarkdownParseCache({ maxEntries: 2, maxSourceChars: 100 })
  cache.parse('settled', 'A completed reply')
  for (let length = 1; length <= 100; length += 1) cache.parse('stream', 'x'.repeat(length), { retain: false })
  assert.equal(cache.size, 1)
  cache.parse('settled', 'A completed reply')
  assert.equal(cache.parseCount, 101)
})

test('unsettled document projections leave the shared parse cache unchanged', () => {
  const before = markdownParseCache.size
  let previous = null
  for (let length = 1; length <= 30; length += 1) {
    previous = projectStreamingFinalDocument({ previous, messageId: 'unsettled-fixture', text: 'x'.repeat(length), settled: false })
  }
  assert.equal(markdownParseCache.size, before)
  projectStreamingFinalDocument({ previous, messageId: 'unsettled-fixture', text: previous.text, settled: true })
  assert.equal(markdownParseCache.size, before + 1)
})

test('cache evicts the least recently used entry and bounds retained source text', () => {
  const cache = createMarkdownParseCache({ maxEntries: 2, maxSourceChars: 10 })
  cache.parse('one', 'one')
  cache.parse('two', 'two')
  cache.parse('one', 'one')
  cache.parse('three', 'three')
  assert.equal(cache.size, 2)
  cache.parse('two', 'two')
  assert.equal(cache.parseCount, 4)
  cache.parse('large', 'A document larger than the cache')
  assert.equal(cache.size, 2)
  cache.parse('large', 'A document larger than the cache')
  assert.equal(cache.parseCount, 6)
})
