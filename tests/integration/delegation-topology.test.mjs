import test from 'node:test'
import assert from 'node:assert/strict'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { normalizeCompactDelegationTasks } from '../../src/main/moa/delegation-request-resolver.mjs'
import { summarizeSubagentActivity, formatSubagentActivity } from '../../src/main/agents/agent-subagent-activity.mjs'
import { formatDelegationToolOutput } from '../../src/main/moa/delegation-summary.mjs'

const tasks = [{ instruction: 'Research the layout', paths: ['.'], count: 2, subagent_count: 1 }]
test('a declared child requirement is carried into each helper brief', () => {
  assert.equal(validateToolInput('delegate_tasks', { tasks, subagent_step: 'plus_2' }).success, true)
  const [task] = normalizeCompactDelegationTasks(tasks)
  assert.equal(task.subagent_count, 1)
  assert.match(task.instruction, /Start exactly 1 subagent/)
})
test('the shared allowance must cover children of every task copy', () => {
  const result = validateToolInput('delegate_tasks', { tasks, subagent_step: 'plus_1' })
  assert.equal(result.success, false)
  assert.match(result.error.message, /2.*subagent.*shared|shared.*2.*subagent/i)
  assert.equal(validateToolInput('delegate_tasks', { tasks }).success, true)
})
test('completed helpers that never spawned have known zero facts in the model-facing result', () => {
  const graph = { run: { id: 'run' }, nodes: [{ id: 'a' }, { id: 'b' }],
    attempts: [{ nodeId: 'a', startedAt: 1 }, { nodeId: 'b', startedAt: 2 }] }
  const facts = summarizeSubagentActivity(graph)
  assert.equal(formatSubagentActivity(facts.get('a')), 'Subagents: none started.')
  const result = formatDelegationToolOutput({ status: 'completed', summary: { completed: 2 },
    agents: ['a', 'b'].map(role => ({ role, status: 'completed', output: 'Done', subagentActivity: facts.get(role) })) })
  assert.equal(result.split('Subagents: none started.').length - 1, 2)
})
