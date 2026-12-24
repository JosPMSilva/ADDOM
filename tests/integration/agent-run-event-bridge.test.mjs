import assert from 'node:assert/strict'
import test from 'node:test'

import {
  hydrateAgentNodeTranscript,
  registerAgentRunEventBridge,
} from '../../src/renderer/components/chat/chat-event-bridge-agents.mjs'
import useAgentRunStore from '../../src/renderer/store/useAgentRunStore.js'
import { AGENT_EVENT_BATCH_MS } from '../../src/renderer/store/agents/agent-run-event-batcher.mjs'

function snapshot(lastRunSequence = 0) {
  return {
    schemaVersion: 1,
    run: {
      id: 'run_01',
      projectId: 'project_01',
      threadId: 'thread_01',
      rootNodeId: 'node_root',
      status: 'running',
      lastRunSequence,
    },
    nodes: [{
      id: 'node_root',
      runId: 'run_01',
      parentNodeId: null,
      rootNodeId: 'node_root',
      roleLabel: 'Primary agent',
      taskSummary: 'Coordinate work',
      depth: 0,
      branchPath: ['node_root'],
      status: 'running',
      childCount: 0,
      resultSummary: 'Summary is available before transcript detail.',
      errorSummary: null,
    }],
    attempts: [],
    approvals: [],
    artifacts: [],
    workspaces: [],
    mergeQueue: [],
    lastRunSequence,
    nodeSequences: { node_root: lastRunSequence },
  }
}

function appStore() {
  let state = { activeProjectId: 'project_01', activeThreadId: 'thread_01' }
  const listeners = new Set()
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(next) {
      const previous = state
      state = { ...state, ...next }
      for (const listener of listeners) listener(state, previous)
    },
  }
}

test('agent event bridge hydrates once and batches a 100-event burst into bounded store updates', async () => {
  useAgentRunStore.getState().reset()
  let liveCallback = null
  let getCalls = 0
  const api = {
    async list() {
      return { runs: [{ id: 'run_01' }] }
    },
    async get() {
      getCalls += 1
      return snapshot(getCalls === 1 ? 0 : 100)
    },
    async subscribe(_scope, callback) {
      liveCallback = callback
      return async () => {}
    },
  }
  const app = appStore()
  const cleanup = registerAgentRunEventBridge({
    agentRunsApi: api,
    useAppStore: app,
    useAgentRunStore,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  assert.equal(getCalls, 1)
  assert.equal(typeof liveCallback, 'function')

  let notifications = 0
  const unsubscribeStore = useAgentRunStore.subscribe(() => {
    notifications += 1
  })
  for (let sequence = 1; sequence <= 100; sequence += 1) {
    liveCallback({
      eventId: `event_${sequence}`,
      runId: 'run_01',
      nodeId: 'node_root',
      runSequence: sequence,
      nodeSequence: sequence,
      kind: 'agent_commentary_delta',
      payload: { delta: `chunk ${sequence}` },
      createdAt: sequence,
    })
  }
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))

  assert.equal(useAgentRunStore.getState().lastSequenceByRun.run_01, 100)
  assert.equal(notifications, 1)
  unsubscribeStore()
  cleanup()
})

test('agent event bridge reconciles a sequence gap from an authoritative snapshot', async () => {
  useAgentRunStore.getState().reset()
  useAgentRunStore.getState().hydrateRun(snapshot(10))
  let getCalls = 0
  let liveCallback = null
  const api = {
    async list() {
      return { runs: [{ id: 'run_01' }] }
    },
    async get() {
      getCalls += 1
      return snapshot(getCalls === 1 ? 10 : 13)
    },
    async subscribe(_scope, callback) {
      liveCallback = callback
      return async () => {}
    },
  }
  const cleanup = registerAgentRunEventBridge({
    agentRunsApi: api,
    useAppStore: appStore(),
    useAgentRunStore,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  liveCallback({
    eventId: 'event_13',
    runId: 'run_01',
    nodeId: 'node_root',
    runSequence: 13,
    nodeSequence: 13,
    kind: 'agent_commentary_delta',
    payload: { delta: 'after gap' },
    createdAt: 13,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))

  const state = useAgentRunStore.getState()
  assert.equal(getCalls, 2)
  assert.equal(state.lastSequenceByRun.run_01, 13)
  assert.equal(state.gapByRun.run_01, undefined)
  cleanup()
})

test('gap reconciliation retains the final events received while its snapshot is loading', async () => {
  useAgentRunStore.getState().reset()
  let callback, resolveSnapshot, getCalls = 0
  const api = {
    async list() { return {runs:[{id:'run_01'}]} },
    async get() {
      if (++getCalls === 1) return snapshot(10)
      return new Promise(resolve => { resolveSnapshot = resolve })
    },
    async subscribe(_scope, handler) { callback = handler; return async () => {} },
  }
  const cleanup = registerAgentRunEventBridge({agentRunsApi:api,useAppStore:appStore(),useAgentRunStore})
  try {
    await new Promise(resolve => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
    const emit = (sequence,status) => callback({eventId:`pending-${sequence}`,runId:'run_01',nodeId:'node_root',runSequence:sequence,nodeSequence:sequence,
      kind:'agent_status_changed',payload:{entity:'node',snapshot:{...snapshot().nodes[0],status}},createdAt:sequence})
    emit(13,'waiting')
    await new Promise(resolve => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
    assert.equal(typeof resolveSnapshot,'function')
    emit(14,'completed')
    await new Promise(resolve => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
    resolveSnapshot(snapshot(12))
    await new Promise(resolve => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
    const state=useAgentRunStore.getState()
    assert.equal(state.lastSequenceByRun.run_01,14)
    assert.equal(state.nodesById.node_root.status,'completed')
    assert.equal(state.pendingEventsByRun.run_01,undefined)
    assert.equal(state.gapByRun.run_01,undefined)
  } finally { cleanup() }
})

test('transcript hydration publishes node summary before requesting the first detail page', async () => {
  useAgentRunStore.getState().reset()
  const order = []
  await hydrateAgentNodeTranscript({
    agentRunsApi: {
      async get() {
        order.push('snapshot')
        return snapshot(2)
      },
      async getTranscriptPage() {
        order.push('transcript')
        return {
          items: [{ id: 'segment_1', content: 'Detailed transcript' }],
          hasMore: false,
          nextCursor: null,
        }
      },
    },
    scope: {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: 'run_01',
      nodeId: 'node_root',
    },
    useAgentRunStore,
    onSummary(summary) {
      order.push(`summary:${summary.resultSummary}`)
    },
  })

  assert.deepEqual(order, [
    'snapshot',
    'summary:Summary is available before transcript detail.',
    'transcript',
  ])
  assert.deepEqual(
    useAgentRunStore.getState().transcriptByNode['run_01:node_root'].itemIds,
    ['segment_1'],
  )
})

test('node transcript hydration keeps a bounded detail window', () => {
  useAgentRunStore.getState().reset()
  useAgentRunStore.getState().hydrateRun(snapshot(600))
  useAgentRunStore.getState().applyTranscriptPage({
    runId: 'run_01',
    nodeId: 'node_root',
    items: Array.from({ length: 600 }, (_, index) => ({
      id: `segment_${index + 1}`,
      nodeSequence: index + 1,
      content: `chunk ${index + 1}`,
    })),
    hasMore: false,
    nextCursor: null,
  })

  const transcript = useAgentRunStore.getState().transcriptByNode['run_01:node_root']
  assert.equal(transcript.itemIds.length, 500)
  assert.equal(transcript.itemIds[0], 'segment_101')
  assert.equal(Object.keys(transcript.itemsById).length, 500)
})

test('agent event bridge never lists with blank projectId or threadId across boot and transitions', async () => {
  useAgentRunStore.getState().reset()
  const listScopes = []
  const app = appStore()
  app.set({ activeProjectId: null, activeThreadId: null })
  const api = {
    async list(scope) {
      listScopes.push({
        projectId: String(scope?.projectId || ''),
        threadId: String(scope?.threadId || ''),
      })
      return { runs: [] }
    },
    async get() {
      return snapshot(0)
    },
    async subscribe() {
      return async () => {}
    },
  }
  const cleanup = registerAgentRunEventBridge({
    agentRunsApi: api,
    useAppStore: app,
    useAgentRunStore,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  app.set({ activeProjectId: 'project_01', activeThreadId: null })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  app.set({ activeProjectId: 'project_01', activeThreadId: 'thread_01' })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  app.set({ activeProjectId: null, activeThreadId: null })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))

  assert.ok(listScopes.length >= 1)
  for (const scope of listScopes) {
    assert.ok(scope.projectId, `list called with blank projectId: ${JSON.stringify(scope)}`)
    assert.ok(scope.threadId, `list called with blank threadId: ${JSON.stringify(scope)}`)
  }
  assert.deepEqual(listScopes.at(-1), { projectId: 'project_01', threadId: 'thread_01' })
  cleanup()
})

test('agent event bridge keeps list/get/subscribe on a frozen scope when activate overlaps', async () => {
  useAgentRunStore.getState().reset()
  let releaseList = null
  const listWait = new Promise((resolve) => {
    releaseList = resolve
  })
  const listScopes = []
  const getScopes = []
  const subscribeScopes = []
  const app = appStore()
  const api = {
    async list(scope) {
      listScopes.push({
        projectId: String(scope?.projectId || ''),
        threadId: String(scope?.threadId || ''),
      })
      await listWait
      return { runs: [{ id: 'run_01' }] }
    },
    async get(scope) {
      getScopes.push({
        projectId: String(scope?.projectId || ''),
        threadId: String(scope?.threadId || ''),
        runId: String(scope?.runId || ''),
      })
      return snapshot(1)
    },
    async subscribe(scope) {
      subscribeScopes.push({
        projectId: String(scope?.projectId || ''),
        threadId: String(scope?.threadId || ''),
      })
      return async () => {}
    },
  }
  const cleanup = registerAgentRunEventBridge({
    agentRunsApi: api,
    useAppStore: app,
    useAgentRunStore,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  assert.equal(listScopes.length, 1)

  app.set({ activeProjectId: '', activeThreadId: '' })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  releaseList()
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))

  for (const scope of listScopes) {
    assert.equal(scope.projectId, 'project_01')
    assert.equal(scope.threadId, 'thread_01')
  }
  // Superseded activate must abort after list — never follow up with blank get/subscribe.
  for (const scope of [...getScopes, ...subscribeScopes]) {
    assert.equal(scope.projectId, 'project_01')
    assert.equal(scope.threadId, 'thread_01')
  }
  assert.equal(getScopes.length, 0)
  assert.equal(subscribeScopes.length, 0)
  cleanup()
})

test('agent event bridge reconcile uses a frozen scope and skips blank or drifted scopes', async () => {
  useAgentRunStore.getState().reset()
  useAgentRunStore.getState().hydrateRun(snapshot(10))
  let releaseGet = null
  const getWait = new Promise((resolve) => {
    releaseGet = resolve
  })
  const getScopes = []
  let liveCallback = null
  const app = appStore()
  const api = {
    async list() {
      return { runs: [{ id: 'run_01' }] }
    },
    async get(scope) {
      getScopes.push({
        projectId: String(scope?.projectId || ''),
        threadId: String(scope?.threadId || ''),
        runId: String(scope?.runId || ''),
      })
      if (getScopes.length === 1) return snapshot(10)
      await getWait
      return snapshot(13)
    },
    async subscribe(_scope, callback) {
      liveCallback = callback
      return async () => {}
    },
  }
  const cleanup = registerAgentRunEventBridge({
    agentRunsApi: api,
    useAppStore: app,
    useAgentRunStore,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  liveCallback({
    eventId: 'event_13',
    runId: 'run_01',
    nodeId: 'node_root',
    runSequence: 13,
    nodeSequence: 13,
    kind: 'agent_commentary_delta',
    payload: { delta: 'after gap' },
    createdAt: 13,
  })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  assert.equal(getScopes.length, 2)

  app.set({ activeProjectId: '', activeThreadId: '' })
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))
  releaseGet()
  await new Promise((resolve) => setTimeout(resolve, AGENT_EVENT_BATCH_MS + 10))

  for (const scope of getScopes) {
    assert.equal(scope.projectId, 'project_01')
    assert.equal(scope.threadId, 'thread_01')
  }
  assert.equal(useAgentRunStore.getState().lastSequenceByRun.run_01, 10)
  cleanup()
})

function runSnapshot(runId, threadId, status = 'completed') {
  const base = snapshot(1)
  return {
    ...base,
    run: { ...base.run, id: runId, threadId, rootNodeId: `${runId}_root`, status },
    nodes: base.nodes.map((node) => ({ ...node, id: `${runId}_root`, runId, rootNodeId: `${runId}_root`, status })),
    nodeSequences: { [`${runId}_root`]: 1 },
  }
}

test('opening a thread hydrates all its runs in one store update, from the paged snapshot call when offered', async () => {
  useAgentRunStore.getState().reset()
  const calls = []
  const api = {
    async listSnapshotsForThread(scope) {
      calls.push(['snapshots', scope.threadId, scope.cursor])
      // Two pages, as a thread with more runs than one page holds.
      return scope.cursor == null
        ? { schemaVersion: 1, runs: [runSnapshot('run_a', scope.threadId)], hasMore: true, nextCursor: 'page_2' }
        : { schemaVersion: 1, runs: [runSnapshot('run_b', scope.threadId)], hasMore: false, nextCursor: null }
    },
    async list() { calls.push(['list']); return { runs: [] } },
    async get() { calls.push(['get']); return null },
    async subscribe() { return async () => {} },
  }
  let notifications = 0
  const unsubscribeStore = useAgentRunStore.subscribe(() => { notifications += 1 })
  const cleanup = registerAgentRunEventBridge({ agentRunsApi: api, useAppStore: appStore(), useAgentRunStore })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(calls, [['snapshots', 'thread_01', null], ['snapshots', 'thread_01', 'page_2']])
  assert.equal(notifications, 1)
  assert.deepEqual(Object.keys(useAgentRunStore.getState().runsById).sort(), ['run_a', 'run_b'])
  unsubscribeStore()
  cleanup()
})

test('without the snapshot call the bridge lists and reads each run, still in one store update', async () => {
  useAgentRunStore.getState().reset()
  const api = {
    async list() { return { runs: [{ id: 'run_a' }, { id: 'run_b' }] } },
    async get({ runId, threadId }) { return runSnapshot(runId, threadId) },
    async subscribe() { return async () => {} },
  }
  let notifications = 0
  const unsubscribeStore = useAgentRunStore.subscribe(() => { notifications += 1 })
  const cleanup = registerAgentRunEventBridge({ agentRunsApi: api, useAppStore: appStore(), useAgentRunStore })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(notifications, 1)
  assert.deepEqual(Object.keys(useAgentRunStore.getState().runsById).sort(), ['run_a', 'run_b'])
  unsubscribeStore()
  cleanup()
})

test('runs of threads outside the recent scopes leave memory unless one is still running', () => {
  useAgentRunStore.getState().reset()
  const store = useAgentRunStore.getState()
  store.hydrateRunsBatch([runSnapshot('run_old', 'thread_old'), runSnapshot('run_live', 'thread_live', 'running')])
  store.setPresentation({ threadId: 'thread_old', runId: 'run_old', selectedNodeId: 'run_old_root' })
  useAgentRunStore.getState().hydrateRunsBatch([runSnapshot('run_new', 'thread_new')], { keepScopes: ['project_01:thread_new'] })
  const state = useAgentRunStore.getState()
  assert.deepEqual(Object.keys(state.runsById).sort(), ['run_live', 'run_new'])
  assert.equal(state.nodesById.run_old_root, undefined)
  assert.equal(state.lastSequenceByRun.run_old, undefined)
  assert.equal(state.runIdsByScope['project_01:thread_old'], undefined)
  assert.deepEqual(state.runIdsByScope['project_01:thread_live'], ['run_live'])
  assert.equal(state.presentationByScope['thread_old:run_old'].selectedNodeId, 'run_old_root')
  useAgentRunStore.getState().reset()
})
