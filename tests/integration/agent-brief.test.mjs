import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeCompactDelegationTasks } from '../../src/main/moa/delegation-request-resolver.mjs'
import { spawnedChildTask } from '../../src/main/agents/agent-managed-spawn-grant.mjs'
import { subagentClause } from '../../src/main/moa/agent-brief.mjs'

test('a delegated agent reads its goal, context, paths and constraints; access stays a grant, not a line of its brief', () => {
  const [task] = normalizeCompactDelegationTasks([{ instruction: 'Review the parser.', goal: 'Ship the parser fix.',
    context: 'Numbers already pass.', paths: ['src/parser.mjs'], constraints: ['Leave the lexer alone', 'staged_write'],
    expected_output_format: 'Findings with file:line.' }])
  assert.equal(task.injected_context, [
    'Goal: Ship the parser fix.',
    'Numbers already pass.',
    'Relevant workspace paths:\n- src/parser.mjs',
    'Constraints:\n- Leave the lexer alone',
  ].join('\n\n'))
  assert.equal(task.requested_access, 'staged_write')
  assert.equal(task.expected_output_format, 'Findings with file:line.')
  const [disabledWriteTask] = normalizeCompactDelegationTasks([{ instruction: 'Review only.', context: 'No writes.' }], { defaultWriteAccess: false })
  assert.equal(disabledWriteTask.requested_access, 'read_only')
})

test('a subagent reads its own brief, what its parent works on and the parent\'s constraints, not the parent\'s subagent order', () => {
  const [parent] = normalizeCompactDelegationTasks([{ instruction: 'Audit the CLI.', paths: ['src/cli.mjs'],
    constraints: ['Do not run the installer'], subagent_count: 2 }])
  assert.ok(parent.instruction.endsWith(subagentClause(2)))
  const child = spawnedChildTask({ taskId: 'task_child', instruction: 'Check flag parsing.', parentLabel: 'CLI review',
    parentTask: parent, brief: { context: 'Help output was already checked.', paths: ['src/cli/flags.mjs'],
      constraints: ['read_only', 'Leave the docs alone'], expected_output_format: 'Bugs with file:line.' } })
  assert.equal(child.injected_context, [
    'Your parent agent (CLI review) is working on: Audit the CLI.',
    'Help output was already checked.',
    'Relevant workspace paths:\n- src/cli/flags.mjs',
    'Constraints:\n- Do not run the installer\n- Leave the docs alone',
  ].join('\n\n'))
  assert.equal(child.expected_output_format, 'Bugs with file:line.')
  // A parent with a goal hands that down instead of its assignment.
  const fromGoal = spawnedChildTask({ taskId: 't', instruction: 'Check flags.', parentLabel: 'CLI review',
    parentTask: { ...parent, goal: 'Find release blockers.' } })
  assert.match(fromGoal.injected_context, /^Your parent agent \(CLI review\) is working on: Find release blockers\.$/m)
})
