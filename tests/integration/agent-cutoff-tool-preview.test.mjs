import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { budgetToolResultForModel } from '../../src/main/tools/tool-result-budget.mjs'
import { createAgentBudgetLimitError } from '../../src/main/moa/agent-budget-limit-report.mjs'
import { formatDelegationToolOutput, summarizeResults } from '../../src/main/moa/delegation-summary.mjs'

test('collaboration JSON is not substituted for structured child findings in a cut-off report', () => {
  const result = createAgentBudgetLimitError({ history: [{ role: 'tool', content: [
    { type: 'tool-result', toolName: 'wait_agent', output: { type: 'json', value: { raw_wait_payload: true } } },
    { type: 'tool-result', toolName: 'read_file', output: { type: 'text', value: 'Verified direct read.' } },
  ] }] }).partialResult
  assert.doesNotMatch(result.output, /wait_agent:|raw_wait_payload/)
  assert.match(result.output, /Verified direct read/)
})

test('a cut-off report spends its observation allowance on the preview, not spillover diagnostics', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-cutoff-preview-'))
  t.after(() => {
    assert.equal(path.dirname(path.resolve(folder)), path.resolve(os.tmpdir()))
    fs.rmSync(folder, { recursive: true, force: true })
  })
  const raw = 'Verified package version: 1.0.0\n'.padEnd(251584, 'x')
  const budgeted = budgetToolResultForModel({ providerId: 'anthropic', model: 'fixture', toolName: 'read_file',
    result: raw, budgetChars: 1200, threadId: 'thread', turnId: 'turn', agentRunId: 'run',
    projectRoot: folder, userDataPath: folder })
  assert.equal(budgeted.truncationMetadata.truncated, true)
  assert.match(budgeted.resultText, /spillover_cleanup_state:/)
  for (const output of [{ type: 'text', value: budgeted.resultText },
    { type: 'content', value: [{ type: 'text', text: budgeted.resultText }] }]) {
    const error = createAgentBudgetLimitError({ limitType: 'duration', limit: 60000,
      history: [{ role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file', output }] }] })
    assert.match(error.partialResult.output, /read_file: returned.*\(truncated, 251,584 chars\).*Verified package version: 1\.0\.0/s)
    assert.doesNotMatch(error.partialResult.output, /spillover_cleanup_state|budget_profile|full_output_persistence/)
    const agent = { status: 'budget_exceeded', role: 'Reader', error: error.message, ...error.partialResult }
    const text = formatDelegationToolOutput({ agents: [agent], summary: summarizeResults([agent]) })
    assert.match(text, /Partial results:.*Verified package version/s)
    assert.doesNotMatch(text, /Partial results are available/)
    assert.equal(agent.userReport, '', 'raw observations stay model-facing')
  }
  assert.equal(raw.length, 251584)
  assert.match(budgeted.resultText, /spillover_cleanup_state:/, 'the original retrieval envelope is untouched')
})

test('ordinary observations and incomplete lookalike headers are not stripped', () => {
  for (const value of ['spillover_cleanup_state: actual file content',
    '[Tool result truncated for model context]\noriginal_chars: 123\nNot a complete ADDOM envelope.']) {
    const result = createAgentBudgetLimitError({ history: [{ role: 'tool', content: [{ type: 'tool-result',
      toolName: 'read_file', output: { type: 'text', value } }] }] }).partialResult
    assert.ok(result.output.includes(value.replace(/\s+/g, ' ')))
  }
})
