import assert from 'node:assert/strict'
import test from 'node:test'
import { createAgentBudgetLimitError } from '../../src/main/moa/agent-budget-limit-report.mjs'
import { formatDelegationToolOutput, summarizeResults } from '../../src/main/moa/delegation-summary.mjs'
import { projectAgentReturnForOrchestrator } from '../../src/main/moa/delegation-return-projection.mjs'

test('a cut-off parent lists real completed and cut-off subagents outside its own clipped findings', () => {
  const agent = { role: 'Lead', status: 'budget_exceeded', stopReason: 'max_duration', error: 'Time limit.', output: 'x'.repeat(10_000),
    subagentResults: { agents: [
      { nodeId: 'child-a', label: 'Key Files', status: 'completed', stopReason: null, text: 'Verified fixture evidence.' },
      { nodeId: 'child-b', label: 'Full Inventory', status: 'cut_off', stopReason: 'max_duration', text: '' },
    ], omittedCount: 0 } }
  const text = formatDelegationToolOutput({ agents: [agent], summary: summarizeResults([agent]) })
  assert.match(text, /Key Files.*completed.*Verified fixture evidence/)
  assert.match(text, /Full Inventory.*cut off at the time limit/)
  assert.match(text, /<execution_fact>[^<]*real[^<]*credit[^<]*<\/execution_fact>/)
  assert.match(projectAgentReturnForOrchestrator(agent).text, /Key Files.*Verified fixture evidence/s)
})

for (const [limitType, limit] of [['duration', 60_000], ['tool_rounds', 3], ['cost', 2], ['loop_guard', 0]]) {
  test(`${limitType} cut-off returns bounded partial evidence without counting a failure`, () => {
    const error = createAgentBudgetLimitError({ limitType, limit, detail: 'Stopped after 3 identical tool-call rounds.',
      history: [{ role: 'tool', content: [{ type: 'tool-result', toolName: 'read_file',
        output: { type: 'text', value: 'package.json version: 1.0.0' } }] }],
      finalText: 'Verified package.json. README.md was not read.',
    })
    const agent = { role: 'Summary Agent', status: 'budget_exceeded', error: error.message, ...error.partialResult }
    const summary = summarizeResults([agent])
    const text = formatDelegationToolOutput({ status: 'completed_with_errors', agents: [agent], summary })
    assert.match(text, /0 completed, 0 failed, 1 cut off/)
    assert.match(text, /Summary Agent \(cut_off\)/)
    assert.match(text, /Partial results:.*Verified package\.json\. README\.md was not read\./s)
    assert.match(text, /package\.json version: 1\.0\.0/)
    assert.doesNotMatch(projectAgentReturnForOrchestrator(agent).text, /^Error:/m)
    assert.match(projectAgentReturnForOrchestrator(agent).text, /^Cut off:/m)
    if (limitType === 'duration') assert.match(error.message, /\(1 minute\)/)
    const long = `${'x'.repeat(20_000)}\nLast line.`
    assert.ok(formatDelegationToolOutput({ agents: [{ ...agent, output: long }], summary }).includes(long), 'the partial report arrives whole, line breaks kept')
    const absent = formatDelegationToolOutput({ agents: [{ ...agent, output: '' }], summary })
    assert.doesNotMatch(absent, /Partial results:/)
  })
}

test('failed legacy cut-off records are separated from real failures and user stops', () => {
  const agents = [{ role: 'Timed', status: 'failed', stopReason: 'max_duration', output: 'Read one file.' },
    { role: 'Broken', status: 'failed', error: 'Provider failed.' }, { role: 'Stopped', status: 'aborted' }]
  const summary = summarizeResults(agents)
  assert.equal(summary.failed, 1)
  assert.equal(summary.budgetExceeded, 1)
  const text = formatDelegationToolOutput({ agents, summary })
  assert.match(text, /1 failed, 1 cut off, 1 stopped/)
  assert.match(text, /Timed \(cut_off\)/)
  assert.match(text, /Broken \(failed\): Provider failed/)
})

test('a parent that answered at its call cap is completed, says so before a long report, and lists its children', () => {
  const agent = { role: 'Lead', status: 'completed', stopReason: 'max_tool_rounds', output: 'Lead findings. ' + 'y'.repeat(20_000),
    subagentResults: { agents: [
      { nodeId: 'child-a', label: 'Key Files', status: 'completed', stopReason: null, text: 'Verified fixture evidence.' },
    ], omittedCount: 0 } }
  const summary = summarizeResults([agent])
  const text = formatDelegationToolOutput({ agents: [agent], summary })
  assert.match(text, /Lead \(completed\)/)
  assert.match(text, /used all of its allowed calls; its last call returned this answer without tools/)
  assert.match(text, /Key Files.*completed.*Verified fixture evidence/)
  const projected = projectAgentReturnForOrchestrator(agent).text
  assert.ok(projected.indexOf('used all of its allowed calls') < projected.indexOf('Lead findings.'))
  assert.match(projected, /Key Files.*Verified fixture evidence/s)
  const early = projectAgentReturnForOrchestrator({ ...agent, stopReason: undefined }).text
  assert.doesNotMatch(early, /allowed calls|Key Files/)
})
