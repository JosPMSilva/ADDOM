import assert from 'node:assert/strict'
import { parseHtmlFragment } from './final-document-html-fragment-parser.mjs'
import { collectNodeText } from './final-document-semantic-snapshot-inline.mjs'

const planLine = "- `tests/check.mjs` reads `app.js` as **text** and asserts it `includes('Contains: ')`, reads `index.html``/`styles.css` as text, and imports `basketTotal` from `app.js` via `createRequire`."

export const inlineCodeCases = [
  { name: 'malformed plan line matches equal runs through the rest of the paragraph', text: planLine,
    spans: ['tests/check.mjs', 'app.js', "includes('Contains: ')", 'index.html``/', 'as text, and imports', 'from', 'via'] },
  { name: 'corrected plan line keeps the intended later code spans',
    text: planLine.replace('`index.html``/`styles.css`', '`index.html` / `styles.css`'),
    spans: ['tests/check.mjs', 'app.js', "includes('Contains: ')", 'index.html', 'styles.css', 'basketTotal', 'app.js', 'createRequire'] },
  { name: 'double backtick opener contains a single backtick', text: '``a ` b``', spans: ['a ` b'] },
  { name: 'unequal runs without a matching closer are literal', text: '`a``', spans: [] },
  { name: 'unmatched trailing backtick is literal', text: '`matched` then unmatched `', spans: ['matched'] },
]

export function assertInlineCodeSpans(html, expected) {
  const spans = []
  const visit = (node) => {
    if (String(node.attrs?.class || '').split(/\s+/).includes('final-answer-inline-code')) spans.push(collectNodeText(node))
    else for (const child of node.children || []) visit(child)
  }
  for (const node of parseHtmlFragment(html)) visit(node)
  assert.deepEqual(spans, expected)
}
