import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createSchedulerDatabase, insertSchedulerOwnership, makeSchedulerEntry } from '../helpers/agent-scheduler-fixtures.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentScheduler } from '../../src/main/agents/agent-scheduler.mjs'
import { beginLocalChatRequest } from '../../src/main/agents/local-model-activity.mjs'
import { resolveDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'
import { buildRaisedDelegationPolicy } from '../../src/common/agents/delegation-step-raise.mjs'
import { rebuildAgentRunProjection } from '../../src/main/agents/agent-event-projector.mjs'
import { createManagedSpawn } from '../../src/main/agents/agent-managed-spawn.mjs'
import { createSpawnStepApprover } from '../../src/main/chat/delegation-approval.mjs'
import { createAgentBudgetLimitError } from '../../src/main/moa/agent-budget-limit-report.mjs'

const done = () => ({ status: 'completed', output: 'Scripted findings.', usage: null, stagedChanges: [] })
const defer = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('a grant-backed admission keeps the provider depth hint and legacy admission keeps its saved depth cap', () => {
  const db = createSchedulerDatabase()
  try {
    const entry = makeSchedulerEntry({ depth: 3 })
    insertSchedulerOwnership(db, entry)
    const row = db.prepare('SELECT contract_json FROM agent_runs WHERE id = ?').get(entry.runId)
    const run = JSON.parse(row.contract_json)
    const grant = resolveDelegationPolicy({ tasks: [{ task_id: 'branch' }], requestedStep: 'plus_8', settingStep: 'plus_8' })
    const save = hint => db.prepare('UPDATE agent_runs SET contract_json = ? WHERE id = ?').run(JSON.stringify({ ...run,
      budgetSnapshot: { ...run.budgetSnapshot, maxDepth: 2 }, delegationPolicy: grant,
      providerCapabilitySnapshots: [{ nodeCapabilities: { maxDepthHint: hint } }] }), entry.runId)
    const scheduler = createAgentScheduler(db)
    save(2)
    assert.equal(scheduler.enqueueWithOwnership(entry, () => assert.fail('Provider cap must refuse first'), true).reason, 'max_depth')
    save(8)
    assert.equal(scheduler.enqueueWithOwnership(entry, () => assert.fail('Legacy cap must refuse first')).reason, 'max_depth')
  } finally { db.close() }
})

async function fixture(body, { providerId = 'openai' } = {}) {
  const db = createSchedulerDatabase(); seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-spawn-card-'))
  const registry = createAgentProviderRegistry()
  const role = name => ({ id: name, name, providerId, model: 'fixture', reasoningEffort: 'low' })
  const task = id => ({ task_id: id, instruction: 'Scripted fixture.', reasoning_effort: 'low' })
  let runAgent = async () => done(), routeCalls = 0
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: (...args) => runAgent(...args) }))
  const scheduler = createAgentScheduler(db, { getLocalModelLimits: () => ({ total: 1 }) })
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, scheduler,
    workspaceStorageRoot: path.join(folder, 'workspaces'), resolveChildRoute: () => {
      routeCalls++; return { role: role('child'), apiKey: '', projectFolder: folder }
    } })
  const start = ({ count = 1, approver = null, signal = null, step = 'plus_1', policyProfileId = 'high', policy = null } = {}) => {
    const tasks = Array.from({ length: count }, (_, i) => task(`initial_${i}`))
    return runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'fixture',
      rootTaskSummary: 'Fixture.', policyProfileId, spawnStepApprover: approver, abortSignal: signal,
      delegationPolicy: policy || resolveDelegationPolicy({ tasks, requestedStep: step, settingStep: step }),
      tasks: tasks.map(task => ({ task, role: role(task.task_id), apiKey: '', projectFolder: folder })) })
  }
  try { await body({ db, runtime, scheduler, start, role, folder, setAgent: fn => { runAgent = fn }, routeCalls: () => routeCalls }) }
  finally { await runtime.shutdown(); db.close(); fs.rmSync(folder, { recursive: true, force: true }) }
}

async function spawn(runtime, text = 'Child') {
  return runtime.managedAgentRuntime.spawnAgent({ owner: runtime.agentCollaborationContext, task: text, role: 'child', background: true })
}

test('a cut-off parent returns its settled child results rather than losing the completed child', async () => {
  await fixture(async f => {
    const cutoff = () => {
      const error = createAgentBudgetLimitError({ limitType: 'duration', limit: 60_000 })
      return { ...error.partialResult, status: 'budget_exceeded', error: error.message, retryable: false, usage: null }
    }
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return task.instruction === 'First' ? { ...done(), output: 'Verified child evidence.' } : cutoff()
      const first = await spawn(runtime, 'First')
      await runtime.managedAgentRuntime.waitAgent({ owner: runtime.agentCollaborationContext, targetNodeId: first.nodeId })
      await spawn(runtime, 'Second')
      return cutoff()
    })
    const result = await f.start({ step: 'plus_2' })
    const children = result.results[0].subagentResults
    assert.equal(children.agents.length, 2)
    assert.deepEqual(children.agents.map(child => child.status), ['completed', 'cut_off'])
    assert.equal(children.agents[0].text, 'Verified child evidence.')
    assert.equal(children.agents[1].stopReason, 'max_duration')
    assert.equal(children.omittedCount, 0)
  })
})

test('Deny on the initial step card keeps two granted children and refuses further spawns without another card', async () => {
  await fixture(async f => {
    let cards = 0
    const admitted = [], refused = []
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return done()
      for (const text of ['First', 'Second']) admitted.push(await spawn(runtime, text))
      for (const text of ['Third', 'Retried third']) refused.push(await spawn(runtime, text))
      return done()
    })
    const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'initial_0', reasoning_effort: 'low', effective_effort: 'low' }],
      requestedStep: 'plus_4', settingStep: 'plus_2', stepRaiseDenied: true })
    const result = await f.start({ policy, approver: async () => { cards++; return { approved: true } } })
    const state = f.runtime.runService.runAuthority.getForRun({ runId: result.runId })
    assert.equal(result.status, 'completed')
    assert.equal(admitted.length, 2)
    for (const child of admitted) assert.ok(child.nodeId)
    assert.deepEqual(refused.map(child => [child.status, child.reason]), [['rejected', 'total_limit'], ['rejected', 'total_limit']])
    assert.equal(cards, 0)
    assert.equal(state.consumedExtraAgents, 2)
    assert.equal(state.delegationPolicy.effectiveStep, 'plus_2')
    rebuildAgentRunProjection(f.db, result.runId)
    const restored = f.runtime.runService.runAuthority.getForRun({ runId: result.runId }).delegationPolicy
    assert.equal(restored.stepRaiseDenied, true)
    assert.equal(buildRaisedDelegationPolicy(restored), null)
    const binding = f.runtime.conversationRepository.getConversationBindingForNode(result.results[0].node.id)
    let followupSpawn
    f.setAgent(async (_task, _role, _key, _folder, _emit, _signal, runtime) => {
      followupSpawn = await spawn(runtime, 'Continuation child'); return done()
    })
    const followup = await f.runtime.continueConversation({ conversationId: binding.conversationId,
      text: 'Scripted follow-up.', role: f.role('initial_0'), apiKey: '', projectFolder: f.folder,
      agentRuntime: { requestHelperToolApproval: async () => { cards++; return { decision: 'approved' } } } })
    assert.equal(followupSpawn.reason, 'total_limit')
    assert.equal(cards, 0, 'a fresh approval channel cannot forget the original request decision')
    assert.equal(f.runtime.runService.runAuthority.getForRun({ runId: followup.runId }).ownerRunId, result.runId)
  })
})

test('exhausted grant asks once, releases its local lease and resumes through the local gate', async () => {
  await fixture(async f => {
    let cards = 0, releaseChat, after, resumed = false
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return done()
      const one = await spawn(runtime)
      await runtime.managedAgentRuntime.waitAgent({ owner: runtime.agentCollaborationContext, targetNodeId: one.nodeId })
      const two = await spawn(runtime)
      resumed = true
      assert.ok(two.nodeId, JSON.stringify(two))
      return done()
    })
    const result = await f.start({ approver: async ({ currentPolicy, nextPolicy, signal }) => {
      cards++
      assert.equal(currentPolicy.effectiveStep, 'plus_1'); assert.equal(nextPolicy.effectiveStep, 'plus_2')
      assert.equal(signal.aborted, false)
      const row = f.db.prepare("SELECT * FROM agent_scheduler_entries WHERE status = 'waiting'").get()
      assert.ok(row, 'the asking attempt must release its lease before showing a card')
      releaseChat = beginLocalChatRequest('ollama')
      setTimeout(() => { assert.equal(resumed, false); releaseChat() }, 30)
      return { approved: true }
    } })
    releaseChat?.()
    after = f.runtime.runService.runAuthority.getForRun({ runId: result.runId })
    assert.equal(cards, 1); assert.equal(result.status, 'completed')
    assert.equal(after.delegationPolicy.effectiveStep, 'plus_2')
    assert.equal(after.consumedExtraAgents, 2)
    assert.equal(f.scheduler.list().length, 0)
  }, { providerId: 'ollama' })
})

test('siblings share one pending decision at a revision and the next exhausted step asks again', async () => {
  await fixture(async f => {
    const ready = defer(), card = defer()
    let arrivals = 0, cards = 0
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (!task.task_id.startsWith('initial_')) return done()
      if (task.task_id === 'initial_0') assert.ok((await spawn(runtime, 'First')).nodeId)
      if (++arrivals === 2) ready.resolve()
      await ready.promise
      const result = await spawn(runtime, 'Sibling')
      assert.ok(result.nodeId, JSON.stringify(result))
      return done()
    })
    const result = await f.start({ count: 2, approver: async ({ nextPolicy }) => {
      cards++
      if (cards === 1) { assert.equal(nextPolicy.effectiveStep, 'plus_2'); setTimeout(card.resolve, 20); await card.promise }
      else assert.equal(nextPolicy.effectiveStep, 'plus_4')
      return { approved: true }
    } })
    assert.equal(cards, 2, 'one shared plus_2 card, then one plus_4 card after its last slot was consumed')
    assert.equal(f.runtime.runService.runAuthority.getForRun({ runId: result.runId }).consumedExtraAgents, 3)
  })
})

test('Deny and an unavailable approver keep the refusal; Off and depth limits never ask', async () => {
  for (const kind of ['deny', 'unavailable', 'off', 'depth']) await fixture(async f => {
    let cards = 0
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id === 'initial_0') {
        if (kind !== 'off') {
          const first = await spawn(runtime)
          assert.ok(first.nodeId)
          if (kind === 'depth') return done()
        }
        const result = await spawn(runtime)
        assert.equal(result.status, 'rejected')
      } else if (kind === 'depth') assert.equal((await spawn(runtime)).reason, 'max_levels')
      return done()
    })
    await f.start({ step: kind === 'off' ? 'off' : 'plus_1', approver: kind === 'unavailable' ? null : async () => {
      cards++; return { approved: false, denyReason: 'user_denied' }
    } })
    assert.equal(cards, kind === 'deny' ? 1 : 0)
  })
})

test('a late Allow after cancellation cannot raise authority or start another child', async () => {
  await fixture(async f => {
    const asked = defer(), answer = defer(), controller = new AbortController()
    let ownerRun
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return done()
      ownerRun = runtime.agentCollaborationContext.runId
      await spawn(runtime)
      const result = await spawn(runtime)
      assert.equal(result.status, 'rejected')
      return done()
    })
    const result = f.start({ signal: controller.signal, approver: async ({ signal }) => {
      asked.resolve(signal); return answer.promise
    } })
    const signal = await asked.promise
    controller.abort('Fixture stop')
    await result
    assert.equal(signal.aborted, true)
    answer.resolve({ approved: true }); await wait(10)
    const state = f.runtime.runService.runAuthority.getForRun({ runId: ownerRun })
    assert.equal(state.authorityRevision, 1); assert.equal(state.consumedExtraAgents, 1)
  })
})

test('parallel calls by one asking attempt share its suspension and a concurrent revision is reread', async () => {
  await fixture(async f => {
    let cards = 0
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return done()
      await spawn(runtime)
      const children = await Promise.all([spawn(runtime, 'Parallel A'), spawn(runtime, 'Parallel B')])
      assert.ok(children.every(child => child.nodeId), JSON.stringify(children))
      return done()
    })
    const result = await f.start({ approver: async ({ currentPolicy }) => {
      cards++
      if (cards === 1) {
        const { id: runId } = f.db.prepare('SELECT id FROM agent_runs LIMIT 1').get()
        f.runtime.runService.runAuthority.updateDelegationPolicy({ runId, delegationPolicy: buildRaisedDelegationPolicy(currentPolicy) })
      }
      return { approved: true }
    } })
    assert.equal(result.status, 'completed')
    const state = f.runtime.runService.runAuthority.getForRun({ runId: result.runId })
    assert.equal(cards, 2)
    assert.equal(state.authorityRevision, 3, 'the concurrent revision is not applied twice')
    assert.equal(state.consumedExtraAgents, 3)
  })
})

test('an active conversation continuation uses the current approval channel and the original grant', async () => {
  await fixture(async f => {
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id === 'initial_0') assert.ok((await spawn(runtime)).nodeId)
      return done()
    })
    const original = await f.start()
    const originalNode = original.results[0].node
    const binding = f.runtime.conversationRepository.getConversationBindingForNode(originalNode.id)
    let cards = 0
    f.setAgent(async (_task, role, _key, _folder, _emit, _signal, runtime) => {
      if (role.name === 'initial_0') {
        const child = await spawn(runtime, 'Continuation child')
        assert.ok(child.nodeId, JSON.stringify(child))
      }
      return done()
    })
    const result = await f.runtime.continueConversation({ conversationId: binding.conversationId,
      text: 'Scripted follow-up.', role: f.role('initial_0'), apiKey: '', projectFolder: f.folder,
      agentRuntime: { requestHelperToolApproval: async request => {
        cards++; assert.equal(request.toolInput.next_extra_agents, 2); return { decision: 'approved' }
      } } })
    assert.equal(result.status, 'completed', JSON.stringify({ result, cards,
      authority: f.runtime.runService.runAuthority.getForRun({ runId: result.runId }) }))
    const state = f.runtime.runService.runAuthority.getForRun({ runId: result.runId })
    assert.equal(state.ownerRunId, original.runId)
    assert.equal(state.consumedExtraAgents, 2); assert.equal(cards, 1)
    assert.equal(state.authorityRevision, 2)
    rebuildAgentRunProjection(f.db, original.runId)
    assert.deepEqual(f.runtime.runService.runAuthority.getForRun({ runId: result.runId }), state)
    assert.throws(() => f.runtime.eventStore.append({
      runId: original.runId, nodeId: f.runtime.repository.getRunGraph(original.runId).run.rootNodeId,
      parentNodeId: null, attemptId: null, providerEventId: null, providerCorrelationKey: null,
      kind: 'agent_run_delegation_updated', idempotencyKey: 'fixture:late-raise',
      payload: { delegationPolicy: buildRaisedDelegationPolicy(state.delegationPolicy), sourceRunId: result.runId }, createdAt: Date.now(),
    }), /finalized run/)
  })
})

test('a failure after admission never retries a child or asks for more slots', async () => {
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'branch', reasoning_effort: 'low' }],
    requestedStep: 'plus_1', settingStep: 'plus_1' })
  let consumed = 0, spawned = 0, cards = 0
  const node = { id: 'parent', status: 'running', roleLabel: 'Parent' }
  const owner = { runId: 'run', nodeId: 'parent', attemptId: 'attempt' }
  const spawnAgent = createManagedSpawn({
    requireOwner: () => ({ node, graph: { run: { status: 'running' } }, attempt: { status: 'running' } }),
    executionInputs: new Map([['parent', { role: { reasoningEffort: 'low' }, task: { task_id: 'branch' } }]]),
    runPolicies: new Map([['run', { delegation: policy }]]), runRouteResolvers: new Map(),
    runAuthority: { getForRun: () => ({ delegationPolicy: policy, consumedExtraAgents: consumed }),
      getParticipantForNode: () => ({ logicalDepth: 1, branchTaskId: 'branch' }) },
    resolveChildRoute: () => ({ role: { reasoningEffort: 'low' } }), idFactory: () => 'task',
    spawnChild: () => { consumed++; spawned++; throw new Error('Fixture activation failed after admission') },
    requestRaise: async () => { cards++; return true },
  })
  await assert.rejects(spawnAgent({ owner, task: 'Fixture', reasoningEffort: 'low' }), /activation failed/)
  assert.equal(spawned, 1); assert.equal(cards, 0)
})

test('a lost admission race is retried once, then reported instead of looping', async () => {
  const policy = resolveDelegationPolicy({ tasks: [{ task_id: 'branch', reasoning_effort: 'low' }],
    requestedStep: 'plus_1', settingStep: 'plus_1' })
  let tries = 0
  const node = { id: 'parent', status: 'running', roleLabel: 'Parent' }
  const owner = { runId: 'run', nodeId: 'parent', attemptId: 'attempt' }
  // The precheck keeps seeing a free slot while the queue transaction keeps refusing.
  const spawnAgent = createManagedSpawn({
    requireOwner: () => ({ node, graph: { run: { status: 'running' } }, attempt: { status: 'running' } }),
    executionInputs: new Map([['parent', { role: { reasoningEffort: 'low' }, task: { task_id: 'branch' } }]]),
    runPolicies: new Map([['run', { delegation: policy }]]), runRouteResolvers: new Map(),
    runAuthority: { getForRun: () => ({ delegationPolicy: policy, consumedExtraAgents: 0 }),
      getParticipantForNode: () => ({ logicalDepth: 1, branchTaskId: 'branch' }) },
    resolveChildRoute: () => ({ role: { reasoningEffort: 'low' } }), idFactory: () => 'task',
    spawnChild: () => { tries++; throw Object.assign(new Error('admission refused'), { code: 'AGENT_RUN_DELEGATION_ADMISSION_REJECTED', reason: 'total_limit' }) },
    requestRaise: async () => true,
  })
  await assert.rejects(spawnAgent({ owner, task: 'Fixture', reasoningEffort: 'low' }), /admission refused/)
  assert.equal(tries, 2)
})

test('an approved higher step enables its extra logical level even with a smaller saved capacity profile', async () => {
  await fixture(async f => {
    let cards = 0, nested = false
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id === 'initial_0') {
        for (let i = 0; i < 4; i++) assert.ok((await spawn(runtime, 'First level')).nodeId)
        assert.ok((await spawn(runtime, 'Nest once')).nodeId)
      } else if (task.instruction === 'Nest once') {
        const child = await spawn(runtime, 'Nested result')
        assert.ok(child.nodeId, JSON.stringify(child)); nested = true
      }
      return done()
    })
    const result = await f.start({ step: 'plus_4', policyProfileId: 'conservative', approver: async () => {
      cards++; return { approved: true }
    } })
    assert.equal(result.status, 'completed', JSON.stringify(result))
    assert.equal(cards, 1); assert.equal(nested, true, JSON.stringify(f.runtime.repository.getRunGraph(result.runId).nodes.map(
      node => ({ depth: node.depth, status: node.status, error: node.errorSummary }))))
    assert.equal(f.runtime.runService.runAuthority.getForRun({ runId: result.runId }).consumedExtraAgents, 6)
  })
})

test('Deny sticks for that step: a later over-limit spawn is refused without a second card', async () => {
  await fixture(async f => {
    let cards = 0
    const refusals = []
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return done()
      assert.ok((await spawn(runtime)).nodeId)
      for (const text of ['Second', 'Third']) refusals.push(await spawn(runtime, text))
      return done()
    })
    const result = await f.start({ approver: async () => { cards++; return { approved: false, denyReason: 'user_denied' } } })
    assert.equal(result.status, 'completed')
    assert.deepEqual(refusals.map(row => row.status), ['rejected', 'rejected'])
    for (const row of refusals) {
      assert.equal(row.reason, 'total_limit')
      assert.equal(row.denyReason, 'user_denied')
      assert.match(row.message, /user chose not to allow more subagents/i)
    }
    assert.equal(cards, 1)
    assert.equal(f.runtime.runService.runAuthority.getForRun({ runId: result.runId }).authorityRevision, 1)
  })
})

test("a raise within the user's subagent setting applies without a card; above it the card asks", async () => {
  for (const settingStep of ['plus_2', 'plus_1', 'off']) await fixture(async f => {
    let cards = 0, second
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id !== 'initial_0') return done()
      assert.ok((await spawn(runtime)).nodeId)
      second = await spawn(runtime, 'Second')
      return done()
    })
    const approver = createSpawnStepApprover(async () => { cards++; return { decision: 'denied', denyReason: 'user_denied' } }, { settingStep })
    const result = await f.start({ approver })
    const state = f.runtime.runService.runAuthority.getForRun({ runId: result.runId })
    if (settingStep === 'plus_2') {
      assert.ok(second.nodeId, JSON.stringify(second))
      assert.equal(cards, 0); assert.equal(state.delegationPolicy.effectiveStep, 'plus_2')
    } else {
      assert.equal(second.status, 'rejected')
      assert.equal(cards, 1, `${settingStep}: a step above the setting still asks`)
      assert.equal(state.delegationPolicy.effectiveStep, 'plus_1')
    }
  })
})


test('a concurrent wait_agent finishes before the same attempt asks its spawn question', async () => {
  await fixture(async f => {
    let cards = 0, childFinished = false
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id === 'initial_0') {
        const first = await spawn(runtime)
        const [, second] = await Promise.all([
          runtime.managedAgentRuntime.waitAgent({ owner: runtime.agentCollaborationContext, targetNodeId: first.nodeId }),
          spawn(runtime, 'Second child'),
        ])
        assert.ok(second.nodeId, JSON.stringify(second))
      } else if (task.instruction === 'Child') { await wait(20); childFinished = true }
      return done()
    })
    const result = await f.start({ approver: async () => {
      assert.equal(childFinished, true); cards++; return { approved: true }
    } })
    assert.equal(result.status, 'completed'); assert.equal(cards, 1)
  })
})

test('an unanswered or unavailable card is not remembered as a user Deny', async () => {
  for (const denyReason of ['timeout', 'approval_unavailable', 'cancelled']) await fixture(async f => {
    let cards = 0
    f.setAgent(async (task, _role, _key, _folder, _emit, _signal, runtime) => {
      if (task.task_id === 'initial_0') {
        await spawn(runtime)
        assert.equal((await spawn(runtime)).status, 'rejected')
        assert.ok((await spawn(runtime)).nodeId)
      }
      return done()
    })
    const result = await f.start({ approver: async () => (++cards === 1
      ? { approved: false, denyReason } : { approved: true }) })
    assert.equal(result.status, 'completed'); assert.equal(cards, 2)
  })
})
