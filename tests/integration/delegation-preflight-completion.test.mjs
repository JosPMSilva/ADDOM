import assert from 'node:assert/strict'
import test from 'node:test'
import { collectDelegationCompletionFailures, countDelegationAgents } from '../../src/common/chat/delegation-completion.mjs'
import { handleDelegationPreflightFailure } from '../../src/main/moa/delegation-preflight-failure.mjs'
import { buildDelegationErrorEnvelope, summarizeResults } from '../../src/main/moa/delegation-summary.mjs'
import { buildDelegationMeta, emitDelegationToolResult } from '../../src/main/moa/delegation-tool-result.mjs'

test('actual preflight rejection survives metadata/reload without claiming an agent ran or failed', () => {
  const events = []
  const envelope = handleDelegationPreflightFailure({
    preflight: { tasks: [{ task_id: 'coordinator', role_key: 'coordinator' }],
      errors: [{ code: 'role_not_found', taskId: 'coordinator', message: 'Preset coordinator is not configured.' }] },
    delegationId: 'delegation', activeThreadId: 'thread', activeTurnId: 'turn', stepId: 'step', stepStartedAt: 1,
    moaPolicy: {}, emitMoaEvent: (kind, payload) => events.push({ kind, payload }), buildDelegationErrorEnvelope,
  })
  const meta = buildDelegationMeta(envelope, { trimText: text => text })
  assert.equal(meta.status, 'preflight_failed')
  assert.equal(meta.executedTaskCount, 0)
  assert.equal(meta.agents.length, 1)
  const limited = buildDelegationMeta({ status: 'preflight_failed', errors: [{ code: 'max_tasks_exceeded',
    reasonCode: 'request_agent_limit_exceeded', message: 'Limit exceeded.' }] }, { trimText: text => text })
  assert.deepEqual(limited.errors, [{ code: 'max_tasks_exceeded', reasonCode: 'request_agent_limit_exceeded',
    message: 'Limit exceeded.', taskId: '' }])
  for (const moa of [meta, JSON.parse(JSON.stringify(meta))]) {
    assert.deepEqual(collectDelegationCompletionFailures([{ moa }]), { failed: 0, completed: 0, allFailed: false })
    assert.deepEqual(countDelegationAgents(moa), { ran: 0, stopped: 0, failed: 0 })
    const repaired = { moa: { status: 'completed', executedTaskCount: 1, agents: [{ status: 'completed' }] } }
    assert.deepEqual(collectDelegationCompletionFailures([{ moa }, repaired]), { failed: 0, completed: 1, allFailed: false })
    assert.deepEqual(collectDelegationCompletionFailures([{ activity: { moa } }, { moa }]), { failed: 0, completed: 0, allFailed: false })
  }
  assert.ok(envelope.errors.length > 0, 'the failed preflight step retains its actual error')
  assert.ok(events.some(event => event.kind === 'moa:delegation-done'))
})

test('the per-request limit reason reaches live and persisted tool results', () => {
  const sent = []
  const timeline = []
  const turnToolResults = []
  emitDelegationToolResult({
    tc: { id: 'call', name: 'delegate_tasks' },
    toolInput: { tasks: [] },
    delegationInput: { tasks: [] },
    delegationEnvelope: { text: 'Refused.', status: 'preflight_failed', executedTaskCount: 0, agents: [],
      errors: [{ code: 'max_tasks_exceeded', reasonCode: 'request_agent_limit_exceeded', message: 'Limit exceeded.' }] },
    delegationIsError: true,
    activeThreadId: 'thread',
    activeTurnId: 'turn',
    stepId: 'step',
    stepSequence: 1,
    stepStartedAt: 1,
    history: [],
    turnToolResults,
    send: (event, payload) => sent.push({ event, payload }),
    persistTimelineEvent: (event, payload) => timeline.push({ event, payload }),
    trimText: text => text,
  })
  assert.equal(sent[0].event, 'chat:tool-result')
  assert.equal(sent[0].payload.failureReasonCode, 'request_agent_limit_exceeded')
  assert.equal(timeline[0].payload.meta.failureReasonCode, 'request_agent_limit_exceeded')
  assert.equal(turnToolResults[0].failureReasonCode, 'request_agent_limit_exceeded')
})

test('zero executed count alone cannot erase a real or legacy agent failure', () => {
  for (const moa of [
    { status: 'failed', executedTaskCount: 0, agents: [{ status: 'failed' }] },
    { status: 'preflight_failed', executedTaskCount: 1, agents: [{ status: 'failed' }] },
    { status: 'preflight_failed', agents: [{ status: 'failed' }] },
    { agents: [{ status: 'failed' }] },
  ]) {
    assert.equal(collectDelegationCompletionFailures([{ moa }]).failed, 1)
    assert.equal(countDelegationAgents(moa).failed, 1)
  }
})

test('budget cut-offs do not produce an agent-failure banner, including capped saved summaries', () => {
  for (const moa of [
    { agents: [{ status: 'budget_exceeded' }] },
    { agents: [{ status: 'failed', stopReason: 'max_tool_rounds' }] },
    { summary: { total: 32, failed: 0, completed: 31, budgetExceeded: 1 }, agents: [{ status: 'budget_exceeded' }] },
    { summary: { failed: 0, completed: 0, budgetExceeded: 1 }, allAgentsFailed: true, taskCount: 1 },
  ]) {
    const failures = collectDelegationCompletionFailures([{ moa: JSON.parse(JSON.stringify(moa)) }])
    assert.equal(failures.failed, 0)
    assert.equal(failures.allFailed, false)
    assert.equal(failures.cutOff, 1)
  }
  const mixed = { agents: [{ status: 'failed' }, { status: 'budget_exceeded' }, { status: 'completed' }] }
  assert.deepEqual(collectDelegationCompletionFailures([{ moa: mixed }]),
    { failed: 1, completed: 1, allFailed: false, cutOff: 1 })
  const meta = buildDelegationMeta({ agents: [{ status: 'failed', stopReason: 'max_tool_rounds' }] }, { trimText: text => text })
  assert.equal(countDelegationAgents(meta).cutOff, 1)
  const rows = Array.from({ length: 32 }, () => ({ status: 'failed', stopReason: 'max_tool_rounds' }))
  const capped = buildDelegationMeta({ agents: rows, summary: summarizeResults(rows) }, { trimText: text => text })
  assert.equal(capped.agents.length, 30)
  assert.equal(collectDelegationCompletionFailures([{ moa: capped }]).cutOff, 32)
  assert.equal(collectDelegationCompletionFailures([{ moa: capped }]).failed, 0)
})
