import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAgentScheduler } from '../../src/main/agents/agent-scheduler.mjs'
import { createManagedPump } from '../../src/main/agents/agent-managed-pump.mjs'
import { beginLocalChatRequest, localChatSlotCount, createLocalQueueClock, startLocalAwareTimeout } from '../../src/main/agents/local-model-activity.mjs'
import { executeProviderModelStream } from '../../src/main/chat/chat-stream-model-step.mjs'
import { createSchedulerDatabase, insertSchedulerOwnership, makeSchedulerEntry } from '../helpers/agent-scheduler-fixtures.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { projectAgentRunGraph } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'

test.after(closeViteSsrLoader)

function fixture() {
  const db = createSchedulerDatabase()
  let limits = { total: 1, agents: 0, subagents: 0 }
  let now = 2000
  let limitReads = 0
  const scheduler = createAgentScheduler(db, { now: () => now, getLocalModelLimits: () => { limitReads++; return limits } })
  function add(id, providerId, depth = 1) {
    const entry = makeSchedulerEntry({ nodeId: id, attemptId: `attempt_${id}`, runId: `run_${id}`,
      parentNodeId: `root_${id}`, providerId, depth })
    insertSchedulerOwnership(db, entry)
    assert.equal(scheduler.enqueue(entry).admitted, true)
    return entry
  }
  return { db, scheduler, add, setLimits: next => { limits = next }, setNow: next => { now = next }, limitReads: () => limitReads }
}

test('one claim pass reads local limits once for many candidates and the next pass sees changed settings', () => {
  const f = fixture()
  const release = beginLocalChatRequest('ollama')
  try {
    for (let index = 0; index < 20; index++) f.add(`queued_${index}`, index % 2 ? 'lmstudio' : 'ollama')
    const cloud = f.add('cloud_only', 'openai')
    assert.equal(f.scheduler.claimNext().attemptId, cloud.attemptId)
    assert.equal(f.limitReads(), 1, 'the blocked candidates share one normalized settings snapshot')
    assert.equal(f.scheduler.claimNext(), null)
    assert.equal(f.limitReads(), 2, 'a polling pass reuses its own snapshot')
    f.setLimits({ total: 2, agents: 0, subagents: 0 })
    assert.ok(f.scheduler.claimNext())
    assert.equal(f.limitReads(), 3, 'the changed cap applies on the very next pass')
  } finally { release(); f.db.close() }
  const cloudOnly = fixture()
  try {
    cloudOnly.add('cloud', 'openai')
    assert.ok(cloudOnly.scheduler.claimNext())
    assert.equal(cloudOnly.limitReads(), 0, 'cloud-only passes do not normalize local settings')
  } finally { cloudOnly.db.close() }
})

test('local leases share the total across runs and providers; cloud work passes a blocked local entry', () => {
  const f = fixture()
  try {
    const first = f.add('one', 'ollama')
    const second = f.add('two', 'lmstudio')
    const cloud = f.add('cloud', 'openai')
    assert.equal(f.scheduler.claimNext().attemptId, first.attemptId)
    assert.equal(f.scheduler.claimNext().attemptId, cloud.attemptId)
    assert.equal(f.scheduler.claimNext(), null, 'second local model must stay queued')
    assert.equal(f.scheduler.get(second.attemptId).status, 'queued')
    f.scheduler.complete(first.attemptId)
    assert.equal(f.scheduler.claimNext().attemptId, second.attemptId)
  } finally { f.db.close() }
})

test('queued work observes lowered and separate local limits without preempting existing leases', () => {
  const f = fixture()
  try {
    f.setLimits({ total: 0, agents: 1, subagents: 1 })
    const agent = f.add('agent', 'ollama')
    const sub = f.add('sub', 'lmstudio', 2)
    const next = f.add('next', 'ollama')
    assert.equal(f.scheduler.claimNext().attemptId, agent.attemptId)
    assert.equal(f.scheduler.claimNext().attemptId, sub.attemptId)
    assert.equal(f.scheduler.claimNext(), null)
    f.setLimits({ total: 1, agents: 0, subagents: 0 })
    assert.equal(f.scheduler.get(agent.attemptId).status, 'leased')
    f.scheduler.complete(agent.attemptId)
    assert.equal(f.scheduler.claimNext(), null, 'subagent still holds the lowered total')
    f.scheduler.complete(sub.attemptId)
    assert.equal(f.scheduler.claimNext().attemptId, next.attemptId)
  } finally { f.db.close() }
})

test('a managed pump waits for a local slot even when it owns no running execution', async () => {
  let free = false, finished = false
  const pump = createManagedPump({ activeExecutions: new Map(), canWaitForSlot: () => !free,
    claimNext: () => free && !finished ? {} : null, launch: () => { finished = true } })
  const result = pump.pumpUntil(() => finished)
  setTimeout(() => { free = true; pump.wake() }, 10)
  await result
  assert.equal(finished, true)
})

test('main-chat streaming holds a local slot, releases on completion/error/abort, and never waits', async () => {
  const f = fixture()
  try {
    const entry = f.add('chatblocked', 'lmstudio')
    const release = beginLocalChatRequest('ollama')
    assert.equal(f.scheduler.claimNext(), null)
    release(); release()
    assert.equal(f.scheduler.claimNext().attemptId, entry.attemptId)
    f.scheduler.complete(entry.attemptId)
    for (const outcome of ['success', 'error', 'abort']) {
      const controller = new AbortController()
      const invoke = () => executeProviderModelStream({ providerId: 'ollama', options: { abortSignal: controller.signal },
        history: [{ role: 'user', content: 'Scripted fixture' }],
        createStreamWithTools: async () => {
          assert.equal(localChatSlotCount(), 1, 'the real root stream must reserve before calling the provider')
          if (outcome === 'abort') { controller.abort(); assert.equal(localChatSlotCount(), 0) }
          if (outcome === 'error') throw new Error('scripted provider failure')
          return { text: 'Done', toolCalls: [], stopReason: 'stop' }
        } })
      if (outcome === 'error') await assert.rejects(invoke, /scripted provider failure/)
      else await invoke()
      assert.equal(localChatSlotCount(), 0)
    }
  } finally { f.db.close() }
})

test('pure queue waits pause the delegation deadline but productive time still exhausts it', () => {
  let now = 0, expired = false
  const clock = createLocalQueueClock(() => now)
  const stop = startLocalAwareTimeout(clock, 10000, () => { expired = true }, () => now)
  try {
    clock.setWaiting(true); now = 100000; clock.setWaiting(false)
    assert.equal(clock.waitedMs(), 100000)
    assert.equal(expired, false)
    now += 10001; clock.setWaiting(true)
    assert.equal(expired, true)
  } finally { stop() }
})

test('a real managed run waits without failing, exposes its reason live and after projection, then starts', async () => {
  const db = createSchedulerDatabase()
  seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-local-slot-'))
  const registry = createAgentProviderRegistry()
  let starts = 0
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => {
    starts += 1
    return { status: 'completed', output: 'Scripted findings', usage: null, stagedChanges: [] }
  } }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'workspaces'),
    scheduler: createAgentScheduler(db, { getLocalModelLimits: () => ({ total: 1 }) }) })
  const release = beginLocalChatRequest('ollama')
  let result
  try {
    result = runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'local_fixture',
      rootTaskSummary: 'Scripted local model check', tasks: [{ projectFolder: folder, apiKey: '',
        task: { task_id: 'helper', instruction: 'Return findings', injected_context: 'Scripted fixture' },
        role: { id: 'helper', name: 'helper', providerId: 'ollama', model: 'fixture' } }] })
    const deadline = Date.now() + 5000
    let graph
    while (Date.now() < deadline) {
      const row = db.prepare('SELECT id FROM agent_runs LIMIT 1').get()
      graph = row && runtime.repository.getRunGraph(row.id)
      if (graph?.nodes.some(node => node.metadata?.localModelWaitReason)) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(starts, 0)
    const child = graph.nodes.find(node => node.parentNodeId)
    assert.equal(child.metadata.localModelWaitReason, 'local_model_total')
    assert.equal(projectAgentRunGraph(graph).nodes.find(node => node.id === child.id).localModelWaitReason, 'local_model_total')
    const { default: appStore } = await ssrLoadRendererModule('/store/useAppStore.js')
    const { default: agentStore } = await ssrLoadRendererModule('/store/useAgentRunStore.js')
    const { default: Panel } = await ssrLoadRendererModule('/components/agents/AgentNavigatorPanel.jsx')
    appStore.setState({ activeProjectId: 'project_01', activeThreadId: 'thread_01' })
    agentStore.getState().hydrateRun(projectAgentRunGraph(graph))
    Object.assign(appStore.getInitialState(), appStore.getState())
    Object.assign(agentStore.getInitialState(), agentStore.getState())
    assert.match(renderToStaticMarkup(React.createElement(Panel)), /Waiting for a free local model/)
    release()
    await result
    assert.equal(starts, 1)
    assert.equal(runtime.repository.getRunGraph(graph.run.id).nodes.find(node => node.id === child.id).metadata.localModelWaitReason, null)
  } finally {
    release()
    await result?.catch(() => {})
    await runtime.shutdown()
    db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})

test('waiting-only elapsed time does not exhaust admission duration; productive elapsed time still does', () => {
  const f = fixture()
  const release = beginLocalChatRequest('ollama')
  try {
    f.add('paused', 'ollama')
    assert.equal(f.scheduler.claimNext(), null)
    f.setNow(200000)
    // The new entry is in the same run, whose entire elapsed interval was capacity waiting.
    const sibling = makeSchedulerEntry({ nodeId: 'sibling', attemptId: 'attempt_sibling', runId: 'run_paused',
      parentNodeId: 'root_paused', providerId: 'ollama' })
    insertSchedulerOwnership(f.db, sibling)
    assert.equal(f.scheduler.enqueue(sibling).admitted, true)
    release()
    assert.ok(f.scheduler.claimNext())
    f.setNow(300000)
    const later = { ...sibling, nodeId: 'late', attemptId: 'attempt_late' }
    insertSchedulerOwnership(f.db, later)
    assert.equal(f.scheduler.enqueue(later).reason, 'duration_budget')
  } finally { release(); f.db.close() }
})
