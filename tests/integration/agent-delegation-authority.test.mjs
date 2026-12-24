import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } from '../../src/main/api-clients/ai-provider.mjs'
import { admitManagedSpawn } from '../../src/main/agents/agent-managed-spawn-grant.mjs'
import { buildAgentCollaborationTools } from '../../src/main/agents/tools/agent-collaboration-tools.mjs'
import { resolveDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'

const grant = step => resolveDelegationPolicy({ tasks: [{ task_id: 'branch', reasoning_effort: 'low', effective_effort: 'low' }],
  requestedStep: step, settingStep: step })
const participant = { participantId: 'conversation:parent', logicalDepth: 1, branchTaskId: 'branch' }

test('spawn precheck reads the current revision and logical participant depth, failing closed on unreadable authority', () => {
  let current = { consumedExtraAgents: 1, delegationPolicy: { ...grant('plus_2'), authorityRevision: 2 } }
  const runAuthority = { getForRun: () => current, getParticipantForNode: () => participant }
  const input = { policy: { delegation: grant('plus_1') }, runAuthority, runId: 'run', node: { id: 'parent', depth: 2 },
    parentRole: { reasoningEffort: 'low' }, parentTask: { task_id: 'branch' } }
  assert.equal(admitManagedSpawn(input).refusal, undefined, 'approved revision supersedes cached +1 and physical depth')
  current = { consumedExtraAgents: 2, delegationPolicy: current.delegationPolicy }
  assert.equal(admitManagedSpawn(input).refusal?.reason, 'total_limit')
  current = { consumedExtraAgents: 0, delegationPolicy: grant('off') }
  assert.equal(admitManagedSpawn(input).refusal?.reason, 'subagents_off')
  runAuthority.getForRun = () => { throw new Error('missing ledger') }
  assert.equal(admitManagedSpawn(input).refusal?.reason, 'grant_unavailable')
})

test('collaboration tool offers refresh the grant and use logical depth without removing the physical safety cap', () => {
  let policy = grant('off')
  const context = { depth: 2, policyLimits: { maxDepth: 4 }, delegationPolicy: grant('off'),
    capabilitySnapshot: { addressableChildren: true, recursiveAgents: true },
    getDelegationAuthority: () => ({ delegationPolicy: policy, logicalDepth: 1 }) }
  assert.equal(buildAgentCollaborationTools(context).spawn_agent, undefined)
  policy = grant('plus_1')
  assert.ok(buildAgentCollaborationTools(context).spawn_agent)
  context.depth = 4
  assert.equal(buildAgentCollaborationTools(context).spawn_agent, undefined)
  context.depth = 2
  context.getDelegationAuthority = () => { throw new Error('unreadable participant') }
  assert.equal(buildAgentCollaborationTools(context).spawn_agent, undefined)
})

test('a real continuation after runtime restart keeps its owner and allowance and dispatches another request', async () => {
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-authority-continuation-'))
  let requests = 0
  __setCreateStreamWithToolsForTests(async () => {
    requests++
    return { text: 'Fixture findings.', toolCalls: [], usage: { totalTokens: 10, inputTokens: 5, outputTokens: 5 } }
  })
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter())
  const role = { id: 'scout', name: 'Scout', providerId: 'anthropic', model: 'fixture', reasoningEffort: 'low', canWriteFiles: false }
  let runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
  try {
    const initial = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'initial',
      delegationPolicy: grant('off'), rootTaskSummary: 'Fixture.', tasks: [{ task: { task_id: 'branch',
        instruction: 'Inspect fixture.', reasoning_effort: 'low', expected_output_format: 'Concise result' },
      role, apiKey: 'fixture', projectFolder: folder }] })
    assert.equal(initial.results[0].providerResult.status, 'completed')
    const conversationId = runtime.conversationRepository.getConversationBindingForNode(initial.results[0].node.id).conversationId
    const before = runtime.runService.runAuthority.getForRun({ runId: initial.runId })
    await runtime.shutdown()
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const followup = await runtime.continueConversation({ conversationId, text: 'Continue fixture.', role,
      apiKey: 'fixture', projectFolder: folder, authorKind: 'user', authorId: 'user_local' })
    assert.equal(followup.results[0].providerResult.status, 'completed', JSON.stringify(followup.results[0]))
    assert.equal(requests, 2)
    const graph = runtime.repository.getRunGraph(followup.runId)
    assert.equal(graph.run.authorityOwnerRunId, initial.runId)
    assert.equal(graph.run.authoritySourceConversationId, conversationId)
    assert.equal(graph.run.participantLedger, null)
    const after = runtime.runService.runAuthority.getForRun({ runId: followup.runId })
    assert.equal(after.ownerRunId, before.ownerRunId)
    assert.deepEqual(after.delegationPolicy, before.delegationPolicy)
    assert.equal(after.consumedExtraAgents, 0)
  } finally {
    await runtime.shutdown()
    __resetCreateStreamWithToolsForTests()
    db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})

test('a running helper receives an approved tool grant at its next real model boundary', async () => {
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-approved-offers-'))
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
  const offers = []
  __setCreateStreamWithToolsForTests(async (_provider, _key, _messages, options) => {
    offers.push(Object.keys(options.tools))
    if (offers.length === 1) {
      const row = db.prepare('SELECT id FROM agent_runs').get()
      runtime.runService.runAuthority.updateDelegationPolicy({ runId: row.id,
        delegationPolicy: { ...grant('plus_1'), authorityRevision: 2 } })
      return { text: '', toolCalls: [{ id: 'list', name: 'list_agents', input: { scope: 'children' } }], usage: { totalTokens: 10 } }
    }
    return { text: 'Done.', toolCalls: [], usage: { totalTokens: 10 } }
  })
  try {
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'offers',
      delegationPolicy: grant('off'), rootTaskSummary: 'Fixture.', tasks: [{ task: { task_id: 'branch', instruction: 'Inspect.',
        reasoning_effort: 'low', expected_output_format: 'Concise' }, role: { id: 'scout', name: 'Scout', providerId: 'anthropic',
        model: 'fixture', reasoningEffort: 'low', canWriteFiles: false }, apiKey: 'fixture', projectFolder: folder }] })
    assert.equal(result.results[0].providerResult.status, 'completed')
    assert.equal(offers.length, 2)
    assert.equal(offers[0].includes('spawn_agent'), false)
    assert.equal(offers[1].includes('spawn_agent'), true)
  } finally {
    await runtime.shutdown()
    __resetCreateStreamWithToolsForTests()
    db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})

test('a same-run user follow-up remains logical depth one and can use its one granted child', async () => {
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-logical-followup-'))
  let originalOwner
  let child
  let followupOwner
  const role = { id: 'scout', name: 'Scout', providerId: 'anthropic', model: 'fixture', reasoningEffort: 'low', canWriteFiles: false }
  const registry = createAgentProviderRegistry()
  const tasks = [{ task_id: 'branch', reasoning_effort: 'low', effective_effort: 'low' },
    { task_id: 'keeper', reasoning_effort: 'low', effective_effort: 'low' }]
  registry.register(createAddomManagedAgentAdapter({
    runSingleAgentFn: async (task, _role, _key, _folder, _legacy, _signal, runtime) => {
      const managed = runtime.managedAgentRuntime
      const owner = runtime.agentCollaborationContext
      if (task.task_id === 'branch') originalOwner = owner
      else if (task.task_id === 'keeper') {
        for (let poll = 0; poll < 500; poll++) {
          const original = managed.repository.getRunGraph(owner.runId).nodes.find(node => node.id === originalOwner?.nodeId)
          if (original?.status === 'completed') break
          await new Promise(resolve => setTimeout(resolve, 2))
        }
        assert.equal(managed.repository.getRunGraph(owner.runId).nodes.find(node => node.id === originalOwner?.nodeId)?.status, 'completed')
        const continued = await managed.followupAgent({ owner: originalOwner, targetNodeId: originalOwner.nodeId,
          authorKind: 'user', authorId: 'user_local', text: 'Continue and delegate.' })
        assert.equal(continued.status, 'completed')
      } else if (task.instruction === 'Continue and delegate.') {
        followupOwner = owner
        assert.ok(buildAgentCollaborationTools(owner).spawn_agent)
        child = await managed.spawnAgent({ owner, task: 'One bounded child.', role: 'scout', reasoningEffort: 'low' })
      }
      return { status: 'completed', output: 'Fixture complete.', usage: null, stagedChanges: [] }
    },
  }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry,
    resolveChildRoute: () => ({ role, apiKey: 'fixture', projectFolder: folder }) })
  try {
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'logical-followup',
      delegationPolicy: resolveDelegationPolicy({ tasks, requestedStep: 'plus_1', settingStep: 'plus_1' }), rootTaskSummary: 'Fixture.',
      tasks: tasks.map(task => ({ task: { ...task, instruction: task.task_id, expected_output_format: 'Concise' },
        role, apiKey: 'fixture', projectFolder: folder })) })
    assert.equal(result.results.every(item => item.providerResult.status === 'completed'), true, JSON.stringify(result.results))
    assert.equal(followupOwner.depth, 2)
    assert.equal(followupOwner.getDelegationAuthority().logicalDepth, 1)
    assert.ok(child?.nodeId, JSON.stringify(child))
    assert.equal(runtime.runService.runAuthority.getForRun({ runId: result.runId }).consumedExtraAgents, 1)
  } finally {
    await runtime.shutdown()
    db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
