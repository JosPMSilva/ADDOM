import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let AssistantRichContent = null
let normalizeAssistantDisplayProse = null

before(async () => {
  AssistantRichContent = (await ssrLoadRendererModule('/components/chat/AssistantRichContent.jsx')).default
  normalizeAssistantDisplayProse = (await ssrLoadRendererModule('/components/chat/message-bubble-render-utils.mjs')).normalizeAssistantDisplayProse
})

after(async () => {
  await closeViteSsrLoader()
})

const render = (text) => renderToStaticMarkup(React.createElement(AssistantRichContent, { text }))

test('a paragraph cut mid-stream is still joined to the prose before it', () => {
  assert.equal(normalizeAssistantDisplayProse('I read the file\n\nand found two callers.'), 'I read the file and found two callers.')
  assert.equal(normalizeAssistantDisplayProse('Done.\n\nNow the tests.'), 'Done. Now the tests.')
})

test('a paragraph after a heading stays out of the heading', () => {
  const html = render('### Fresh-start smoke test\n\nUsed a new temporary database, separate from `data/app.db`.\n\n- Database initialized.')
  assert.match(html, /<h3[^>]*>Fresh-start smoke test<\/h3>/)
  assert.match(html, /<p[^>]*>Used a new temporary database/)
})

test('a label after a list starts its own paragraph and the next list stays separate', () => {
  const html = render('Chosen stack:\n\n- Node.js\n- JSON persistence planned\n\nIncluded:\n\n- Health endpoint\n- Passing test')
  assert.match(html, /<li[^>]*>(?:<p[^>]*>)?JSON persistence planned(?:<\/p>)?<\/li>/)
  assert.match(html, /<p[^>]*>Included:<\/p>/)
  assert.equal((html.match(/<ul\b/g) || []).length, 2)
})

test('a sentence after a table is shown, not swallowed as an extra cell', () => {
  const html = render('| URL | Status |\n|---|---|\n| https://example.test/a | 200 |\n\nNo feature work has started.')
  assert.match(html, /<table/)
  assert.match(html, /<p[^>]*>No feature work has started\.<\/p>/)
})

test('a paragraph after a quote, rule or fence is never joined into it', () => {
  assert.equal(normalizeAssistantDisplayProse('> Quoted note\n\nNext paragraph.'), '> Quoted note\n\nNext paragraph.')
  assert.equal(normalizeAssistantDisplayProse('Intro.\n\n---\n\nAfter the rule.'), 'Intro.\n\n---\n\nAfter the rule.')
  assert.equal(normalizeAssistantDisplayProse('```\ncode\n```\n\nThen prose.'), '```\ncode\n```\n\nThen prose.')
})

test('blocks without a marker on their last line keep their boundaries too', () => {
  const table = render('URL | Status\n--- | ---\na.test | 200\n\nNo feature work has started.')
  assert.match(table, /<p\b[^>]*>No feature work has started\.<\/p>/)
  assert.ok(!/<td[^>]*>[^<]*(?:<[^>]+>)*[^<]*No feature work/.test(table), 'the sentence is not in a cell')

  const list = render('- Long item\n  continuation text\n\nNext paragraph.')
  assert.match(list, /<p\b[^>]*>Next paragraph\.<\/p>/)
  assert.ok(!/<li[^>]*>(?:(?!<\/li>)[\s\S])*Next paragraph/.test(list), 'the paragraph is not in the list item')

  const setext = render('Heading\n=======\n\nNext paragraph.')
  assert.match(setext, /<h1\b[^>]*>Heading<\/h1>/)
  assert.match(setext, /<p\b[^>]*>Next paragraph\.<\/p>/)
})

test('prose is never joined onto a block that starts with a word', () => {
  for (const text of [
    'Results:\n\nURL | Status\n--- | ---\na.test | 200',
    'Intro text\n\nHeading\n=======',
    'Intro text\n\n    indented code',
  ]) {
    assert.equal(normalizeAssistantDisplayProse(text), text, text)
  }
  assert.equal(normalizeAssistantDisplayProse('I read the file\n\nand found\n\ntwo callers.'), 'I read the file and found two callers.')
})

test('a table with long cells stays a table in the stream, as in the final answer', () => {
  const html = render([
    '| Failure mode | Detection signal |',
    '| --- | --- |',
    '| Local ground subsidence or uplift | One gauge’s relative sea-level trend diverges from neighbouring gauges or GNSS measurements. |',
    '| Benchmark movement or damage | Repeat levelling finds changed height differences between the gauge and nearby benchmarks. |',
  ].join('\n'))
  assert.match(html, /<table/)
  assert.match(html, /<th[^>]*>(?:<div[^>]*>)?Failure mode/)
  assert.doesNotMatch(html, /chat-markdown-record-(list|card)/)
})
