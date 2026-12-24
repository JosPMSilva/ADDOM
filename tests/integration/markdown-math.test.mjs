import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { mapOutsideMarkdownMath, prepareMarkdownMath, prepareMarkdownMathForBlockParse } from '../../src/common/chat/markdown-math.mjs'
import { projectStreamingFinalDocument } from '../../src/common/chat/final-document-stream-projector.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let AssistantRichContent = null
let FinalAnswerDocument = null
let renderUtils = null

before(async () => {
  AssistantRichContent = (await ssrLoadRendererModule('/components/chat/AssistantRichContent.jsx')).default
  FinalAnswerDocument = (await ssrLoadRendererModule('/components/chat/final-document/FinalAnswerDocument.jsx')).default
  renderUtils = await ssrLoadRendererModule('/components/chat/message-bubble-render-utils.mjs')
})

after(async () => {
  await closeViteSsrLoader()
})

// A shortened copy of a real answer: display blocks, prose between them, inline `$…$`.
const ANSWER = [
  "Here's a dense one: the **Mehta–Selberg-type integral** with a Gaussian weight:",
  '',
  '$$',
  '\\mathcal{Z}_N(\\beta)=\\frac{1}{N!}\\int_{\\mathbb{R}^N}\\prod_{1\\le i<j\\le N}\\left|x_i-x_j\\right|^{2\\beta}\\,d^N x',
  '$$',
  '',
  'where',
  '',
  '$$',
  '\\mathbf{G}_{\\beta}(x)_{ij}=\\frac{\\Gamma\\!\\left(\\tfrac{i+j}{2}+\\beta\\right)}{\\sqrt{\\Gamma(i)\\,\\Gamma(j)}}',
  '$$',
  '',
  'with $\\mu$ the Möbius function and $\\vartheta_3$ the Jacobi theta function.',
].join('\n')

function countMatches(html, pattern) {
  return (html.match(pattern) || []).length
}

test('math is found in every spelling a model writes, and prices and code stay text', () => {
  const rewrite = (text) => prepareMarkdownMath(text).text
  assert.equal(rewrite('with $\\mu$ and $\\vartheta_3$'), 'with $$\\mu$$ and $$\\vartheta_3$$')
  assert.equal(rewrite('GPT style \\(x^2\\) and \\[\\int_0^1 f\\]'), 'GPT style $$x^2$$ and $$\\int_0^1 f$$')
  assert.equal(rewrite('\\[\n\\sum_i a_i\n\\]'), '$$\n\\sum_i a_i\n$$')
  for (const text of ['costs $5 and $10 today', 'between $5-$10', 'escaped \\$x\\$', 'code `$x$` here', '```\n$x$\n```']) {
    assert.deepEqual(prepareMarkdownMath(text), { text, hasMath: false }, text)
  }
  assert.equal(rewrite('pay $5/month and $x$ later'), 'pay $5/month and $$x$$ later')
  // Shapes seen in real replies: a template literal whose backticks nest, and PowerShell strings.
  for (const text of ["path `${repoId}-${timestamp}.md` here", 'run "$(12.45)" and then "$x" works', 'regex ^\\((.*)\\)$ fails', 'matches ^\\((.*)\\)$? No. The regex ^\\((.*)\\)$ again']) {
    assert.deepEqual(prepareMarkdownMath(text), { text, hasMath: false }, text)
  }
  assert.equal(rewrite("so $f'$ and ${n}^2$ and $\\text{\"a\"}b$"), "so $$f'$$ and $${n}^2$$ and $$\\text{\"a\"}b$$")
  assert.equal(mapOutsideMarkdownMath('a.B $x.Y$', (text) => text.toUpperCase()), 'A.B $$x.Y$$')
})

test('code, HTML, link destinations and autolinks keep every byte, while a link label can hold math', () => {
  const untouched = [
    '    echo "$x$"',
    '- step one\n\n      echo "$x$"',
    '> ```\n> echo $x$\n> ```',
    '[download](https://example.test/$x$/file)',
    '[download](https://example.test/a "$x$ title")',
    '<https://example.test/$x$/file>',
    'see https://example.test/$x$/file now',
    '[d]: https://example.test/$x$\n\nUse [d].',
    '![chart $x$](plot-$x$.png)',
    'a <span title="$x$">b</span>',
  ]
  for (const text of untouched) assert.deepEqual(prepareMarkdownMath(text), { text, hasMath: false }, text)
  assert.equal(prepareMarkdownMath('[the $\\alpha$ term](https://example.test/$x$)').text, '[the $$\\alpha$$ term](https://example.test/$x$)')

  const codeHtml = renderToStaticMarkup(React.createElement(AssistantRichContent, { text: 'Run this:\n\n    echo "$x$" && echo "$y$"' }))
  assert.match(codeHtml, /echo &quot;\$x\$&quot; &amp;&amp; echo &quot;\$y\$&quot;/)
  assert.ok(!codeHtml.includes('katex'), 'no formula inside code')
  const linkHtml = renderToStaticMarkup(React.createElement(FinalAnswerDocument, {
    text: 'Get [the $\\alpha$ build](https://example.test/$x$/file) or <https://example.test/$y$/file>.', messageId: 'math-links',
  }))
  assert.match(linkHtml, /href="https:\/\/example\.test\/\$x\$\/file"/)
  assert.match(linkHtml, /href="https:\/\/example\.test\/\$y\$\/file"/)
  assert.match(linkHtml, /class="katex"/, 'the label formula is still typeset')
})

test('the paragraph repair never joins prose onto a display formula or rewrites one', () => {
  const repaired = renderUtils.normalizeAssistantDisplayProse(ANSWER)
  assert.match(repaired, /\n\$\$\n\nwhere\n\n\$\$\n/)
  assert.ok(repaired.includes('\\left|x_i-x_j\\right|^{2\\beta}\\,d^N x'), 'formula unchanged')
  assert.ok(renderUtils.messageTextNeedsMarkdownRuntime('the angle $\\theta$'))
  assert.ok(!renderUtils.messageTextNeedsMarkdownRuntime('it costs $5 and $10'))
})

test('an answer with math renders typeset formulas, not their source', () => {
  const html = renderToStaticMarkup(React.createElement(AssistantRichContent, { text: ANSWER }))
  assert.equal(countMatches(html, /class="katex-display"/g), 2)
  assert.ok(countMatches(html, /class="katex"/g) >= 4, 'two display and two inline formulas')
  assert.ok(!html.includes('$$'), 'no raw delimiters left')
  assert.match(html, /<annotation encoding="application\/x-tex">\\mu<\/annotation>/, 'MathML keeps the source for screen readers')
  assert.match(html, /<p>where<\/p>/)
  assert.ok(!/<em>[^<]*beta/.test(html), 'underscores inside a formula are never emphasis')

  const finalHtml = renderToStaticMarkup(React.createElement(FinalAnswerDocument, { text: ANSWER, messageId: 'math-final' }))
  assert.equal(countMatches(finalHtml, /class="katex-display"/g), 2)
})

test('the final answer keeps a display formula in one block, also while it streams', () => {
  const blocks = projectStreamingFinalDocument({ messageId: 'math-blocks', text: '$$\na\n\nb\n$$\n\nafter', settled: true }).blocks
  assert.equal(blocks[0].text.trim(), '$$\na\n\nb\n$$')
  const streaming = projectStreamingFinalDocument({ messageId: 'math-stream', text: 'Intro\n\n$$\n\\frac{1', settled: false })
  assert.equal(streaming.blocks.map((block) => block.text).join(''), 'Intro\n\n', 'the open formula stays in the tail')
})

test('backslash-bracket display formulas with block-like lines stay intact in FinalAnswerDocument, both streaming and settled', () => {
  const einstein = [
    "Here's Einstein's field equation from general relativity:",
    '',
    '\\[',
    'R_{\\mu\\nu}',
    '-\\frac{1}{2}R\\,g_{\\mu\\nu}',
    '+\\Lambda g_{\\mu\\nu}',
    '=',
    '\\frac{8\\pi G}{c^{4}}\\,T_{\\mu\\nu}',
    '\\]',
  ].join('\n')

  // Stream past the standalone `=` line before `\]` arrives: must stay in the tail, never freeze an H1 heading.
  const partial = einstein.slice(0, einstein.lastIndexOf('\n\\]'))
  const streaming = projectStreamingFinalDocument({ messageId: 'einstein-stream', text: partial, settled: false })
  assert.deepEqual(streaming.blocks.map((block) => block.text), ["Here's Einstein's field equation from general relativity:\n\n"])
  assert.equal(streaming.blocks.map((block) => block.text).join('') + streaming.tail.text, partial)
  assert.ok(streaming.tail.renderText.endsWith('\n\\]'), 'open display math closes in streaming renderText')

  // Once `\]` arrives and settles, the whole formula stays one block and renders as KaTeX display math.
  const settled = projectStreamingFinalDocument({ previous: streaming, messageId: 'einstein-stream', text: einstein, settled: true })
  assert.equal(settled.blocks.length, 2)
  assert.equal(settled.blocks.map((block) => block.text).join(''), einstein)
  assert.equal(settled.blocks[1].text.trim().startsWith('\\['), true)
  assert.equal(settled.blocks[1].text.trim().endsWith('\\]'), true)

  // Streaming at arbitrary chunk boundaries matches a fresh settled hydration block-for-block.
  for (const chunkSize of [1, 3, 7, 16]) {
    let prev = null
    for (let end = chunkSize; end < einstein.length + chunkSize; end += chunkSize) {
      prev = projectStreamingFinalDocument({
        previous: prev,
        messageId: `einstein-chunk-${chunkSize}`,
        text: einstein.slice(0, Math.min(end, einstein.length)),
      })
    }
    const done = projectStreamingFinalDocument({ previous: prev, messageId: `einstein-chunk-${chunkSize}`, text: einstein, settled: true })
    assert.deepEqual(done.blocks.map((block) => block.text), settled.blocks.map((block) => block.text), `chunkSize=${chunkSize}`)
  }

  const streamHtml = renderToStaticMarkup(React.createElement(AssistantRichContent, { text: einstein }))
  const finalHtml = renderToStaticMarkup(React.createElement(FinalAnswerDocument, { text: einstein, messageId: 'einstein-final' }))
  assert.equal(countMatches(streamHtml, /class="katex-display"/g), 1)
  assert.equal(countMatches(finalHtml, /class="katex-display"/g), 1)
  assert.ok(!/<h1\b/.test(finalHtml), 'standalone = inside \\[...\\] must never become a setext H1 heading')
  assert.match(finalHtml, /<annotation encoding="application\/x-tex">[\s\S]*R_\{\\mu\\nu\}[\s\S]*=[\s\S]*T_\{\\mu\\nu\}[\s\S]*<\/annotation>/)

  // Blank lines, 4-space indented lines, multiline same-line openers, and inline `\(…\)` across `=`.
  const trickyCases = [
    'Intro\n\n\\[\na\n\n=\n\nb\n\\]\n\nAfter',
    'Intro\n\n\\[\n    a\n\n    = b\n\\]\n\nAfter',
    'Intro\n\n\\[ R_{\\mu\\nu}\n=\nT_{\\mu\\nu} \\]\n\nAfter',
    'Intro \\(a + b\n=\nc\\) outro',
    '> \\[\n> a\n> =\n> b\n> \\]',
  ]
  for (const sample of trickyCases) {
    assert.equal(prepareMarkdownMathForBlockParse(sample).length, sample.length, `exact length for ${sample}`)
    const html = renderToStaticMarkup(React.createElement(FinalAnswerDocument, { text: sample, messageId: `tricky:${sample.length}` }))
    assert.ok(html.includes('class="katex"'), `KaTeX rendered for ${sample}`)
    assert.ok(!/<h1\b/.test(html), `no setext H1 heading for ${sample}`)
  }

  // Code fences containing `\[` stay code and settled unmatched `\[` stays plain text.
  const fenced = '```latex\n\\[\na\n=\nb\n\\]\n```'
  assert.equal(prepareMarkdownMathForBlockParse(fenced), fenced)
  const openFenced = projectStreamingFinalDocument({ messageId: 'open-fenced-math', text: '```latex\n\\[\na\n=\nb', settled: false })
  assert.ok(openFenced.tail.renderText.endsWith('\n```'), 'code fence wins over \\[ inside it')
  const unmatched = 'Intro\n\n\\[\nplain text after'
  assert.deepEqual(prepareMarkdownMath(unmatched), { text: unmatched, hasMath: false })
  assert.equal(prepareMarkdownMathForBlockParse(unmatched, { allowUnclosedDisplay: false }), unmatched)
  assert.equal(prepareMarkdownMath('\\[a \\\\] b\\]').text, '$$a \\\\] b$$')
})

test('a formula is typeset without links, HTML or unbounded work, and a broken one shows its source', () => {
  const html = renderToStaticMarkup(React.createElement(AssistantRichContent, {
    text: 'a $\\href{javascript:alert(1)}{x}$ b $\\url{javascript:alert(2)}$ c $\\htmlClass{x}{y}$ d $\\frac{1$',
  }))
  assert.ok(!/<a\b/.test(html), 'no link element')
  assert.ok(!/(?:href|src)="javascript:/i.test(html), 'the script URL stays inert source text')
  assert.ok(!/class="x"/.test(html), 'no author HTML classes')
  assert.match(html, /\\frac\{1/, 'the broken formula is shown as written')
  const runtime = fs.readFileSync(new URL('../../src/renderer/components/markdown/markdown-math-runtime.mjs', import.meta.url), 'utf8')
  assert.match(runtime, /trust: false/)
  assert.match(runtime, /maxExpand: \d+/)
  assert.match(runtime, /throwOnError: false/)
})

test('KaTeX loads only for a message with math, and the editor preview typesets too', () => {
  const client = fs.readFileSync(new URL('../../src/renderer/components/markdown/MarkdownRuntimeClient.jsx', import.meta.url), 'utf8')
  assert.ok(!/from 'rehype-katex'|from 'katex'/.test(client), 'no static KaTeX import in the chat runtime')
  assert.match(client, /math\.hasMath \? \(loadedMathRehypePlugin\(\) \|\| React\.use\(loadMathRehypePlugin\(\)\)\)/)
  const loader = fs.readFileSync(new URL('../../src/renderer/components/markdown/markdown-math-loader.mjs', import.meta.url), 'utf8')
  assert.match(loader, /import\('\.\/markdown-math-runtime\.mjs'\)/)
  const preview = fs.readFileSync(new URL('../../src/renderer/components/editor/EditorMarkdownPreviewPane.jsx', import.meta.url), 'utf8')
  assert.match(preview, /prepareMarkdownMath\(page\.body\)/, 'the page body, after its front matter')
  assert.match(preview, /\{math\.text\}/)
})

test('single emphasis is drawn as Markdown, while globs, products and identifiers stay plain', () => {
  for (const text of ['across the *whole* dark interval—not only', 'a _short_ note', '(*really*).']) assert.ok(renderUtils.messageTextNeedsMarkdownRuntime(text), text)
  for (const text of ['2 * 3 * 4', 'src/*.mjs and *.js', 'snake_case_name', 'a * b']) assert.ok(!renderUtils.messageTextNeedsMarkdownRuntime(text), text)
})
