import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let resolveMarkdownTableClassName
before(async () => {
  ({ resolveMarkdownTableClassName } = await ssrLoadRendererModule('/components/chat/message-bubble-render-utils.mjs'))
})
after(() => closeViteSsrLoader())

const text = (value) => ({ type: 'text', value })
const cell = (tagName, value) => ({ type: 'element', tagName, properties: {}, children: [text(value)] })
const row = (tagName, values) => ({ type: 'element', tagName: 'tr', properties: {}, children: values.map((v) => cell(tagName, v)) })
const table = (header, rows) => ({
  type: 'element', tagName: 'table', properties: {}, children: [
    { type: 'element', tagName: 'thead', properties: {}, children: [row('th', header)] },
    { type: 'element', tagName: 'tbody', properties: {}, children: rows.map((r) => row('td', r)) },
  ],
})

test('a plain table sizes its columns to their content', () => {
  for (const header of [
    ['Tool', 'Notes'],
    ['', 'npm', 'pnpm', 'yarn'],
    ['Layer', 'May depend on', 'Must not depend on'],
  ]) {
    const model = resolveMarkdownTableClassName(table(header, [header.map((_, i) => `value ${i}`)]))
    assert.equal(model.variant, 'table')
    assert.deepEqual(model.columnWidths, [])
    assert.match(model.className, /chat-markdown-table--auto/)
  }
})

test('a request log keeps its fixed column widths', () => {
  const model = resolveMarkdownTableClassName(table(['URL', 'Method', 'Status', 'Reason'],
    [['https://example.test/a', 'GET', '200', 'ok']]))
  assert.notEqual(model.variant, 'table')
  assert.ok(model.columnWidths.length > 0)
  assert.doesNotMatch(model.className, /chat-markdown-table--auto/)
})

test('tableToTsv neutralizes leading formulas and leading double quotes', async () => {
  const { tableToTsv } = await ssrLoadRendererModule('/components/chat/final-document/table-copy.mjs')
  const tsv = tableToTsv(table(
    ['Expr', 'QuotedFormula', 'UnmatchedQuote', 'Number', 'Plain'],
    [['=1+1', '"=HYPERLINK("http://x")"', '"open', '-42.5', 'hello "world"']],
  ))
  const [, dataRow] = tsv.split('\n')
  assert.deepEqual(dataRow.split('\t'), [
    "'=1+1",
    '\'"=HYPERLINK("http://x")"',
    '\'"open',
    '-42.5',
    'hello "world"',
  ])
})
