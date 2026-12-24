import test from 'node:test'
import assert from 'node:assert/strict'

import {
  projectManagedAgentOutcome,
  resolveManagedStagedChanges,
} from '../../src/main/agents/managed-agent-outcome.mjs'
import { canRoleStageWrites, resolveAgentFileScope } from '../../src/main/moa/agent-file-scope.mjs'

test('projectManagedAgentOutcome preserves legacyResult precedence, stagedChanges fallback, lifecycle IDs, and subagents', () => {
  const legacyStaged = [{ filePath: 'a.js', revisionId: 'rev-legacy' }]
  const providerStaged = [{ filePath: 'b.js', revisionId: 'rev-provider' }]

  // Legacy stagedChanges take precedence over providerResult.stagedChanges.
  assert.deepEqual(
    resolveManagedStagedChanges({ legacyResult: { stagedChanges: legacyStaged }, stagedChanges: providerStaged }),
    legacyStaged,
  )
  // Empty legacy stagedChanges falls back to providerResult.stagedChanges.
  assert.deepEqual(
    resolveManagedStagedChanges({ legacyResult: { stagedChanges: [] }, stagedChanges: providerStaged }),
    providerStaged,
  )

  const projected = projectManagedAgentOutcome({
    providerResult: {
      legacyResult: { taskId: 't1', status: 'completed', output: 'done', stagedChanges: [] },
      stagedChanges: providerStaged,
    },
    node: { id: 'node_1' },
    runId: 'run_1',
    helperId: 'conversation:h1',
    subagentActivity: { spawned: 1 },
    subagentResults: [{ taskId: 'child_1', status: 'completed' }],
  })
  assert.equal(projected.status, 'completed')
  assert.equal(projected.output, 'done')
  assert.deepEqual(projected.stagedChanges, providerStaged)
  assert.equal(projected.managedRunId, 'run_1')
  assert.equal(projected.nodeId, 'node_1')
  assert.equal(projected.helperId, 'conversation:h1')
  assert.deepEqual(projected.subagentActivity, { spawned: 1 })
  assert.deepEqual(projected.subagentResults, [{ taskId: 'child_1', status: 'completed' }])
})

test('projectManagedAgentOutcome supports custom fallback callbacks and default node status normalization', () => {
  const custom = projectManagedAgentOutcome({
    providerResult: null,
    node: { id: 'node_custom', status: 'cancelled' },
    runId: 'run_2',
    helperId: 'conversation:h2',
    fallback: () => ({ taskId: 't2', status: 'aborted', error: 'Stopped' }),
  })
  assert.equal(custom.status, 'aborted')
  assert.equal(custom.managedRunId, 'run_2')
  assert.equal(custom.nodeId, 'node_custom')
  assert.equal(custom.helperId, 'conversation:h2')

  const cancelledCustom = projectManagedAgentOutcome({
    providerResult: { stagedChanges: [{ filePath: 'c.js', revisionId: 'rev-c' }] },
    node: { id: 'node_3', status: 'cancelled', errorSummary: 'user stopped', resultSummary: 'partial' },
    runId: 'run_3',
    nodeId: 'node_override',
    helperId: 'conversation:h3',
    fallback: ({ stagedChanges }) => ({
      taskId: 't3', role: 'Helper', providerId: 'openai', model: 'gpt-5',
      status: 'aborted', error: 'user stopped', output: 'partial', stagedChanges,
    }),
  })
  assert.equal(cancelledCustom.status, 'aborted')
  assert.equal(cancelledCustom.role, 'Helper')
  assert.equal(cancelledCustom.error, 'user stopped')
  assert.equal(cancelledCustom.output, 'partial')
  assert.equal(cancelledCustom.nodeId, 'node_override')
  assert.equal(cancelledCustom.stagedChanges.length, 1)

  const cancelledDefault = projectManagedAgentOutcome({
    providerResult: null,
    node: { id: 'node_4', status: 'cancelled', errorSummary: 'stopped', resultSummary: '' },
    runId: 'run_4',
    helperId: 'conversation:h4',
  })
  assert.equal(cancelledDefault.status, 'aborted')
  assert.deepEqual(cancelledDefault.stagedChanges, [])
})

test('canRoleStageWrites and resolveAgentFileScope enforce policy, write mode, role capability, and workspace mode', () => {
  const stagedPolicy = { agentWriteAccessEnabled: true, agentWriteMode: 'staged' }
  assert.equal(canRoleStageWrites({ canWriteFiles: true }, stagedPolicy), true)
  assert.equal(canRoleStageWrites({ canWriteFiles: false }, stagedPolicy), false)
  assert.equal(canRoleStageWrites({ canWriteFiles: true }, { agentWriteAccessEnabled: false, agentWriteMode: 'staged' }), false)
  assert.equal(canRoleStageWrites({ canWriteFiles: true }, { agentWriteAccessEnabled: true, agentWriteMode: 'disabled' }), false)

  assert.equal(resolveAgentFileScope({ canWriteFiles: true }, { policy: stagedPolicy }), 'staged_changes')
  assert.equal(resolveAgentFileScope({ canWriteFiles: false }, { policy: stagedPolicy }), 'read_only')
  assert.equal(resolveAgentFileScope({ canWriteFiles: true }, { policy: stagedPolicy, agentWorkspace: { mode: 'remote' } }), 'read_only')
})
