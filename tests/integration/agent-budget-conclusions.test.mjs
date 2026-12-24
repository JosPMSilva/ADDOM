import test from 'node:test'
import assert from 'node:assert/strict'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { createAgentBudgetLimitError } from '../../src/main/moa/agent-budget-limit-report.mjs'

test('a partial report preserves written conclusions ahead of earlier exploration text', () => {
  const finalText = `${'Review context and evidence. '.repeat(90)}\nFinding: negative amounts lose their sign.\nUnfinished: CSV export remains unverified.`
  const history = Array.from({ length: 5 }, () => ({ role: 'assistant', content: 'Reading files first. '.repeat(100) }))
  const error = createAgentBudgetLimitError({ limit: 6, history, finalText, maxOutputChars: 8000 })
  assert.equal(error.partialResult.partial, true)
  assert.equal(error.partialResult.stopReason, 'max_tool_rounds')
  assert.match(error.partialResult.output, /task remains unfinished/)
  assert.match(error.partialResult.output, /negative amounts lose their sign/)
  assert.match(error.partialResult.output, /CSV export remains unverified/)
  assert.ok(error.partialResult.output.indexOf('negative amounts') < error.partialResult.output.indexOf('Reading files first'))
})

test('a cut-off agent report shows structured output as readable findings, and cut JSON as code', () => {
  const finalText = JSON.stringify({
    summary: 'Reviewed all files. One rounding defect.',
    findings: [{ severity: 'correctness', file: 'backend/lib/money.js', issue: 'Line 78 truncates instead of rounding.', evidence: 'money.js:78' }],
  })
  const structured = createAgentBudgetLimitError({ limit: 3, history: [], finalText, outputContractType: 'review_findings' }).partialResult
  assert.doesNotMatch(structured.output, /\{"summary"/)
  assert.match(structured.output, /Reviewed all files\. One rounding defect\./)
  assert.match(structured.output, /Line 78 truncates instead of rounding\./)
  assert.match(structured.output, /`backend\/lib\/money\.js`/)
  assert.equal(structured.structuredOutput.summary, 'Reviewed all files. One rounding defect.')

  const cut = createAgentBudgetLimitError({ limit: 3, history: [], finalText: '{"summary":"cut off mid' }).partialResult
  const code = unified().use(remarkParse).parse(cut.output).children.find((node) => node.type === 'code')
  assert.equal(code?.value, '{"summary":"cut off mid')
  const prose = createAgentBudgetLimitError({ limit: 3, history: [], finalText: 'Plain partial notes.' }).partialResult
  assert.match(prose.output, /Latest agent response:\nPlain partial notes\./)
})
