import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import ReactMarkdown from 'react-markdown'
import { renderToStaticMarkup } from 'react-dom/server'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

import remarkSoftBreaks from '../../src/renderer/components/markdown/remark-soft-breaks.mjs'
import { resolveMarkdownRuntimeRemarkPlugins } from '../../src/renderer/components/markdown/markdown-runtime-plugins.mjs'
import { getSharedMarkdownRemarkPlugins } from '../../src/renderer/components/markdown/markdown-plugin-config.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let FinalAnswerDocument = null
let AssistantRichContent = null

before(async () => {
  FinalAnswerDocument = (await ssrLoadRendererModule('/components/chat/final-document/FinalAnswerDocument.jsx'))?.default || null
  AssistantRichContent = (await ssrLoadRendererModule('/components/chat/AssistantRichContent.jsx'))?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

function readSource(relativePath) {
  return fs.readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8')
}

function parseChatTree(markdown) {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkSoftBreaks)
  return processor.runSync(processor.parse(markdown))
}

function renderHtml(markdown, { softLineBreaks = false } = {}) {
  return renderToStaticMarkup(React.createElement(
    ReactMarkdown,
    { remarkPlugins: resolveMarkdownRuntimeRemarkPlugins({ softLineBreaks }) },
    markdown,
  ))
}

test('a single line ending inside a paragraph becomes a break node', () => {
  const tree = parseChatTree('a\nb')
  assert.equal(tree.children.length, 1)
  assert.deepEqual(
    tree.children[0].children.map((node) => node.type === 'text' ? node.value : node.type),
    ['a', 'break', 'b'],
  )
  assert.equal(renderHtml('a\nb', { softLineBreaks: true }), '<p>a<br/>\nb</p>')
  assert.equal(renderHtml('a\nb'), '<p>a\nb</p>')
})

test('line-per-item replies keep every line', () => {
  const lines = Array.from({ length: 40 }, (_, index) => String(index + 1)).concat('ALPHADONE')
  const html = renderHtml(lines.join('\n'), { softLineBreaks: true })
  assert.equal((html.match(/<br\/>/g) || []).length, lines.length - 1)
  assert.equal((html.match(/<p>/g) || []).length, 1)
})

test('fenced code, inline code, blank-line paragraphs, lists, headings and tables render as before', () => {
  const fenced = '```\nline one\nline two\n```'
  assert.equal(parseChatTree(fenced).children[0].value, 'line one\nline two')
  assert.equal(renderHtml(fenced, { softLineBreaks: true }), renderHtml(fenced))

  const paragraphs = parseChatTree('a\n\nb')
  assert.deepEqual(paragraphs.children.map((node) => node.type), ['paragraph', 'paragraph'])
  assert.equal(renderHtml('a\n\nb', { softLineBreaks: true }), '<p>a</p>\n<p>b</p>')

  for (const markdown of [
    '- one\n- two\n- three',
    '1. first\n2. second',
    '# Title\n\nBody',
    '| A | B |\n| --- | --- |\n| 1 | 2 |',
    'Use `npm test` here.',
  ]) {
    assert.equal(renderHtml(markdown, { softLineBreaks: true }), renderHtml(markdown), markdown)
  }
})

test('the editor preview keeps standard CommonMark without the soft-break plugin', () => {
  assert.ok(!getSharedMarkdownRemarkPlugins().includes(remarkSoftBreaks))
  assert.ok(!resolveMarkdownRuntimeRemarkPlugins({}).includes(remarkSoftBreaks))
  assert.ok(!resolveMarkdownRuntimeRemarkPlugins({ remarkPlugins: getSharedMarkdownRemarkPlugins() }).includes(remarkSoftBreaks))
  assert.ok(resolveMarkdownRuntimeRemarkPlugins({ cacheKey: 'reply', softLineBreaks: true }).includes(remarkSoftBreaks))
  const previewSource = readSource('src/renderer/components/editor/EditorMarkdownPreviewPane.jsx')
  assert.doesNotMatch(previewSource, /softLineBreaks|remark-soft-breaks/)
})

test('chat final answers keep single line breaks while streaming and once settled', () => {
  assert.equal(typeof FinalAnswerDocument, 'function')
  const text = '1\n2\n3\nALPHADONE'
  for (const isStreaming of [true, false]) {
    const html = renderToStaticMarkup(React.createElement(FinalAnswerDocument, {
      text,
      messageId: `soft-breaks-${isStreaming ? 'streaming' : 'settled'}`,
      isStreaming,
    }))
    assert.equal((html.match(/<br\/>/g) || []).length, 3, html)
  }
})

test('shared chat prose keeps single line breaks', () => {
  assert.equal(typeof AssistantRichContent, 'function')
  const html = renderToStaticMarkup(React.createElement(AssistantRichContent, {
    mode: 'assistant-message',
    keyPrefix: 'soft-breaks',
    text: '**Steps**\nfirst\nsecond',
  }))
  assert.equal((html.match(/<br\/>/g) || []).length, 2, html)
})
