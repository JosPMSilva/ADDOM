import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (file) => fs.readFileSync(file, 'utf8')

test('code inside a file link keeps the link size; code inside other links keeps its own', () => {
  const prose = read('src/renderer/styles/chat-prose.css')
  const document = read('src/renderer/styles/final-answer-document.css')
  // Chat: only file links (already sized as code) hand their size to the code inside.
  assert.match(prose, /\.prose-chat a\[data-chat-file-reference="true"\] code:not\(pre code\) \{\n {2}font-size: inherit;/)
  assert.doesNotMatch(prose, /\.prose-chat a code:not\(pre code\)/)
  // Document Companion and plans render without .prose-chat and need the same rule.
  assert.match(document, /\.final-answer-link\[data-chat-file-reference="true"\] :is\(code, \.final-answer-inline-code\) \{\n {2}font-size: inherit;/)
  // Inline code lost its border, so no rule still colours one.
  assert.doesNotMatch(prose, /code:not\(\.chat-markdown-example-expr\) \{[^}]*border-color/)
  assert.doesNotMatch(prose, /chat-typo-exec-reasoning-prose code:not\(pre code\) \{[^}]*border-color/)
})

test('inline code inside any link, footnotes included, never becomes a nested file link', () => {
  const components = read('src/renderer/components/chat/final-document/final-answer-markdown-components.jsx')
  const providers = components.match(/<InsideLinkContext\.Provider value>\{children\}<\/InsideLinkContext\.Provider>/g) || []
  assert.equal(providers.length, 2)
  assert.match(components, /const filePath = insideLink \? '' : inlineCodeFileReference\(text\)/)
})
