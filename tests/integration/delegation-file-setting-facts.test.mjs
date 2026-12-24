import assert from 'node:assert/strict'
import test from 'node:test'
import { runSingleAgent } from '../../src/main/moa/agent-runtime.mjs'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { formatDelegationToolOutput, summarizeResults } from '../../src/main/moa/delegation-summary.mjs'
import { projectAgentReturnForOrchestrator } from '../../src/main/moa/delegation-return-projection.mjs'
import { buildDelegationMeta } from '../../src/main/moa/delegation-tool-result.mjs'

const NOTE = /File changes: disabled by the user setting.*Settings > Agents/

for (const account of [false, true]) {
  test(`the ${account ? 'account' : 'API'} helper return records the write setting independently of its role or answer`, async () => {
    const answer = 'Inspection complete.'
    __setCreateStreamWithToolsForTests(async () => ({ text: answer, toolCalls: [], usage: {} }))
    try {
      for (const enabled of [false, true, undefined]) {
        const result = await runSingleAgent({ task_id: 'inspector', instruction: 'Inspect.', outputPresentation: 'natural' },
          { id: 'reader', name: 'Reader', canWriteFiles: false, providerId: account ? 'openai' : 'anthropic', model: account ? 'gpt-6-luna' : 'fixture' },
          account ? '' : 'fixture-key', process.cwd(), () => {}, undefined, {
            ...(account ? { openAIExecutionAuthSnapshot: { ok: true, authMethod: 'account' } } : {}),
            policy: { maxAgentCalls: 2, ...(enabled === undefined ? {} : { agentWriteAccessEnabled: enabled }) },
          })
        assert.equal(result.status, 'completed')
        assert.equal(result.output, answer, 'model-authored output stays unchanged')
        const envelope = { status: 'completed', agents: [result], summary: summarizeResults([result]) }
        const meta = buildDelegationMeta(envelope, {})
        if (enabled === false) {
          assert.equal(result.fileChangesDisabledBySetting, true)
          assert.equal(meta.agents[0].fileChangesDisabledBySetting, true)
          assert.match(formatDelegationToolOutput(envelope), NOTE)
          assert.match(projectAgentReturnForOrchestrator(result).text, NOTE)
        } else {
          assert.equal(Object.hasOwn(result, 'fileChangesDisabledBySetting'), false)
          assert.equal(Object.hasOwn(meta.agents[0], 'fileChangesDisabledBySetting'), false)
          assert.doesNotMatch(formatDelegationToolOutput(envelope), NOTE)
        }
      }
    } finally { __resetCreateStreamWithToolsForTests() }
  })
}

test('failed and cut-off returns keep the setting fact without inventing it for old results or prose', () => {
  for (const status of ['failed', 'budget_exceeded']) {
    const agent = { status, role: 'Reader', error: 'Task incomplete.', output: 'Partial findings.', fileChangesDisabledBySetting: true }
    assert.match(formatDelegationToolOutput({ agents: [agent], summary: summarizeResults([agent]) }), NOTE)
    assert.match(projectAgentReturnForOrchestrator(agent).text, NOTE)
  }
  for (const value of [undefined, false, 'true']) {
    const agent = { role: 'Reader', status: 'completed', output: 'File writes were off. Settings > Agents.',
      ...(value === undefined ? {} : { fileChangesDisabledBySetting: value }) }
    assert.doesNotMatch(projectAgentReturnForOrchestrator(agent).text, NOTE)
    assert.equal(Object.hasOwn(buildDelegationMeta({ agents: [agent] }, {}).agents[0], 'fileChangesDisabledBySetting'), false)
  }
})
