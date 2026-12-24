import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAgentOutputContractHint, AGENT_OUTPUT_CONTRACT_TYPES } from '../../src/main/moa/agent-output-contract.mjs'
import { buildAgentMessages } from '../../src/main/moa/agent-runtime-helpers.mjs'
import { formatDelegationToolOutput } from '../../src/main/moa/delegation-summary.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'

function assertFigureGuidance(prompt) {
  assert.match(prompt, /pair every reported figure with the exact page URL where it was read/)
  assert.match(prompt, /item\/variant it describes/)
  assert.match(prompt, /If the requested figure was not read, say it was not found/)
  assert.match(prompt, /do not approximate it or substitute a search snippet, related item, or another page's value/)
  assert.match(prompt, /screenshot as evidence of a figure only when that figure is visible/)
}

test('every structured helper output contract gives exact-source and missing-figure guidance', () => {
  for (const outputContractType of Object.values(AGENT_OUTPUT_CONTRACT_TYPES)) {
    const hint = buildAgentOutputContractHint({ outputContractType })
    assertFigureGuidance(hint)
    assert.match(hint, /Return STRICT JSON only/)
  }
})

test('natural and structured helper requests both carry source guidance without rewriting the task', () => {
  for (const outputPresentation of ['natural', undefined]) {
    const task = { instruction: 'Compare the available options.', injected_context: 'Use public pages.',
      expected_output_format: 'Concise findings.', response_language: 'French', outputPresentation }
    const messages = buildAgentMessages(task, { name: 'Researcher' }, { toolNames: ['fetch_page'] })
    assertFigureGuidance(messages[1].content)
    assert.equal(messages[1].content.match(/pair every reported figure/g).length, 1)
    assert.match(messages[1].content, /Write your final answer in French/)
    assert.ok(messages[1].content.includes(task.instruction))
    assert.ok(messages[1].content.includes(task.injected_context))
    assert.equal(task.instruction, 'Compare the available options.')
  }
})

test('the orchestrator gets the same exact-source guidance when combining helper reports', () => {
  assertFigureGuidance(formatDelegationToolOutput({ status: 'completed', agents: [{ role: 'Researcher', status: 'completed', output: 'Done.' }] }))
  for (const toolName of ['fetch_page', 'browser_action']) {
    assertFigureGuidance(buildExecutionBriefPrompt({ mode: 'execute', permissionMode: 'ask',
      activeTools: { [toolName]: {} }, modelSupportsTools: true }))
  }
})
