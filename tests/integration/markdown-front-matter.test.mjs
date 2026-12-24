import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { flatFrontMatterPairs, splitMarkdownFrontMatter } from '../../src/renderer/components/markdown/markdown-front-matter.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let EditorMarkdownPreviewPane = null

before(async () => {
  EditorMarkdownPreviewPane = (await ssrLoadRendererModule('/components/editor/EditorMarkdownPreviewPane.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const preview = (markdownText) => renderToStaticMarkup(React.createElement(EditorMarkdownPreviewPane, {
  markdownText,
  currentFilePath: 'docs/guide.md',
  projectFolder: 'repo',
  onOpenWorkspaceFile: async () => ({ ok: true }),
}))

test('front matter is split from the page only when it opens the file with a key', () => {
  assert.deepEqual(splitMarkdownFrontMatter('---\ntitle: Notes\ndate: 2026-10-18\n---\n# Notes\n'), {
    frontMatter: 'title: Notes\ndate: 2026-10-18',
    body: '# Notes\n',
  })
  assert.deepEqual(splitMarkdownFrontMatter('\uFEFF---\r\ntitle: Notes\r\n...\r\nBody'), { frontMatter: 'title: Notes', body: 'Body' })
  for (const text of [
    '---\nJust a rule and a heading\n---\n',
    'Intro\n---\ntitle: x\n---\n',
    '---\ntitle: never closed\n# Body',
    ' ---\ntitle: x\n---\n',
    '---\n\n---\n',
    '',
  ]) {
    assert.deepEqual(splitMarkdownFrontMatter(text), { frontMatter: '', body: text }, JSON.stringify(text))
  }
  assert.deepEqual(splitMarkdownFrontMatter(null), { frontMatter: '', body: '' })
})

test('Windows line endings split the same way, whatever the first key holds', () => {
  for (const text of ['---\ntags:\n  - a\n  - b\n---\nBody', '---\ntitle:\nlayout: post\n---\nBody', '---\ntitle: Notes\n---\nBody']) {
    const crlf = text.replace(/\n/g, '\r\n')
    assert.ok(splitMarkdownFrontMatter(text).frontMatter, JSON.stringify(text))
    assert.deepEqual(splitMarkdownFrontMatter(crlf).frontMatter, splitMarkdownFrontMatter(text).frontMatter, JSON.stringify(crlf))
  }
  const html = preview('---\r\ntags:\r\n  - a\r\n---\r\nBody')
  assert.match(html, /data-chat-render="code-block"/, 'the YAML shows as code')
  assert.ok(!/<hr/.test(html), 'no rule')
})

test('flat front matter becomes key and value pairs; anything else stays YAML', () => {
  assert.deepEqual(flatFrontMatterPairs('title: "Release: 0.3"\nlayout: post\nauthor: \'Ana\''), [
    ['title', 'Release: 0.3'], ['layout', 'post'], ['author', 'Ana'],
  ])
  assert.equal(flatFrontMatterPairs('tags:\n  - a\n  - b'), null)
  assert.equal(flatFrontMatterPairs('# comment\ntitle: x'), null)
  assert.equal(flatFrontMatterPairs(''), null)
})

test('the editor preview shows front matter as a table or as YAML, never as a rule and heading', () => {
  const flat = preview('---\ntitle: Release notes\nlayout: post\n---\n# Notes\n\nBody.')
  assert.match(flat, /data-markdown-front-matter=""/)
  assert.match(flat, /<th scope="row"[^>]*>title<\/th><td[^>]*>Release notes<\/td>/)
  assert.match(flat, /<h1 id="notes"/)
  assert.ok(!/<hr/.test(flat), 'no rule')
  assert.ok(!/<h2/.test(flat), 'the metadata is not a heading')

  const nested = preview('---\ntitle: x\ntags:\n  - a\n---\nBody.')
  assert.ok(!nested.includes('data-markdown-front-matter'))
  assert.match(nested, /data-chat-render="code-block"/)
  assert.match(nested, /tags:/)

  const rule = preview('---\nJust a rule\n---\n')
  assert.ok(!rule.includes('data-markdown-front-matter'))
  assert.match(rule, /<hr/)
})

test('a dollar sign in front matter stays text', () => {
  const html = preview('---\nprice: $5 and $6\n---\nBody')
  assert.match(html, /<td[^>]*>\$5 and \$6<\/td>/)
})
