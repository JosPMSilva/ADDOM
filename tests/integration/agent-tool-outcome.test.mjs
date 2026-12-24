import assert from 'node:assert/strict'
import test from 'node:test'
import dns from 'node:dns/promises'
import { executeAgentToolCall } from '../../src/main/moa/agent-runtime-tooling.mjs'
import { normalizeAgentToolOutcome } from '../../src/common/agents/agent-tool-outcome.mjs'
import { createAgentToolDispatcher } from '../../src/main/moa/agent-tool-dispatch.mjs'
import { createWebFetchScheduler } from '../../src/main/tools/web-fetch-rate-limit.mjs'
import { buildCanonicalTurnFromEvents } from '../../src/common/chat/canonical-turn-engine.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'

const call = runtime => executeAgentToolCall({ toolCall: { name: 'fetch_page', input: { url: 'https://safe.example/fixture', reason: 'Inspect.' } },
  projectFolder: process.cwd(), runtime })

test('approval refusal is recorded as not executed, with the actual reason rather than a tool failure', async () => {
  for (const [denyReason, decision, category] of [['user_denied', 'denied', 'approval_denied'], ['timeout', 'denied', 'approval_denied'],
    ['policy_denied', 'blocked', 'policy_blocked'], ['cancelled', 'cancelled', 'cancelled']]) {
    const result = await call({ requestHelperToolApproval: async () => ({ decision: 'denied', denyReason }) })
    assert.equal(result.isToolError, true)
    assert.deepEqual(result.toolOutcome, { decision, execution: 'not_started', failureStage: 'approval',
      code: 'helper_approval_refused', category, denyReason })
  }
  assert.equal((await call({})).toolOutcome.code, 'approval_unavailable')
  assert.equal((await call({ requestHelperToolApproval: async () => null })).toolOutcome.category, 'approval_unavailable')
})

test('structured collaboration refusals and disabled writes are not reported as completed actions', async () => {
  const spawn = await executeAgentToolCall({ toolCall: { name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Fixture' } },
    runtime: { agentCollaborationContext: {}, managedAgentRuntime: {
      spawnAgent: async () => ({ status: 'rejected', code: 'spawn_not_granted', reason: 'total_limit' }),
    } } })
  assert.equal(spawn.isToolError, true)
  assert.deepEqual(spawn.toolOutcome, { decision: 'blocked', execution: 'not_started', code: 'spawn_not_granted',
    category: 'policy_blocked', failureStage: 'admission', denyReason: 'total_limit' })
  assert.equal(JSON.parse(spawn.result).reason, 'total_limit', 'the model retains the structured refusal')
  assert.equal(spawn.errorMessage, 'This agent action was not allowed.', 'missing refusal text gets a plain fallback')
  const write = await executeAgentToolCall({ toolCall: { name: 'write_file', input: { path: 'never.txt', content: 'Never write' } } })
  assert.equal(write.toolOutcome.execution, 'not_started')
  assert.equal(write.toolOutcome.decision, 'blocked')
})

test('a denied spawn raise retains the capacity code and carries the user choice through tool evidence', async () => {
  const result = await executeAgentToolCall({ toolCall: { name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Inspect.' } },
    runtime: { agentCollaborationContext: {}, managedAgentRuntime: { spawnAgent: async () => ({
      status: 'rejected', code: 'spawn_not_granted', reason: 'total_limit', denyReason: 'user_denied',
      message: 'The user chose not to allow more subagents for this request.',
    }) } } })
  assert.equal(JSON.parse(result.result).reason, 'total_limit')
  assert.equal(result.toolOutcome.code, 'spawn_not_granted')
  assert.equal(result.toolOutcome.denyReason, 'user_denied')
  assert.equal(result.toolOutcome.decision, 'denied')
  assert.equal(result.toolOutcome.category, 'approval_denied')
})

test('a storage error during child admission stays a failure, not a blocked action', async () => {
  const error = Object.assign(new TypeError('Fixture admission failure'), { code: 'SQLITE_BUSY' })
  const result = await executeAgentToolCall({ toolCall: { name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Inspect.' } },
    runtime: { agentCollaborationContext: {}, managedAgentRuntime: { spawnAgent: async () => { throw error } } } })
  assert.equal(result.toolOutcome.category, 'execution_error')
  assert.notEqual(result.toolOutcome.decision, 'blocked')
})

test('actual fetch HTTP categories and admission timing survive conversion to a model tool result', async () => {
  const lookup = dns.lookup, fetch = global.fetch
  dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }]
  try {
    for (const [status, category] of [[200, null], [403, 'site_blocked'], [429, 'site_rate_limited'], [500, 'http_error']]) {
      global.fetch = async () => new Response('Fixture page.', { status, headers: { 'content-type': 'text/plain' } })
      const result = await call({ requestHelperToolApproval: async () => ({ decision: 'approved' }) })
      assert.equal(result.toolOutcome.decision, 'approved')
      assert.equal(result.toolOutcome.execution, status === 200 ? 'completed' : 'failed')
      assert.equal(result.toolOutcome.category ?? null, category)
      if (status !== 200) assert.equal(result.toolOutcome.httpStatus, status)
      assert.equal(result.toolOutcome.queuedAhead, 0)
      assert.ok(Number.isSafeInteger(result.toolOutcome.waitedMs))
    }
  } finally { dns.lookup = lookup; global.fetch = fetch }
})

test('invalid tool input has validation evidence rather than an invented execution', async () => {
  const result = await executeAgentToolCall({ toolCall: { name: 'read_file', input: {} }, projectFolder: process.cwd() })
  assert.equal(result.toolOutcome.code, 'invalid_tool_input')
  assert.equal(result.toolOutcome.category, 'invalid_input')
  assert.equal(result.toolOutcome.failureStage, 'validation')
  assert.equal(result.toolOutcome.execution, 'not_started')
})

test('an actual local queue timeout keeps its own timing and is distinct from a website error', async () => {
  const acquire = createWebFetchScheduler({ maxWaitMs: 10, limiter: { consume: () => ({ ok: false, retryAfterMs: 1000 }) } })
  await assert.rejects(acquire('fixture'), error => {
    const outcome = normalizeAgentToolOutcome(error)
    assert.equal(outcome.category, 'throttled')
    assert.equal(outcome.code, 'WEB_FETCH_RATE_LIMITED')
    assert.equal(outcome.queuedAhead, 0)
    assert.ok(outcome.waitedMs >= 0)
    assert.equal(Object.hasOwn(outcome, 'httpStatus'), false)
    return true
  })
})

test('outcome projection preserves only bounded typed facts; absent legacy evidence stays absent', () => {
  assert.equal(normalizeAgentToolOutcome(null), null)
  assert.equal(normalizeAgentToolOutcome({}), null)
  assert.deepEqual(normalizeAgentToolOutcome({ decision: 'approved', execution: 'completed', queuedAhead: 0, waitedMs: 3,
    httpStatus: '403', content: 'SYNTHETIC_SECRET', rawInput: { api_key: 'SYNTHETIC_SECRET' }, code: 'x'.repeat(1000) }),
  { decision: 'approved', execution: 'completed', queuedAhead: 0, waitedMs: 3 })
})

test('a tool that was not offered has one settled non-executed evidence row', async () => {
  {
    const events = []
    let dispatches = 0
    const dispatch = createAgentToolDispatcher({ tools: {},
      routeStreamEvent: async event => events.push(event),
      execute: async () => { dispatches++; throw new Error('Must not run') } })
    await dispatch({ id: 'fixture', name: 'read_file', input: { path: 'fixture.txt' } })
    assert.equal(dispatches, 0)
    assert.equal(events.filter(event => event.kind === 'tool_started').length, 1)
    const end = events.find(event => event.kind === 'tool_completed')
    assert.equal(end.payload.toolOutcome.execution, 'not_started')
    assert.equal(end.payload.toolOutcome.category, 'tool_unavailable')
  }
})

test('an unoffered spawn explains an authoritative Off grant without claiming settings are off', async () => {
  const events = []
  const dispatch = createAgentToolDispatcher({ tools: {},
    collaborationContext: { getDelegationAuthority: () => ({ delegationPolicy: { effectiveStep: 'off' } }) },
    routeStreamEvent: async event => events.push(event), execute: () => assert.fail('No spawn executes') })
  const result = await dispatch({ id: 'fixture', name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Read a file.' } })
  assert.match(result.result, /Subagents are turned off for this request/)
  assert.doesNotMatch(result.result, /Settings/)
  assert.equal(result.toolOutcome.code, 'agent_tool_unavailable')
  assert.equal(result.toolOutcome.denyReason, 'subagents_off')
  assert.equal(result.toolOutcome.execution, 'not_started')
  assert.equal(events.at(-1).payload.toolOutcome.denyReason, 'subagents_off')
})

test('an unavailable spawn never invents an Off setting when authority is unreadable or levels are exhausted', async () => {
  for (const context of [undefined, { delegationPolicy: { effectiveStep: 'plus_1' } },
    { getDelegationAuthority: () => { throw new Error('Authority unavailable') } }]) {
    const dispatch = createAgentToolDispatcher({ tools: {}, collaborationContext: context,
      routeStreamEvent: async () => {}, execute: () => assert.fail('No spawn executes') })
    const result = await dispatch({ name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Read a file.' } })
    assert.doesNotMatch(result.result, /turned off/)
    assert.equal(result.toolOutcome.denyReason, undefined)
  }
})

test('a captured setting distinguishes Settings Off from an explicit parent Off grant', async () => {
  for (const [setting, message] of [['off', /Subagents are off in Settings > Agents/],
    ['plus_2', /Your parent agent chose no subagents for this task/]]) {
    const dispatch = createAgentToolDispatcher({ tools: {},
      collaborationContext: { subagentSettingStep: setting,
        getDelegationAuthority: () => ({ delegationPolicy: { requestedStep: 'off', effectiveStep: 'off' } }) },
      routeStreamEvent: async () => {}, execute: () => assert.fail('No spawn executes') })
    const result = await dispatch({ name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'Read a file.' } })
    assert.match(result.result, message)
    assert.equal(result.toolOutcome.denyReason, 'subagents_off')
  }
})

test('admission failures settle their non-executed row before propagating the original failure', async () => {
  const events = [], failure = new Error('Fixture budget storage failure')
  const dispatch = createAgentToolDispatcher({ tools: { read_file: {} }, routeStreamEvent: async event => events.push(event),
    beforeToolCall: () => { throw failure }, execute: () => assert.fail('Must not execute') })
  await assert.rejects(dispatch({ name: 'read_file', input: { path: 'fixture' } }), error => error === failure)
  assert.equal(events.at(-1).kind, 'tool_completed')
  assert.equal(events.at(-1).payload.toolOutcome.execution, 'not_started')
  assert.equal(events.at(-1).payload.toolOutcome.category, 'execution_error')
  assert.equal(Object.hasOwn(events.at(-1).payload.toolOutcome, 'decision'), false)
  const turn = buildCanonicalTurnFromEvents(events.map((event, index) => ({
    ...event, eventId: `fixture-${index}`, nodeSequence: index + 1, createdAt: index + 1,
  })))
  const [session] = Object.values(turn.sessionsById)
  assert.equal(session.state, 'failed')
  assert.equal(session.denyReason, undefined)
  const [row] = buildExecutionStreamItems(turn, { tools: true })
  assert.equal(row.state, 'failed')
  assert.notEqual(row.statusMark, '–', 'storage faults must not use the decline marker')
  assert.doesNotMatch(row.label, /denied/i)
})

test('a callback whose owner already stopped cannot append to its finalized run', async () => {
  const dispatch = createAgentToolDispatcher({ tools: {}, isCancelled: () => true,
    routeStreamEvent: () => assert.fail('No new events after stop'), execute: () => assert.fail('No new work after stop') })
  const result = await dispatch({ name: 'read_file', input: { path: 'fixture' } })
  assert.equal(result.toolOutcome.decision, 'cancelled')
  assert.equal(result.toolOutcome.execution, 'not_started')
})
