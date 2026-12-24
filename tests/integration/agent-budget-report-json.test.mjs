import test from 'node:test'
import assert from 'node:assert/strict'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { createAgentBudgetLimitError } from '../../src/main/moa/agent-budget-limit-report.mjs'

test('cut-off structured conclusions render as readable code without losing their partial status', () => {
  const json = JSON.stringify({ evidence: { file: 'parser.js', checks: ['Check input.'] } })
  const result = createAgentBudgetLimitError({ limit: 2, finalText: json }).partialResult
  const tree = unified().use(remarkParse).parse(result.reportMarkdown)
  const code = tree.children.find((node) => node.type === 'code')
  assert.ok(code, 'structured conclusions must be a Markdown code block')
  assert.deepEqual(JSON.parse(code.value), JSON.parse(json))
  assert.match(code.value, /\n {2}"evidence"/)
  assert.equal(result.partial, true)
  assert.match(result.output, /task remains unfinished/)
})

test('plain text and malformed JSON conclusions retain their evidence', () => {
  for (const finalText of ['Tests remain unverified.', '{"incomplete":']) {
    const result = createAgentBudgetLimitError({ finalText }).partialResult
    assert.match(result.output, new RegExp(finalText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})

test('large structured conclusions stay bounded and cannot swallow later Markdown into an unclosed fence', () => {
  const result = createAgentBudgetLimitError({ finalText: JSON.stringify({ evidence: { data: 'x'.repeat(20_000) } }), maxOutputChars: 800 }).partialResult
  assert.equal(result.truncated, true)
  assert.ok(result.output.length < 900)
  assert.equal(unified().use(remarkParse).parse(result.output).children.at(-1).type, 'paragraph')
})
