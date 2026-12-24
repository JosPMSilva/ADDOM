import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import remarkGithubAlerts, { GITHUB_ALERT_TYPES } from '../../src/renderer/components/markdown/remark-github-alerts.mjs'
import { getSharedMarkdownRemarkPlugins } from '../../src/renderer/components/markdown/markdown-plugin-config.mjs'
import { resolveMarkdownRuntimeRemarkPlugins } from '../../src/renderer/components/markdown/markdown-runtime-plugins.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import { unified } from 'unified'
import remarkParse from 'remark-parse'

let AssistantRichContent = null
let FinalAnswerDocument = null

before(async () => {
  AssistantRichContent = (await ssrLoadRendererModule('/components/chat/AssistantRichContent.jsx')).default
  FinalAnswerDocument = (await ssrLoadRendererModule('/components/chat/final-document/FinalAnswerDocument.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const read = (relativePath) => fs.readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8')

const renderBoth = (text) => [
  renderToStaticMarkup(React.createElement(AssistantRichContent, { text })),
  renderToStaticMarkup(React.createElement(FinalAnswerDocument, { text, messageId: 'alerts-final' })),
]

test('each GitHub alert becomes a titled note without its marker', () => {
  const text = [
    'Before you start:',
    '',
    ...GITHUB_ALERT_TYPES.flatMap((type) => [`> [!${type.toUpperCase()}]`, `> The ${type} body with \`code\`.`, '']),
    '> [!warning]  ',
    '> Lowercase marker and a hard break after it.',
  ].join('\n')
  for (const html of renderBoth(text)) {
    for (const type of GITHUB_ALERT_TYPES) {
      assert.match(html, new RegExp(`<div role="note" data-markdown-alert="${type}"`), type)
      assert.ok(html.includes(`The ${type} body with`), type)
    }
    assert.equal((html.match(/data-markdown-alert="warning"/g) || []).length, 2)
    assert.ok(!html.includes('[!'), 'no marker left')
    assert.ok(!html.includes('<blockquote'), 'an alert is not also a quote')
    assert.ok(!/data-markdown-alert="warning"[^>]*>(?:(?!<\/div>).)*<p[^>]*><br/.test(html), 'no blank first line')
  }
})

test('quotes that are not GitHub alerts stay quotes, byte for byte', () => {
  const quotes = [
    '> [!NOTE] Text on the marker line.',
    '> [!NOTE] **Bold on the marker line**',
    '> [!NOTE] `code on the marker line`',
    '> [!NOTE] [a link on the marker line](https://example.invalid)',
    '> [!DANGER]\n> Not a GitHub alert type.',
    '> [!NOTE]',
    '- item\n\n  > [!NOTE]\n  > Inside a list.',
    '> > [!NOTE]\n> > Nested quote.',
    '```text\n> [!NOTE]\n> In code.\n```',
  ]
  for (const quote of quotes) {
    for (const html of renderBoth(`Intro.\n\n${quote}`)) {
      assert.ok(!html.includes('data-markdown-alert'), quote)
    }
  }
  const [chat] = renderBoth('Intro.\n\n> [!NOTE] Text on the marker line.')
  assert.match(chat, /<blockquote[^>]*>(?:(?!<\/blockquote>).)*\[!NOTE\] Text on the marker line\./s)
  for (const quote of ['> [!NOTE] **bold**', '> [!NOTE] `code`', '> [!NOTE] [link](https://example.invalid)']) {
    for (const html of renderBoth(`Intro.\n\n${quote}`)) {
      assert.match(html, /<blockquote[^>]*>(?:(?!<\/blockquote>).)*\[!NOTE\]/s, `${quote} keeps its marker`)
    }
  }
})

test('the shared transform reads the marker line, not the first text node', () => {
  const alertOf = (markdown) => {
    const processor = unified().use(remarkParse).use(getSharedMarkdownRemarkPlugins())
    const quote = processor.runSync(processor.parse(markdown)).children.find((node) => node.type === 'blockquote')
    return quote?.data?.hProperties?.dataMarkdownAlert ?? null
  }
  assert.equal(alertOf('> [!NOTE] **same line**'), null)
  assert.equal(alertOf('> [!NOTE] `same line`'), null)
  assert.equal(alertOf('> [!NOTE] [same line](https://example.invalid)'), null)
  assert.equal(alertOf('> [!TIP]\n> **Bold** on the next line.'), 'tip')
  assert.equal(alertOf('> [!TIP]  \n> `Code` after a hard break.'), 'tip')
  assert.equal(alertOf('> [!TIP]\\\n> [Link](https://example.invalid) after a backslash break.'), 'tip')
})

test('chat, the final answer and the editor preview all run the plugin and the alert block', () => {
  assert.ok(getSharedMarkdownRemarkPlugins().includes(remarkGithubAlerts))
  assert.ok(resolveMarkdownRuntimeRemarkPlugins().includes(remarkGithubAlerts))
  assert.ok(resolveMarkdownRuntimeRemarkPlugins({ cacheKey: 'message-1' }).includes(remarkGithubAlerts))
  for (const file of [
    'src/renderer/components/chat/chat-rich-content-renderer.jsx',
    'src/renderer/components/chat/final-document/final-answer-markdown-components.jsx',
    'src/renderer/components/editor/EditorMarkdownPreviewPane.jsx',
  ]) {
    const source = read(file)
    assert.match(source, /const alertType = markdownAlertTypeOf\(node\)\n\s+if \(alertType\) return <MarkdownAlertBlock type=\{alertType\}>\{children\}<\/MarkdownAlertBlock>/, file)
  }
})

test('alert titles are translated in every locale', () => {
  const locales = fs.readdirSync(new URL('../../src/renderer/i18n/locales/', import.meta.url))
  assert.ok(locales.length >= 16)
  for (const locale of locales) {
    const core = JSON.parse(read(`src/renderer/i18n/locales/${locale}/core.json`))
    for (const type of GITHUB_ALERT_TYPES) {
      assert.equal(typeof core.markdownAlert?.[type], 'string', `${locale} ${type}`)
      assert.ok(core.markdownAlert[type].trim(), `${locale} ${type}`)
    }
  }
})
