import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let HistoryEventRow = null
let HistoryEventDetail = null

before(async () => {
  const leafMod = await ssrLoadRendererModule('/components/memory/MemoryPanelLeafComponents.jsx')
  HistoryEventRow = leafMod?.HistoryEventRow || null
  HistoryEventDetail = leafMod?.HistoryEventDetail || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('Memory is the open-book page, and its heading names the project', () => {
  const panelSource = fs.readFileSync('src/renderer/components/MemoryPanel.jsx', 'utf8')
  const pagesSource = fs.readFileSync('src/renderer/components/app-pages.mjs', 'utf8')

  assert.match(pagesSource, /id: 'memory', label: 'Memory', icon: 'book-open'/)
  assert.match(panelSource, /\{projectName\}<\/>/)
})

test('Thread history uses flat evidence rows without card chrome', () => {
  const historyHtml = renderToStaticMarkup(React.createElement(HistoryEventRow, {
    entry: {
      eventId: 'history-flat-row-1',
      kind: 'assistant_message',
      content: 'Verification completed.',
      createdAt: 1700000000000,
    },
    locale: 'en',
  }))
  const leafSource = fs.readFileSync('src/renderer/components/memory/MemoryPanelLeafComponents.jsx', 'utf8')

  assert.match(historyHtml, /data-memory-history-entry="true"/)
  assert.doesNotMatch(leafSource, /bg-gradient|bg-danger-bg|backdrop-blur|shadow-(?:sm|md|2xl)/)
})

test('Thread History renders Markdown paragraphs, emphasis and fenced code', () => {
  const html = renderToStaticMarkup(React.createElement(HistoryEventDetail, {
    entry: { eventId: 'markdown-history', kind: 'assistant_message', content: '**Verified**\n\n```javascript\nconst ok = true\n```', createdAt: 1 },
    locale: 'en',
  }))
  assert.match(html, /<strong>Verified<\/strong>/)
  assert.match(html, /<pre><code class="hljs language-javascript"/)
  assert.doesNotMatch(html, /```javascript|\*\*Verified\*\*/)
})
