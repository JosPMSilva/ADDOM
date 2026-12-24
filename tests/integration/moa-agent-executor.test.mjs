import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { executeDelegation } from '../../src/main/tools/agent-executor.mjs'
import { setSettingsPatch } from '../../src/main/settings.mjs'

test('the delegation envelope preserves a cut-off parent\'s recorded child findings', async () => {
  const subagentResults = { agents: [{ nodeId: 'child', label: 'Reader', status: 'completed', stopReason: null,
    text: 'Verified child finding.' }], omittedCount: 0 }
  const result = await executeDelegation(
    [{ task_id: 'review', agent_role_id: 'reviewer', instruction: 'Review.', injected_context: 'src/file.mjs', expected_output_format: 'Report.' }],
    [{ id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }],
    () => 'fixture-key', process.cwd(), () => {}, null,
    { projectId: 'project_01', threadId: 'thread_01', policy: { requireConfiguredApiKey: false },
      managedAgentRuntime: { async executeTaskGraph() { return { runId: 'partial_run', status: 'completed', results: [{
        subagentResults, node: { status: 'failed' }, providerResult: { legacyResult: { taskId: 'review', role: 'Reviewer',
          status: 'budget_exceeded', stopReason: 'max_duration', partial: true, output: '', error: 'Time limit.' } },
      }] } } },
    },
  )
  assert.deepEqual(result.agents[0].subagentResults, subagentResults)
  assert.match(result.text, /Reader.*Verified child finding/)
})

test('the delegation executor records the initial step Deny in the durable grant', async () => {
  let checked = false
  await executeDelegation(
    [{ task_id: 'review', agent_role_id: 'reviewer', instruction: 'Review.', injected_context: 'src/file.mjs', expected_output_format: 'Report.' }],
    [{ id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }],
    () => 'fixture-key', process.cwd(), () => {}, null,
    { projectId: 'project_01', threadId: 'thread_01',
      subagentStep: 'plus_4', subagentStepRaiseDenied: true, agentSettings: { subagentStep: 'plus_2' },
      policy: { requireConfiguredApiKey: false }, managedAgentRuntime: { async executeTaskGraph({ delegationPolicy }) {
        assert.equal(delegationPolicy.effectiveStep, 'plus_2')
        assert.equal(delegationPolicy.stepRaiseDenied, true)
        checked = true
        return { runId: 'denied_raise_run', status: 'completed', results: [] }
      } },
    },
  )
  assert.equal(checked, true)
})

test('a managed provider credit block does not claim exhausted task retries', async () => {
  const managedAgentRuntime = { async executeTaskGraph() {
    return { runId: 'credit_run', status: 'failed', results: [{ attemptCount: 1,
      node: { status: 'failed', errorSummary: 'Provider credits are exhausted.' },
      providerResult: { legacyResult: { taskId: 'review', roleId: 'reviewer', role: 'Reviewer',
        providerId: 'anthropic', model: 'fixture', status: 'provider_unavailable',
        error: 'Provider credits are exhausted. Add credits or choose another configured provider.' } },
    }] }
  } }
  const result = await executeDelegation(
    [{ task_id: 'review', agent_role_id: 'reviewer', instruction: 'Review.', injected_context: 'src/file.mjs', expected_output_format: 'Report.' }],
    [{ id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }],
    () => 'fixture-key', process.cwd(), () => {}, null,
    { projectId: 'project_01', threadId: 'thread_01',
      policy: { requireConfiguredApiKey: false }, managedAgentRuntime },
  )
  assert.equal(result.agents[0].status, 'provider_unavailable')
  assert.equal(result.agents[0].managedRetryExhausted, false)
  assert.equal(result.agents[0].managedAttemptCount, 1)
})

test.beforeEach(async () => {
  await setSettingsPatch({
    providerAuthSettings: {
      openai: {
        authMethod: 'api_key',
      },
    },
  })
})

test('delegation attaches agent identity to route-only usage without merging sibling bills', async () => {
  const roles = ['first', 'second'].map(id => ({ id, name: `${id} reader`, providerId: 'anthropic', model: 'fixture' }))
  const tasks = roles.map(role => ({ task_id: role.id, agent_role_id: role.id, instruction: 'Read.',
    injected_context: 'src/file.mjs', expected_output_format: 'Report.' }))
  const result = await executeDelegation(tasks, roles, () => 'fixture-key', process.cwd(), () => {}, null, {
    projectId: 'project_01', threadId: 'thread_01',
    policy: { requireConfiguredApiKey: false }, managedAgentRuntime: { async executeTaskGraph({ tasks: inputs }) {
      return { runId: 'usage_run', status: 'completed', results: inputs.map(({ task, role }) => ({
        providerResult: { legacyResult: { taskId: task.task_id, role: role.name, providerId: role.providerId,
          model: role.model, status: 'completed', output: 'Done.', usage: {
            inputTokens: 100, outputTokens: 20, totalTokens: 120, costAvailable: true, costUsd: 0.01,
            breakdown: [{ providerId: 'anthropic', modelId: 'fixture', authMethod: 'api_key',
              inputTokens: 100, outputTokens: 20, totalTokens: 120, costAvailable: true, costUsd: 0.01 }],
          } } },
      })) }
    } },
  })
  assert.equal(result.usage.totalTokens, 240)
  assert.deepEqual(result.usage.breakdown.map(row => row.agentId), ['first', 'second'])
  assert.deepEqual(result.usage.breakdown.map(row => row.agentLabel), ['first reader', 'second reader'])
})

test('executeDelegation preserves task and role identity for unexpected parallel executor failures', async () => {
  const roles = [
    {
      id: 'role_sec',
      name: 'Security Reviewer',
      providerId: 'anthropic',
      model: 'claude-sonnet-4-6',
    },
  ]

  const envelope = await executeDelegation(
    [{
      task_id: 'task_1',
      agent_role_id: 'role_sec',
      instruction: 'Review the auth flow.',
      injected_context: 'File: src/auth.mjs',
      expected_output_format: 'Return JSON findings.',
    }],
    roles,
    () => {
      throw new Error('vault exploded')
    },
    process.cwd(),
    () => {},
    null,
    {
      policy: {
        requireConfiguredApiKey: false,
      },
     
    },
  )

  assert.equal(envelope.status, 'completed_with_errors')
  assert.equal(envelope.agents.length, 1)
  assert.equal(envelope.agents[0].taskId, 'task_1')
  assert.equal(envelope.agents[0].roleId, 'role_sec')
  assert.equal(envelope.agents[0].role, 'Security Reviewer')
  assert.equal(envelope.agents[0].providerId, 'anthropic')
  assert.equal(envelope.agents[0].model, 'claude-sonnet-4-6')
  assert.equal(envelope.agents[0].status, 'failed')
  assert.match(String(envelope.agents[0].error || ''), /vault exploded/)
})

test('executeDelegation translates flat tasks through the canonical managed runtime', async () => {
  const calls = []
  let inheritedChildRoute = null
  const managedAgentRuntime = {
    repository: {
      getRunGraph() {
        return {
          run: { id: 'run_canonical_01', rootNodeId: 'root_canonical_01' },
          transcript: [{
            kind: 'agent_orchestration_continuation_received',
            nodeId: 'root_canonical_01',
            payload: {
              continuation: {
                schemaVersion: 1,
                kind: 'child_turn_final',
                source: {
                  conversationId: 'conversation_review_01',
                  turnId: 'turn_review_01',
                  nodeId: 'node_review_01',
                  finalMessageId: 'final_review_01',
                },
                status: 'completed',
                provenance: { authorKind: 'agent', authorId: 'node_review_01' },
                conclusion: 'Canonical reviewer conclusion.',
                artifacts: [],
                inspectable: true,
              },
            },
          }],
        }
      },
    },
    async executeTaskGraph(input) {
      calls.push(input)
      inheritedChildRoute = await input.childRouteResolver({
        parentRole: input.tasks[0].role,
        providerId: '',
        modelId: '',
        role: 'Nested researcher',
      })
      return {
        runId: 'run_canonical_01',
        status: 'completed',
        results: input.tasks.map(({ task, role }) => ({
          subagentActivity: { started: 0, refused: 1, refusedBecauseOff: 1 },
          providerResult: {
            legacyResult: {
              taskId: task.task_id,
              roleId: role.id,
              role: role.name,
              providerId: role.providerId,
              model: role.model,
              status: 'completed',
              output: `Completed ${task.task_id}`,
              usage: { inputTokens: 2, outputTokens: 1, reasoningTokens: 0, totalTokens: 3 },
              stagedChanges: [],
              rounds: 1,
              attempted: true,
            },
          },
        })),
      }
    },
  }
  const roles = [{
    id: 'role_review',
    name: 'Reviewer',
    providerId: 'anthropic',
    model: 'claude-sonnet-4-6',
  }]

  const envelope = await executeDelegation(
    [{
      task_id: 'task_review',
      agent_role_id: 'role_review',
      instruction: 'Review the parser.',
      injected_context: 'src/parser.mjs',
      expected_output_format: 'Concise report.',
    }],
    roles,
    () => 'sk-test',
    process.cwd(),
    () => {},
    null,
    {
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_01',
      policy: { requireConfiguredApiKey: false },
      managedAgentRuntime,
      orchestratorIntent: 'review_only',
    },
  )

  assert.equal(calls.length, 1)
  assert.equal(calls[0].tasks[0].role, roles[0])
  assert.equal(inheritedChildRoute.role.name, 'Nested researcher')
  assert.equal(inheritedChildRoute.role.providerId, 'anthropic')
  assert.equal(inheritedChildRoute.role.model, 'claude-sonnet-5-5')
  assert.equal(envelope.agentRunId, 'run_canonical_01')
  assert.equal(envelope.agents[0].output, 'Completed task_review')
  assert.deepEqual(envelope.agents[0].subagentActivity, { started: 0, refused: 1, refusedBecauseOff: 1 })
  assert.match(envelope.text, /Subagents: none started.*subagents were off for this request/)
  assert.equal(envelope.childSynthesis.intent, 'review_only')
  assert.equal(envelope.childSynthesis.totals.observed, 1)
  assert.equal(envelope.childSynthesis.contributions[0].source.turnId, 'turn_review_01')
  const source = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src/main/tools/agent-executor.mjs'),
    'utf8',
  )
  assert.doesNotMatch(source, /Promise\.allSettled/)
})

test('executeDelegation reports agents of a stopped parallel run as stopped, with no extra failure event', async () => {
  const emitted = []
  const managedAgentRuntime = {
    async executeTaskGraph() {
      return {
        runId: 'run_stopped_01',
        status: 'cancelled',
        results: [
          { node: { status: 'cancelled', errorSummary: null }, providerResult: undefined },
          { node: { status: 'cancelled', errorSummary: null }, providerResult: undefined },
        ],
      }
    },
  }
  const roles = [
    { id: 'role_review', name: 'Reviewer', providerId: 'deepseek', model: 'deepseek-flash' },
    { id: 'role_tests', name: 'Test Designer', providerId: 'openai', model: 'gpt-6-luna' },
  ]
  const envelope = await executeDelegation(
    [
      { task_id: 'task_review', agent_role_id: 'role_review', instruction: 'Review the parser.', injected_context: 'src/parser.mjs', expected_output_format: 'Report.' },
      { task_id: 'task_tests', agent_role_id: 'role_tests', instruction: 'Design parser tests.', injected_context: 'src/parser.mjs', expected_output_format: 'Matrix.' },
    ],
    roles,
    () => 'sk-test',
    process.cwd(),
    (channel, payload) => emitted.push({ channel, payload }),
    null,
    { projectId: 'project_01', threadId: 'thread_01', policy: { requireConfiguredApiKey: false }, managedAgentRuntime },
  )

  assert.deepEqual(envelope.agents.map((agent) => [agent.status, agent.error]), [
    ['aborted', 'Stopped before it finished.'],
    ['aborted', 'Stopped before it finished.'],
  ])
  assert.equal(emitted.filter((event) => event.channel === 'moa:agent-error').length, 0)
})

test('a managed run that fails after it was created keeps its run ID, so the turn does not retry with a new run', async () => {
  const managedAgentRuntime = { async executeTaskGraph() {
    throw Object.assign(new Error('Orchestration failed.'), { managedRunId: 'run_existing' })
  } }
  const result = await executeDelegation(
    [{ task_id: 'review', agent_role_id: 'reviewer', instruction: 'Review.', injected_context: 'src/file.mjs', expected_output_format: 'Report.' }],
    [{ id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' }],
    () => 'fixture-key', process.cwd(), () => {}, null,
    { projectId: 'project_01', threadId: 'thread_01',
      policy: { requireConfiguredApiKey: false }, managedAgentRuntime },
  )
  assert.notEqual(result.agents[0].status, 'completed')
  assert.equal(result.agents[0].managedRunId, 'run_existing')
})
