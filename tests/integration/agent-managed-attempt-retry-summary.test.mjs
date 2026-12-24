import test from 'node:test'
import assert from 'node:assert/strict'
import { failOrRetryManagedAttempt } from '../../src/main/agents/agent-managed-attempt-retry.mjs'
import { createManagedManualRetry } from '../../src/main/agents/agent-managed-manual-retry.mjs'
import { validateAgentEvent } from '../../src/common/agents/agent-event-contract.mjs'

function acceptFailure(input) {
  validateAgentEvent({ schemaVersion: 1, eventId: 'event_1', runId: 'run_1', nodeId: 'node_1',
    parentNodeId: null, runSequence: 1, nodeSequence: 1, attemptId: input.attemptId,
    idempotencyKey: 'failure_1', kind: 'agent_failed', createdAt: Date.now(),
    payload: { errorSummary: input.errorSummary } })
}

for (const phase of ['preparation', 'activation']) {
  test(`an oversized retry ${phase} error preserves the failure and terminal cleanup`, async () => {
    const failed = [], terminal = [], discarded = []
    const original = new Error(`Actual ${phase} failure: ${'details '.repeat(1000)}`)
    const outcome = await failOrRetryManagedAttempt({
      runService: { failAttempt: (input) => { acceptFailure(input); failed.push(input) },
        retryNode: () => ({ admitted: true, attemptId: 'attempt_2' }) },
      result: { retryable: true, summary: 'Agent failed.' },
      attempt: { id: 'attempt_1', nodeId: 'node_1', attemptNumber: 1 },
      graph: { run: { id: 'run_1', budgetSnapshot: { maxAttemptsPerNode: 2 } } },
      prepareRetry: async () => { if (phase === 'preparation') throw original; return { id: 'workspace_1' } },
      activateRetry: async () => { throw original },
      discardRetry: async (workspace) => discarded.push(workspace.id),
      onTerminalFailure: (id) => terminal.push(id),
    })
    assert.deepEqual(outcome, { retrying: false, reason: `workspace_${phase}_failed` })
    assert.match(failed.at(-1).errorSummary, new RegExp(`^Retry workspace ${phase} failed: Actual ${phase} failure:`))
    assert.deepEqual(terminal, [phase === 'preparation' ? 'attempt_1' : 'attempt_2'])
    assert.deepEqual(discarded, phase === 'preparation' ? [] : ['workspace_1'])
  })
}

test('manual retry keeps the original oversized activation error and closes its conversation turn', async () => {
  const original = new Error(`Actual activation failure: ${'details '.repeat(1000)}`)
  const closed = [], discarded = [], failed = []
  const input = { workspaceAttempts: new Map() }
  const retry = createManagedManualRetry({
    repository: { getRunGraph: () => ({ run: { id: 'run_1', budgetSnapshot: { maxDurationMs: 1000 } },
      nodes: [{ id: 'node_1', status: 'waiting' }],
      attempts: [{ id: 'attempt_1', nodeId: 'node_1', attemptNumber: 1, status: 'failed' }] }) },
    executionInputs: new Map([['node_1', input]]), idFactory: (kind) => `${kind}_2`, now: () => 1,
    createContextPacket: () => ({}), contextService: { deliver: () => assert.fail('delivery after activation failure') },
    workspaceManager: { prepare: async () => ({ id: 'workspace_2' }), activate: async () => { throw original },
      discardPrepared: async (workspace) => discarded.push(workspace.id) },
    runService: { retryNode: () => ({ admitted: true }),
      failAttempt: (value) => { acceptFailure(value); failed.push(value) } },
    conversationRepository: { getConversationBindingForNode: () => null,
      closeTurnForAttempt: (value) => closed.push(value) },
  })
  await assert.rejects(retry({ runId: 'run_1', nodeId: 'node_1' }), (error) => error === original)
  assert.match(failed[0].errorSummary, /^Retry workspace activation failed: Actual activation failure:/)
  assert.equal(input.workspaceAttempts.size, 0)
  assert.deepEqual(discarded, ['workspace_2'])
  assert.deepEqual(closed, [{ attemptId: 'attempt_2', status: 'failed', now: 1 }])
})

test('a long partial report is stored with a summary the event contract accepts', async () => {
  const failed = []
  const longReport = `Incomplete agent report. Agent reached the configured tool-round limit (20).\n\n${'finding '.repeat(2_000)}`
  await failOrRetryManagedAttempt({
    runService: {
      failAttempt: (input) => { failed.push(input); return { failed: true } },
    },
    result: { status: 'failed', summary: longReport, errorCode: 'FAILED', retryable: false },
    attempt: { id: 'attempt_1', runId: 'run_1', nodeId: 'node_1', attemptNumber: 1 },
    graph: { run: { budgetSnapshot: { maxAttemptsPerNode: 1 } }, nodes: [], attempts: [] },
  })
  assert.equal(failed.length, 1)
  assert.ok(failed[0].errorSummary.length <= 4_000, `summary is ${failed[0].errorSummary.length} characters`)
  assert.match(failed[0].errorSummary, /^Incomplete agent report\./)
})
