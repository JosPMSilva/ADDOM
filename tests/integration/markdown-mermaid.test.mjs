import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  MERMAID_FORBIDDEN_ATTRIBUTES,
  MERMAID_FORBIDDEN_TAGS,
  MERMAID_GANTT_WIDTH,
  MERMAID_MAX_TEXT_SIZE,
  MERMAID_SECURE_KEYS,
  buildMermaidConfig,
  buildMermaidThemeVariables,
  cssCanLoad,
  isMermaidLanguage,
} from '../../src/renderer/components/markdown/mermaid-diagram-config.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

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

const ANSWER = [
  'The release flow:',
  '',
  '```mermaid',
  'flowchart LR',
  '  A["Build <b>it</b>"] --> B{Tests pass?}',
  '  B -->|yes| C[Ship]',
  '```',
  '',
  'And some JSON:',
  '',
  '```json',
  '{ "ok": true }',
  '```',
].join('\n')

test('only a mermaid fence is a diagram', () => {
  for (const language of ['mermaid', 'Mermaid', ' mermaid ']) assert.equal(isMermaidLanguage(language), true, language)
  for (const language of ['', 'text', 'mmd', 'mermaidjs', 'json', null, undefined]) assert.equal(isMermaidLanguage(language), false, String(language))
})

test('before the diagram is drawn, and when it cannot be, the fence shows as code with every byte', () => {
  for (const html of [
    renderToStaticMarkup(React.createElement(AssistantRichContent, { text: ANSWER })),
    renderToStaticMarkup(React.createElement(FinalAnswerDocument, { text: ANSWER, messageId: 'mermaid-final' })),
  ]) {
    assert.equal((html.match(/data-chat-render="code-block"/g) || []).length, 2)
    assert.match(html, /<span>mermaid<\/span>/)
    assert.match(html, /&quot;Build &lt;b&gt;it&lt;\/b&gt;&quot;/, 'the label HTML stays text')
    assert.ok(!/<svg[^>]*aria-roledescription/.test(html), 'no diagram on the server')
    assert.ok(!html.includes('<b>it</b>'))
  }
})

test('diagrams render in strict mode and cannot override security, layout or theme', () => {
  const colors = resolveAppThemePalette({ appearance: 'dark' }).colors
  const config = buildMermaidConfig({ colors, appearance: 'dark', fontFamily: 'Inter, sans-serif' })
  assert.equal(config.securityLevel, 'strict')
  assert.equal(config.startOnLoad, false)
  assert.equal(config.suppressErrorRendering, true)
  assert.equal(config.layout, 'dagre')
  assert.equal(config.look, 'classic')
  assert.equal(config.theme, 'base')
  assert.ok(config.maxTextSize <= 50000 && config.maxEdges <= 500)
  for (const key of ['securityLevel', 'dompurifyConfig', 'htmlLabels', 'layout', 'look', 'theme', 'themeVariables', 'themeCSS', 'fontFamily', 'maxTextSize', 'maxEdges']) {
    assert.ok(config.secure.includes(key), key)
  }
  assert.deepEqual(config.secure, [...MERMAID_SECURE_KEYS])
  assert.equal(config.themeVariables.fontFamily, 'Inter, sans-serif')
})

test('labels are sanitized before they mount: no media, forms or link destinations', () => {
  const { dompurifyConfig } = buildMermaidConfig({})
  for (const tag of ['style', 'img', 'image', 'picture', 'video', 'audio', 'source', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input', 'button', 'select', 'textarea']) {
    assert.ok(dompurifyConfig.FORBID_TAGS.includes(tag), tag)
  }
  for (const attribute of ['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction', 'poster', 'background', 'ping', 'target', 'style']) {
    assert.ok(dompurifyConfig.FORBID_ATTR.includes(attribute), attribute)
  }
  dompurifyConfig.FORBID_TAGS.length = 0
  assert.ok(MERMAID_FORBIDDEN_TAGS.length > 0 && MERMAID_FORBIDDEN_ATTRIBUTES.length > 0, 'each config gets its own copy')
  assert.ok(buildMermaidConfig({}).dompurifyConfig.FORBID_TAGS.includes('img'))
})

test('CSS that could load a file is found through escapes; points inside the SVG are not', () => {
  for (const css of [
    'fill:url(https://example.invalid/a)', 'fill:URL( "//example.invalid/a")', String.raw`fill:\75 rl(//example.invalid/a)`,
    String.raw`fill:\000075rl(x)`, String.raw`fill:u\rl(x)`, 'fill:image-set("x.png" 1x)', 'fill:-webkit-image-set(url(x) 1x)',
    String.raw`fill:\69 mage-set("x")`, '@import "x.css";', String.raw`@\69mport "x"`, "fill:url('#a'),url(x)", 'fill:url(")x")',
  ]) {
    assert.equal(cssCanLoad(css), true, css)
  }
  for (const css of [
    'fill:url(#addom-mermaid-1-gradient)', 'marker-end:url("#arrow")', 'fill:#ff0000', 'class Page{\n+url() String\n+getUrl(x)\n}',
    'A[url] --> B', 'fill:url#40;x#41;', 'logo-image-set(x)', 'url (x)', String.raw`C:\Users\x`, '', null,
  ]) {
    assert.equal(cssCanLoad(css), false, String(css))
  }
})

test('oversized diagram text, or CSS that could load a file, falls back to code before Mermaid sees it', async () => {
  const { renderMermaidDiagram } = await ssrLoadRendererModule('/components/markdown/mermaid-diagram-runtime.mjs')
  assert.equal(await renderMermaidDiagram(`flowchart LR\n  A["${'x'.repeat(MERMAID_MAX_TEXT_SIZE)}"]`), null)
  assert.equal(await renderMermaidDiagram('classDiagram\n  class Animal\n  style Animal fill:url(https://example.invalid/a)'), null)
  assert.equal(await renderMermaidDiagram(String.raw`stateDiagram-v2\n  classDef c fill:\75 rl(//example.invalid/a)\n  A:::c --> B`), null)
  assert.equal(await renderMermaidDiagram(null), null)
})

test('diagram colours come from the app palette in both appearances', () => {
  for (const appearance of ['dark', 'light']) {
    const colors = resolveAppThemePalette({ appearance }).colors
    const variables = buildMermaidThemeVariables(colors, appearance)
    assert.equal(variables.darkMode, appearance === 'dark')
    assert.equal(variables.primaryColor, appearance === 'dark' ? colors.surfacePanelStrong : colors.surfacePanel)
    assert.equal(variables.primaryTextColor, colors.textPrimary)
    assert.equal(variables.lineColor, colors.textMuted)
    assert.equal(variables.dropShadow, 'none')
    for (const [key, value] of Object.entries(variables)) {
      if (['darkMode', 'dropShadow', 'fontSize', 'pieOpacity'].includes(key)) continue
      assert.match(String(value), /^#[0-9a-f]{6}$/i, `${appearance} ${key}`)
    }
  }
})

test('gantt charts keep a readable size, pie slices match their legend and sequence conditions stay clear of lifelines', () => {
  const colors = resolveAppThemePalette({ appearance: 'dark' }).colors
  const config = buildMermaidConfig({ colors, appearance: 'dark' })
  // Drawn at the window's width, a gantt chart was shrunk to the chat column until its labels were unreadable.
  assert.equal(config.gantt.useWidth, MERMAID_GANTT_WIDTH)
  assert.ok(MERMAID_GANTT_WIDTH <= 1000)
  assert.equal(config.themeVariables.pieOpacity, '1')
  // A halo in the diagram's background, on the sequence's conditions only: a gantt's section labels are `sectionTitle sectionTitleN`.
  assert.ok(config.themeCSS.includes('text.loopText > tspan'))
  assert.ok(config.themeCSS.includes('text[class="sectionTitle"]'))
  assert.ok(config.themeCSS.includes(`stroke: ${colors.surfaceRaised}`))
  assert.equal(cssCanLoad(config.themeCSS), false)
})

test('Mermaid loads only for a message with a diagram, without the ELK layout engine', () => {
  for (const file of [
    'src/renderer/components/markdown/MermaidDiagramBlock.jsx',
    'src/renderer/components/chat/FencedCodeBlock.jsx',
    'src/renderer/components/chat/chat-rich-content-renderer.jsx',
    'src/renderer/components/chat/final-document/final-answer-markdown-components.jsx',
    'src/renderer/components/editor/EditorMarkdownPreviewPane.jsx',
  ]) {
    assert.ok(!/from 'mermaid'|mermaid-diagram-runtime/.test(read(file)), `${file} does not import Mermaid`)
  }
  assert.match(read('src/renderer/components/markdown/mermaid-diagram-loader.mjs'), /import\('\.\/mermaid-diagram-runtime\.mjs'\)/)
  for (const file of [
    'src/renderer/components/chat/chat-rich-content-renderer.jsx',
    'src/renderer/components/chat/final-document/final-answer-markdown-components.jsx',
    'src/renderer/components/editor/EditorMarkdownPreviewPane.jsx',
  ]) {
    assert.ok(!/<CodeSnippetBlock\b/.test(read(file)), `${file} routes fences through FencedCodeBlock`)
  }
  assert.match(read('vite.config.js'), /'elkjs\/lib\/elk\.bundled\.js': path\.resolve\(__dirname, 'src\/renderer\/components\/markdown\/mermaid-elk-unavailable\.mjs'\)/)
  const runtime = read('src/renderer/components/markdown/mermaid-diagram-runtime.mjs')
  assert.match(runtime, /text\.length > MERMAID_MAX_TEXT_SIZE \|\| cssCanLoad\(text\)\) return null\n {2}mermaid\.initialize/, 'length and CSS are checked before parse')
  assert.match(runtime, /for \(const \{ name, value \} of \[\.\.\.element\.attributes\]\) \{\n {6}if \(cssCanLoad\(value\)\) element\.removeAttribute\(name\)/, 'output attributes are checked too')
  assert.match(runtime, /if \(cssCanLoad\(element\.textContent\)\) element\.remove\(\)/)
  assert.match(runtime, /if \(await diagramLoadsDuringLayout\(text\)\) return null\n {4}diagramSequence \+= 1/, 'image nodes and parsed styles are refused before layout')
  assert.match(runtime, /nodes\.some\(\(node\) => node\?\.img\)/)
  assert.match(runtime, /return parsedValuesCanLoadCss\(diagram\?\.db, data, diagram\?\.renderer\?\.getClasses\?\.\(text, diagram\)\)/, 'styles are checked as Mermaid parsed them')
  assert.match(runtime, /if \(budget-- <= 0\) return true/, 'a parse too large to walk is shown as code')
  assert.match(runtime, /'link, meta, base, form, input, button, select, option, optgroup, textarea, fieldset, dialog'/)
  assert.match(runtime, /if \(value !== null && \(isAnchor \|\| !value\.trim\(\)\.startsWith\('#'\)\)\) element\.removeAttribute\(name\)/)
  assert.match(runtime, /return svg \? toStaticSvg\(svg\) : null/)
  const block = read('src/renderer/components/markdown/MermaidDiagramBlock.jsx')
  assert.match(block, /onClickCapture=\{keepLinksInert\}/, 'a link in a diagram cannot navigate the app')
  assert.match(block, /const activeExpanded = expanded\?\.source === source \? expanded : null/, 'expanded dialog closes when diagram source changes')
  const expanded = read('src/renderer/components/chat/final-document/ExpandedAnswer.jsx')
  assert.match(expanded, /onMouseDown=.*event\.target === event\.currentTarget/, 'backdrop close ignores drags started inside the modal')
})
