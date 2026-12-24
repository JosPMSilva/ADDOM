import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveRuntimeToolSurface } from '../../src/main/chat/runtime-tool-surface.mjs'

import {
  buildAgentCollaborationTools,
} from '../../src/main/agents/tools/agent-collaboration-tools.mjs'
import {
  executeAgentCollaborationTool,
} from '../../src/main/agents/tools/agent-collaboration-tool-executor.mjs'
import {
  executeAgentToolCall,
  resolveAgentRuntimeTooling,
} from '../../src/main/moa/agent-runtime-tooling.mjs'
import {
  makeAgentCapabilities,
  makeAgentPermission,
} from '../helpers/agent-runtime-fixtures.mjs'
import { resolveDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'

const GRANTED = resolveDelegationPolicy({ tasks: [{ task_id: 'a' }], requestedStep: 'plus_8', settingStep: 'plus_8' })

function context(overrides = {}) {
  return {
    runId: 'run_01',
    nodeId: 'agent_parent',
    attemptId: 'attempt_parent_1',
    depth: 1,
    capabilitySnapshot: makeAgentCapabilities(),
    permissionSnapshot: makeAgentPermission('read_only'),
    policyLimits: {
      maxDepth: 6,
      maxFanOut: 16,
    },
    delegationPolicy: GRANTED,
    ...overrides,
  }
}

test('collaboration tool surface is filtered by effective node capabilities and depth policy', () => {
  assert.deepEqual(Object.keys(buildAgentCollaborationTools(context())).sort(), [
    'followup_agent',
    'interrupt_agent',
    'list_agents',
    'send_message',
    'spawn_agent',
    'wait_agent',
  ])
  // Without a granted sub-agent step, or past its levels, spawn_agent is not offered.
  for (const overrides of [{ delegationPolicy: null }, { depth: 3 },
    { delegationPolicy: resolveDelegationPolicy({ tasks: [{}], requestedStep: 'plus_8', settingStep: 'off' }) }]) {
    assert.equal('spawn_agent' in buildAgentCollaborationTools(context(overrides)), false, JSON.stringify(overrides))
  }

  assert.deepEqual(Object.keys(buildAgentCollaborationTools(context({
    depth: 6,
    capabilitySnapshot: makeAgentCapabilities({
      childMessaging: false,
      childCancellation: false,
    }),
  }))).sort(), [
    'list_agents',
    'wait_agent',
  ])

  assert.deepEqual(Object.keys(buildAgentCollaborationTools(context({
    capabilitySnapshot: makeAgentCapabilities({
      recursiveAgents: false,
      addressableChildren: false,
      childMessaging: false,
      childCancellation: false,
    }),
  }))), [])
})

test('collaboration tool execution delegates only through the owning managed runtime', async () => {
  const calls = []
  const managedRuntime = {
    async spawnAgent(input) {
      calls.push(['spawn', input])
      return { nodeId: 'agent_child' }
    },
    async sendMessage(input) {
      calls.push(['message', input])
      return { delivered: true }
    },
    async followupAgent(input) {
      calls.push(['followup', input])
      return { delivered: true }
    },
    async waitAgent(input) {
      calls.push(['wait', input])
      return { status: 'completed', result: 'done' }
    },
    listAgents(input) {
      calls.push(['list', input])
      return [{ nodeId: 'agent_child' }]
    },
    interruptAgent(input) {
      calls.push(['interrupt', input])
      return { interrupted: true }
    },
  }
  const owner = context()

  const result = await executeAgentCollaborationTool({
    toolCall: {
      name: 'spawn_agent',
      input: {
        task: 'Inspect the parser.',
        role: 'reviewer',
        provider_id: 'openrouter',
        model_id: 'anthropic/claude-sonnet-5',
        goal: 'Ship the parser fix.',
        context: 'Numbers already pass.',
        paths: ['src/parser.mjs'],
        constraints: ['Leave the lexer alone'],
        expected_output_format: 'Findings with file:line.',
      },
    },
    context: owner,
    managedRuntime,
  })

  // The result records the request next to what was granted.
  assert.deepEqual(result, { nodeId: 'agent_child', requested: {
    task: 'Inspect the parser.', role: 'reviewer', providerId: 'openrouter', modelId: 'anthropic/claude-sonnet-5',
    roleKey: '', reasoningEffort: '', background: false,
  } })
  assert.deepEqual(calls[0], ['spawn', {
    owner,
    task: 'Inspect the parser.',
    role: 'reviewer',
    providerId: 'openrouter',
    modelId: 'anthropic/claude-sonnet-5',
    roleKey: '',
    agentInstructions: '',
    reasoningEffort: '',
    background: false,
    // The brief reaches the child as written; spawnedChildTask turns it into context.
    brief: { goal: 'Ship the parser fix.', context: 'Numbers already pass.', paths: ['src/parser.mjs'],
      constraints: ['Leave the lexer alone'], expected_output_format: 'Findings with file:line.' },
  }])

  await assert.rejects(
    executeAgentCollaborationTool({
      toolCall: { name: 'not_a_collaboration_tool', input: {} },
      context: owner,
      managedRuntime,
    }),
    /unsupported collaboration tool/i,
  )
})

test('managed collaboration tools join the existing agent tool loop without bypassing its executor', async () => {
  const owner = context()
  const calls = []
  const managedRuntime = {
    async spawnAgent(input) {
      calls.push(input)
      return { nodeId: 'agent_child' }
    },
  }
  const runtime = {
    agentCollaborationContext: owner,
    managedAgentRuntime: managedRuntime,
  }
  const resolved = resolveAgentRuntimeTooling(
    { canWriteFiles: false },
    runtime,
  )

  assert.ok(resolved.agentTools.read_file)
  assert.ok(resolved.agentTools.spawn_agent)

  const execution = await executeAgentToolCall({
    toolCall: {
      name: 'spawn_agent',
      input: { task: 'Inspect the parser.', role: 'reviewer', paths: ['src/parser.mjs'] },
    },
    runtime,
  })

  assert.equal(execution.isToolError, false)
  const parsed = JSON.parse(execution.result)
  assert.equal(parsed.nodeId, 'agent_child')
  assert.equal(parsed.requested.task, 'Inspect the parser.')
  assert.equal(calls[0].owner, owner)
})

test('production catalog budgeting retains capability-gated internal collaboration only', async () => {
  for (const owner of [context(), context({ capabilitySnapshot: makeAgentCapabilities({
    recursiveAgents: false, childMessaging: false, childCancellation: false,
  }) })]) {
    const { agentTools } = resolveAgentRuntimeTooling({ canWriteFiles: false }, { agentCollaborationContext: owner })
    const resolved = await resolveRuntimeToolSurface({ providerId: 'anthropic', modelId: 'claude-sonnet-5.5',
      mode: 'execute', userMessage: 'Review parser correctness.', addomTools: agentTools })
    for (const name of Object.keys(buildAgentCollaborationTools(owner))) assert.ok(resolved.resolvedToolSurface.tools[name], name)
    assert.equal(Boolean(resolved.resolvedToolSurface.tools.send_message), owner.capabilitySnapshot.childMessaging)
    assert.equal(Boolean(resolved.resolvedToolSurface.tools.spawn_agent), owner.capabilitySnapshot.recursiveAgents)
    assert.equal(resolved.resolvedToolSurface.tools.run_command, undefined)
    assert.equal(resolved.resolvedToolSurface.tools.write_file, undefined)
  }
})

test('a refused spawn still records the request, with a long task shortened', async () => {
  const managedRuntime = {
    async spawnAgent() {
      return { status: 'rejected', code: 'spawn_not_granted', reason: 'subagents_off', message: 'Sub-agents are off.' }
    },
  }
  const result = await executeAgentCollaborationTool({
    toolCall: { name: 'spawn_agent', input: { context: 'Fixture brief.', task: 'x'.repeat(800), agent_label: 'scout', reasoning_effort: 'high' } },
    context: context(),
    managedRuntime,
  })
  assert.equal(result.reason, 'subagents_off')
  assert.equal(result.requested.role, 'scout')
  assert.equal(result.requested.reasoningEffort, 'high')
  assert.equal(result.requested.task.length, 501)
  assert.equal('agentInstructions' in result.requested, false)
})

// A child sees only its brief. OpenAI and Anthropic refuse a function schema with a
// top-level combinator, so the context-or-paths rule is checked when the call arrives.
test('spawn_agent without context or paths starts nothing and says what the brief needs', async () => {
  const schema = buildAgentCollaborationTools(context()).spawn_agent.inputSchema.jsonSchema
  for (const keyword of ['anyOf', 'oneOf', 'allOf']) assert.equal(schema[keyword], undefined, keyword)
  const calls = []
  const managedRuntime = { async spawnAgent(input) { calls.push(input); return { nodeId: 'agent_child' } } }
  const refused = await executeAgentCollaborationTool({ toolCall: { name: 'spawn_agent', input: { task: 'Inspect.', paths: [' '] } },
    context: context(), managedRuntime })
  assert.equal(refused.status, 'rejected')
  assert.equal(refused.code, 'brief_incomplete')
  assert.equal(calls.length, 0)
  await executeAgentCollaborationTool({ toolCall: { name: 'spawn_agent', input: { task: 'Inspect.', paths: ['src/a.mjs'] } },
    context: context(), managedRuntime })
  assert.equal(calls.length, 1)
})
