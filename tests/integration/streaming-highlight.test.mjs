import test from 'node:test'
import assert from 'node:assert/strict'
import { nextStreamingHighlight, STREAMING_HIGHLIGHT_INTERVAL_MS } from '../../src/renderer/components/chat/use-streaming-highlight.mjs'

test('a growing fence is highlighted once per interval, with the new tail escaped and plain', () => {
  let calls = 0
  const highlight = (content) => { calls += 1; return `<span class="hl">${content}</span>` }
  let state = nextStreamingHighlight(null, { content: 'const a', label: 'js', highlight, now: 0 })
  assert.equal(calls, 1)
  for (let index = 1; index <= 20; index += 1) {
    state = nextStreamingHighlight(state.last, { content: `const a = ${'1'.repeat(index)} <b>`, label: 'js', highlight, now: index * 5 })
  }
  assert.equal(calls, 1, 'chunks inside the interval reuse the last highlight')
  assert.equal(state.pending, true)
  assert.ok(state.html.endsWith('&lt;b&gt;'), 'the plain tail is escaped')
  state = nextStreamingHighlight(state.last, { content: 'const a = 1 <b>', label: 'js', highlight, now: STREAMING_HIGHLIGHT_INTERVAL_MS + 1 })
  assert.equal(calls, 2)
  assert.equal(state.pending, false)
  const edited = nextStreamingHighlight(state.last, { content: 'let b', label: 'js', highlight, now: STREAMING_HIGHLIGHT_INTERVAL_MS + 2 })
  assert.equal(calls, 3, 'text that does not extend the last one is highlighted at once')
  assert.equal(edited.html, '<span class="hl">let b</span>')
})
