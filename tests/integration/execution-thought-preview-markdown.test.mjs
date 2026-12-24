import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let CanonicalExecutionStream = null
before(async () => {
  CanonicalExecutionStream = (await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx'))?.default || null
})
after(async () => { await closeViteSsrLoader() })

const THOUGHT = [
  'Checking the routes first.',
  '',
  '**Files created** so far: `notes/a.txt`',
  'Next I will read `README.md`.',
].join('\n')
const render = (props) => renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { collapseReasoning: true, ...props }))

test('the live execution thought passes streaming state to its unclosed code fence', () => {
  const items = [{ id: 'code', kind: 'reasoning', label: '```js\nconst value = 1;' }]
  // Reasoning shown inline (not collapsed) renders the open fence as a streaming code block.
  const live = render({ live: true, collapseReasoning: false, items })
  assert.match(live, /data-chat-render="code-block"/)
  assert.doesNotMatch(live, /raw-fallback|```js/)
  // Collapsed, the thought being written is one row; its text opens with the row.
  assert.doesNotMatch(render({ live: true, items }), /code-block|const value/)
  const settled = render({ live: false, collapseReasoning: false, items })
  assert.match(settled, /border-raw-fallback-border/)
})

test('the thought still streaming is one collapsed Thinking… row', () => {
  const html = render({ live: true, items: [{ id: 'r1', kind: 'reasoning', label: THOUGHT }] })
  assert.match(html, /Thinking…/)
  assert.match(html, /data-thought-collapsed="true"/)
  assert.doesNotMatch(html, /Checking the routes first|Files created/)
})

test('earlier thoughts and settled turns stay folded', () => {
  const earlier = render({ live: true, items: [
    { id: 'r1', kind: 'reasoning', label: THOUGHT },
    { id: 't1', kind: 'tool', label: 'Read README.md', status: 'done' },
  ] })
  assert.doesNotMatch(earlier, /execution-thought-streaming/)
  assert.doesNotMatch(earlier, /Checking the routes first/)
  const settled = render({ live: false, items: [{ id: 'r1', kind: 'reasoning', label: THOUGHT }] })
  assert.doesNotMatch(settled, /execution-thought-streaming|Checking the routes first/)
})

test('reasoning prose uses the execution row size, not the final-answer size', () => {
  const css = fs.readFileSync('src/renderer/styles/chat-typography-map.css', 'utf8')
  const block = css.slice(css.indexOf('.prose-chat.chat-typo-exec-reasoning-prose {'))
  const rule = block.slice(0, block.indexOf('}'))
  assert.match(rule, /--chat-prose-role-body-size: var\(--chat-exec-row-label-size\)/)
  assert.match(rule, /--chat-prose-role-h1-size: 1em/)
})

test('reasoning keeps its paragraphs and never turns prose with symbols into code', async () => {
  const AssistantRichContent = (await ssrLoadRendererModule('/components/chat/AssistantRichContent.jsx')).default
  const text = [
    'Edge case 3: **Multiple separators**, e.g. "1.2.3" → sepCount=2, digitsAfter!==3 → isDecimal = false;',
    '',
    'Edge case 4: **Trailing separator**, e.g. "12." → hasDot, sepIndex=2, digitsAfter = 0;',
    '',
    'Edge case 5: fraction "567" → slice "56" → truncation.',
  ].join('\n')
  const html = renderToStaticMarkup(React.createElement(AssistantRichContent, { text, mode: 'execution-stream', typographyRole: 'exec-reasoning', keyPrefix: 'r' }))
  assert.doesNotMatch(html, /<pre[\s>]/)
  assert.equal((html.match(/<p[\s>]/g) || []).length, 3)
  assert.equal((html.match(/<strong/g) || []).length, 2)
})
