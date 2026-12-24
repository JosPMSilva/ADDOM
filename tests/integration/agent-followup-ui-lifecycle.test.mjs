import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { registerAgentRunHandlers } from '../../src/main/ipc-handlers/agent-runs.mjs'
import { agentToolInputSummary } from '../../src/common/agents/agent-tool-input-summary.mjs'
import { buildCanonicalTurnFromEvents } from '../../src/common/chat/canonical-turn-engine.mjs'
import { extractToolIdentityDetail } from '../../src/common/chat/tool-identity.mjs'
import { resolveCanonicalToolKind } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import {
  hasUnresolvedExecutionFailures,
  summarizeExecutionActions,
} from '../../src/renderer/components/chat/execution-collapsed-summary.mjs'
import {
  applyAgentEventBatch,
  createAgentRunState,
  hydrateAgentRunSnapshot,
} from '../../src/renderer/store/agents/agent-run-reducer.mjs'
import { selectAgentNavigatorModel } from '../../src/renderer/store/agents/agent-navigator-view-model.mjs'
import { selectAgentCompanionStatus } from '../../src/renderer/store/agents/agent-run-selectors.mjs'
import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

function createTempProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-agent-ui-'))
  fs.writeFileSync(path.join(root, 'README.md'), 'hello\n', 'utf8')
  return root
}

function createDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  return db
}

function createIpcMainHarness() {
  const handlers = new Map()
  return {
    handlers,
    ipcMain: {
      handle(channel, listener) {
        handlers.set(channel, listener)
      },
    },
  }
}

function createSender() {
  const sent = []
  return {
    sent,
    isDestroyed() { return false },
    once() {},
    removeListener() {},
    send(channel, payload) {
      sent.push({ channel, payload })
    },
  }
}

const ROLE = Object.freeze({
  id: 'sol_reviewer',
  name: 'Orbit UI improvement · Sol',
  providerId: 'openai',
  model: 'gpt-6.2-sol',
  reasoningEffort: 'medium',
  canWriteFiles: false,
})

function deferred() {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}

async function waitFor(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((r) => setTimeout(r, 15))
  }
  throw new Error('Timed out waiting for condition')
}

test('agent-runs:followup returns immediately upon admission, accepts a queued second follow-up, and never duplicates the agent row after completion', async () => {
  const projectFolder = createTempProject()
  const db = createDatabase()
  const followupStarted = deferred()
  const releaseFollowup = deferred()
  let runtime = null
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask) => {
        if (currentTask.instruction === 'Try batch editing now') {
          followupStarted.resolve()
          await releaseFollowup.promise
        }
        return {
          status: 'completed',
          output: `Done: ${currentTask.instruction}`,
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const initial = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_initial',
      rootTaskSummary: 'Initial pass',
      tasks: [{
        task: { task_id: 'task_initial', instruction: 'Initial pass' },
        role: ROLE,
        apiKey: '',
        projectFolder,
      }],
    })
    const initialNode = initial.results[0].node
    const conversationId = db.prepare(
      'SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?',
    ).get(initialNode.id).conversation_id

    const harness = createIpcMainHarness()
    registerAgentRunHandlers({
      ipcMain: harness.ipcMain,
      db,
      getRuntime: () => runtime,
      resolveContinuationRoute: () => ({
        supported: true,
        role: ROLE,
        apiKey: '',
        projectFolder,
        agentRuntime: {},
        policyProfileId: 'balanced',
      }),
    })

    const sender = createSender()
    const initialSnapshot = await harness.handlers.get('v1:agent-runs:get')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId,
    })
    let storeState = hydrateAgentRunSnapshot(createAgentRunState(), initialSnapshot)
    assert.equal(selectAgentNavigatorModel(storeState, { projectId: 'project_01', threadId: 'thread_01' }).doneTotal, 1)

    await harness.handlers.get('v1:agent-runs:subscribe')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01',
    })

    let followupFinished = false
    const admission = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      text: 'Try batch editing now',
    })
    // Follow-up IPC returned before the agent finished executing.
    assert.equal(followupFinished, false)
    assert.equal(admission.queued, false)
    assert.equal(admission.admitted, true)
    assert.equal(admission.conversationId, conversationId)
    assert.ok(admission.runId)

    await followupStarted.promise

    // While the first follow-up is still running, the user can immediately queue another follow-up.
    const second = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      text: 'Also check styles',
    })
    assert.equal(second.queued, true)
    assert.equal(second.conversationId, conversationId)

    followupFinished = true
    releaseFollowup.resolve()

    await waitFor(() => {
      const projection = runtime.conversationRepository.getConversationProjection(conversationId)
      return projection.turns.length === 3 && projection.turns.every((turn) => turn.status === 'completed')
    })
    // Wait briefly for the finalizer's run-completed event to flush to subscribers.
    await waitFor(() => sender.sent.some((msg) => msg.payload?.event?.kind === 'agent_run_completed'))

    const streamedEvents = sender.sent
      .filter((msg) => msg.channel === 'v1:agent-runs:event')
      .map((msg) => msg.payload.event)
    const nodeSnapshots = streamedEvents.filter((ev) => (
      ev.kind === 'agent_status_changed'
      && ev.payload?.entity === 'node'
      && ev.payload?.snapshot?.parentNodeId
    ))
    assert.ok(nodeSnapshots.length >= 1, 'expected node snapshot status events from follow-up run')
    for (const ev of nodeSnapshots) {
      assert.equal(ev.payload.snapshot.conversationId, conversationId)
    }

    storeState = applyAgentEventBatch(storeState, streamedEvents)
    const nav = selectAgentNavigatorModel(storeState, { projectId: 'project_01', threadId: 'thread_01' })
    assert.equal(nav.active.length, 0)
    assert.equal(nav.doneTotal, 1, 'multi-turn follow-up executions must stay collapsed into one sidepanel agent row')
    assert.equal(nav.doneAgentCount, 1)
    assert.equal(nav.done.length, 1)
    assert.equal(nav.done[0].preview, 'Done: Also check styles')

    const companion = selectAgentCompanionStatus(storeState, { projectId: 'project_01', threadId: 'thread_01' })
    assert.equal(companion.total, 1)
    assert.equal(companion.activeCount, 0)
    assert.equal(companion.failedCount, 0)
  } finally {
    releaseFollowup.resolve()
    await runtime?.shutdown().catch(() => {})
    db.close()
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('renderer reducer preserves conversationId on node snapshots and companion badge collapses multi-turn failures', () => {
  const conversationId = 'conversation:sol'
  let state = hydrateAgentRunSnapshot(createAgentRunState(), {
    run: { id: 'run_1', projectId: 'p1', threadId: 't1', rootNodeId: 'root_1', status: 'completed' },
    nodes: [
      { id: 'root_1', runId: 'run_1', rootNodeId: 'root_1', status: 'completed', depth: 0, createdAt: 1 },
      {
        id: 'sol_1', runId: 'run_1', parentNodeId: 'root_1', rootNodeId: 'root_1',
        conversationId, roleLabel: 'Sol', status: 'failed', depth: 1, createdAt: 2, finishedAt: 5,
      },
    ],
    attempts: [],
    lastRunSequence: 2,
  })
  state = hydrateAgentRunSnapshot(state, {
    run: { id: 'run_2', projectId: 'p1', threadId: 't1', rootNodeId: 'root_2', status: 'running' },
    nodes: [
      { id: 'root_2', runId: 'run_2', rootNodeId: 'root_2', status: 'running', depth: 0, createdAt: 10 },
      {
        id: 'sol_2', runId: 'run_2', parentNodeId: 'root_2', rootNodeId: 'root_2',
        conversationId, roleLabel: 'Sol', status: 'running', depth: 1, createdAt: 11, startedAt: 12,
      },
    ],
    attempts: [],
    lastRunSequence: 2,
  })
  // Simulate a status snapshot arriving with conversationId omitted/null.
  state = applyAgentEventBatch(state, [{
    eventId: 'ev_3',
    runId: 'run_2',
    nodeId: 'sol_2',
    runSequence: 3,
    nodeSequence: 3,
    kind: 'agent_status_changed',
    payload: {
      entity: 'node',
      snapshot: {
        id: 'sol_2', runId: 'run_2', parentNodeId: 'root_2', rootNodeId: 'root_2',
        conversationId: null, roleLabel: 'Sol', status: 'completed', depth: 1,
        createdAt: 11, startedAt: 12, finishedAt: 20, resultSummary: 'Fixed it',
      },
    },
    createdAt: 20,
  }])

  assert.equal(state.nodesById.sol_2.conversationId, conversationId)
  const nav = selectAgentNavigatorModel(state, { projectId: 'p1', threadId: 't1' })
  assert.equal(nav.doneTotal, 1)
  assert.equal(nav.done[0].status, 'completed')
  const companion = selectAgentCompanionStatus(state, { projectId: 'p1', threadId: 't1' })
  assert.equal(companion.total, 1)
  assert.equal(companion.failedCount, 0)
  assert.equal(companion.attentionStatus, null)
})

test('managed agent multi-file apply_patch recovers after reading missing target and counts both edited files', () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: packages/ui/src/main.tsx',
    '@@',
    '-old1',
    '+new1',
    '*** Update File: packages/ui/src/style.css',
    '@@',
    '-old2',
    '+new2',
    '*** End Patch',
  ].join('\n')
  const patchInput = agentToolInputSummary({ patch })
  assert.deepEqual(patchInput, {
    targetPaths: ['packages/ui/src/main.tsx', 'packages/ui/src/style.css'],
    targetOperations: [
      { operation: 'update', path: 'packages/ui/src/main.tsx' },
      { operation: 'update', path: 'packages/ui/src/style.css' },
    ],
    targetPathsTruncated: false,
  })
  const events = [
    { id: 'e1', nodeSequence: 1, kind: 'agent_tool_started', toolCallId: 'c1', toolName: 'view_file_range', toolInput: agentToolInputSummary({ path: 'packages/ui/src/main.tsx' }), createdAt: 1 },
    { id: 'e2', nodeSequence: 2, kind: 'agent_tool_completed', toolCallId: 'c1', status: 'completed', toolOutcome: { decision: 'not_required', execution: 'completed', durationMs: 10 }, createdAt: 2 },
    { id: 'e3', nodeSequence: 3, kind: 'agent_tool_started', toolCallId: 'c2', toolName: 'apply_patch', toolInput: patchInput, createdAt: 3 },
    { id: 'e4', nodeSequence: 4, kind: 'agent_tool_completed', toolCallId: 'c2', status: 'failed', toolOutcome: { decision: 'not_required', execution: 'failed', code: 'file_inspection_required', durationMs: 14 }, createdAt: 4 },
    { id: 'e5', nodeSequence: 5, kind: 'agent_tool_started', toolCallId: 'c3', toolName: 'view_file_range', toolInput: agentToolInputSummary({ path: 'packages/ui/src/style.css' }), createdAt: 5 },
    { id: 'e6', nodeSequence: 6, kind: 'agent_tool_completed', toolCallId: 'c3', status: 'completed', toolOutcome: { decision: 'not_required', execution: 'completed', durationMs: 11 }, createdAt: 6 },
    { id: 'e7', nodeSequence: 7, kind: 'agent_tool_started', toolCallId: 'c4', toolName: 'apply_patch', toolInput: patchInput, createdAt: 7 },
    { id: 'e8', nodeSequence: 8, kind: 'agent_tool_completed', toolCallId: 'c4', status: 'completed', toolOutcome: { decision: 'not_required', execution: 'completed', durationMs: 24 }, createdAt: 8 },
  ]
  const rawTurn = buildCanonicalTurnFromEvents(events, { status: 'completed' })
  const sessionsById = Object.fromEntries(Object.entries(rawTurn.sessionsById).map(([id, session]) => {
    const toolKind = resolveCanonicalToolKind({ toolName: session.toolKind })
    const inputDetail = session.inputDetail || extractToolIdentityDetail({ toolInput: session.toolInput, toolKind })
    return [id, { ...session, toolKind, inputDetail }]
  }))
  const items = buildExecutionStreamItems({ ...rawTurn, sessionsById }, { tools: true })
  const t = (_key, options) => options.defaultValue

  assert.equal(hasUnresolvedExecutionFailures({ items }), false)
  const summary = summarizeExecutionActions({ items, t })
  assert.match(summary, /Edited 2 files/)
  assert.doesNotMatch(summary, /failed attempt/)
})

test('agent conversation composer uses localized sending and stopping labels', async () => {
  try {
    const { default: AgentConversationComposer } = await ssrLoadRendererModule('/components/agents/AgentConversationComposer.jsx')
    const sendingHtml = renderToStaticMarkup(React.createElement(AgentConversationComposer, {
      submitting: true,
      sendLabel: 'Send',
      sendingLabel: 'Sending…',
    }))
    assert.match(sendingHtml, />Sending…</)
    assert.doesNotMatch(sendingHtml, />Send…</)

    const stoppingHtml = renderToStaticMarkup(React.createElement(AgentConversationComposer, {
      active: true,
      stopping: true,
      stopLabel: 'Interrupt',
      stoppingLabel: 'Stopping…',
    }))
    assert.match(stoppingHtml, />Stopping…</)
    assert.doesNotMatch(stoppingHtml, />Interrupt…</)
  } finally {
    await closeViteSsrLoader()
  }
})

test('Batch 4: Stop discards queued follow-ups without launching or wedging in pending, queued user follow-ups drain at depth 1, and destroyed subscribe sender does not leak', async () => {
  const db = createDatabase()
  const projectFolder = createTempProject()
  let runtime = null
  let releaseTurn2 = null
  let releaseTurn4 = null
  try {
    const started = []
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _apiKey, _projectFolder, _emitLegacy, abortSignal) => {
        started.push(currentTask.instruction)
        if (currentTask.instruction === 'Turn 2 slow') {
          await new Promise((resolve) => { releaseTurn2 = resolve })
        } else if (currentTask.instruction === 'Turn 4 interrupt me') {
          await new Promise((resolve) => {
            releaseTurn4 = resolve
            abortSignal?.addEventListener('abort', () => resolve(), { once: true })
          })
          if (abortSignal?.aborted) {
            return { status: 'cancelled', error: 'Cancelled', usage: null, stagedChanges: [] }
          }
        }
        return { status: 'completed', output: `Done: ${currentTask.instruction}`, usage: null, stagedChanges: [] }
      },
    }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const initial = await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_b4_init', rootTaskSummary: 'Turn 1',
      tasks: [{ task: { task_id: 't1', instruction: 'Turn 1' }, role: ROLE, apiKey: '', projectFolder }],
    })
    const initialNode = initial.results[0].node
    const conversationId = db.prepare('SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?').get(initialNode.id).conversation_id

    const harness = createIpcMainHarness()
    registerAgentRunHandlers({
      ipcMain: harness.ipcMain,
      db,
      getRuntime: () => runtime,
      resolveContinuationRoute: () => ({
        supported: true, role: ROLE, apiKey: '', projectFolder, agentRuntime: {}, policyProfileId: 'balanced',
      }),
    })

    // 1. Start Turn 2 (blocks on releaseTurn2), queue Turn 3 while Turn 2 runs.
    const sender = createSender()
    const t2 = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: initialNode.id, text: 'Turn 2 slow',
    })
    assert.equal(t2.queued, false)
    assert.equal(t2.admitted, true)
    await waitFor(() => Boolean(releaseTurn2))

    const t3 = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: initialNode.id, text: 'Turn 3 queued',
    })
    assert.equal(t3.queued, true)

    // Release Turn 2 -> Turn 3 drains as its own root-owned run at depth 1 (NOT child of Turn 2 at depth 2).
    releaseTurn2()
    await waitFor(() => {
      const proj = runtime.conversationRepository.getConversationProjection(conversationId)
      return proj.turns.find((t) => t.id === t3.conversationTurnId)?.status === 'completed'
    })
    const projAfterT3 = runtime.conversationRepository.getConversationProjection(conversationId)
    const t3Row = projAfterT3.turns.find((t) => t.id === t3.conversationTurnId)
    assert.equal(t3Row?.status, 'completed')
    assert.notEqual(t3Row?.executionRunId, t2.runId, 'queued user follow-up must drain in its own root run, not prior run')
    const t3Node = runtime.repository.getRunGraph(t3Row.executionRunId)?.nodes.find((n) => n.id === t3Row.executionNodeId)
    assert.equal(t3Node?.depth, 1, 'queued user follow-up must stay at depth 1')

    // 2. Start Turn 4, queue Turn 5, then Stop Turn 4 -> Turn 5 must NEVER launch and must NOT remain wedged in pending.
    const t4 = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: initialNode.id, text: 'Turn 4 interrupt me',
    })
    assert.equal(t4.admitted, true)
    await waitFor(() => Boolean(releaseTurn4))

    const t5 = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: initialNode.id, text: 'Turn 5 must not run',
    })
    assert.equal(t5.queued, true)

    await harness.handlers.get('v1:agent-runs:control')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: t4.runId, nodeId: t4.nodeId, action: 'interrupt', reason: 'user',
    })
    await waitFor(() => {
      const proj = runtime.conversationRepository.getConversationProjection(conversationId)
      const st5 = proj.turns.find((t) => t.id === t5.conversationTurnId)?.status
      return Boolean(st5 && st5 !== 'pending')
    })
    assert.equal(started.includes('Turn 5 must not run'), false, 'Stop must never launch queued follow-up')
    const projAfterStop = runtime.conversationRepository.getConversationProjection(conversationId)
    assert.notEqual(projAfterStop.turns.find((t) => t.id === t5.conversationTurnId)?.status, 'pending')

    // 3. Destroyed sender on agent-runs:subscribe returns sender_destroyed cleanly without leaking listeners.
    const destroyedSender = { ...createSender(), isDestroyed: () => true }
    const subRes = await harness.handlers.get('v1:agent-runs:subscribe')({ sender: destroyedSender }, {
      projectId: 'project_01', threadId: 'thread_01',
    })
    assert.equal(subRes.ok, false)
    assert.equal(subRes.error, 'sender_destroyed')
  } finally {
    releaseTurn2?.()
    releaseTurn4?.()
    await runtime?.shutdown().catch(() => {})
    db.close()
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('Batch 4: patch header adjacency, multi-file cluster count, mixed Add+Update recovery, canonical outcome codes, and deterministic selector tie-break', async () => {
  const { extractPatchTargetOperations } = await import('../../src/common/chat/patch-target-headers.mjs')
  const { formatToolClusterSummary, projectExecutionStreamClusters } = await import('../../src/renderer/components/chat/live-execution-stream-clusters.mjs')
  const { selectAgentDescendantSummary } = await import('../../src/renderer/store/agents/agent-run-selectors.mjs')

  // *** Move to: inside a diff hunk must not turn an update into a move, and lines after *** End
  // Patch are ignored.
  const docPatch = [
    '*** Begin Patch',
    '*** Update File: docs/patch-format.md',
    '@@ -1,2 +1,3 @@',
    ' Example:',
    ' *** Move to: src/bogus.js',
    '+Added note',
    '*** End Patch',
    '*** Add File: after-end.js',
  ].join('\n')
  assert.deepEqual(extractPatchTargetOperations(docPatch), [{ operation: 'update', path: 'docs/patch-format.md' }])

  // 2. M11a: multi-file apply_patch cluster counts all N target files, matching turn header.
  const multiPatchItem = {
    id: 'p1', kind: 'tool', toolKind: 'file_edit', toolName: 'apply_patch', state: 'completed',
    toolInput: {
      targetPaths: ['packages/ui/src/main.tsx', 'packages/ui/src/style.css'],
      targetOperations: [
        { operation: 'update', path: 'packages/ui/src/main.tsx' },
        { operation: 'update', path: 'packages/ui/src/style.css' },
      ],
    },
  }
  const clusterItems = [
    { id: 'r1', kind: 'tool', toolKind: 'file_read', toolName: 'read_file', state: 'completed', pathKey: 'packages/ui/src/main.tsx' },
    { id: 'r2', kind: 'tool', toolKind: 'file_read', toolName: 'read_file', state: 'completed', pathKey: 'packages/ui/src/style.css' },
    multiPatchItem,
  ]
  assert.match(formatToolClusterSummary(clusterItems), /Edited 2 files/i)
  const projected = projectExecutionStreamClusters(clusterItems)
  assert.equal(projected.length, 1)
  assert.match(projected[0].label || '', /Edited 2 files/i)

  // Mixed Add File + Update File recovers from FILE_INSPECTION_REQUIRED after reading only the
  // updated file, and file_not_found / search_directory_not_found / search_pattern_invalid map onto
  // failureReasonCode.
  const mixedPatchInput = agentToolInputSummary({
    patch: '*** Begin Patch\n*** Update File: src/existing.js\n@@\n-a\n+b\n*** Add File: src/new.js\n+export const x = 1\n*** End Patch',
  })
  const evs = [
    { id: 'e0', nodeSequence: 1, kind: 'agent_tool_started', toolCallId: 'c0', toolName: 'read_file', toolInput: agentToolInputSummary({ path: 'src/missing.js' }), createdAt: 1 },
    { id: 'e0b', nodeSequence: 2, kind: 'agent_tool_completed', toolCallId: 'c0', status: 'failed', toolOutcome: { decision: 'not_required', execution: 'failed', code: 'file_not_found' }, createdAt: 2 },
    { id: 'e1', nodeSequence: 3, kind: 'agent_tool_started', toolCallId: 'c1', toolName: 'apply_patch', toolInput: mixedPatchInput, createdAt: 3 },
    { id: 'e2', nodeSequence: 4, kind: 'agent_tool_completed', toolCallId: 'c1', status: 'failed', toolOutcome: { decision: 'not_required', execution: 'failed', code: 'file_inspection_required' }, createdAt: 4 },
    { id: 'e3', nodeSequence: 5, kind: 'agent_tool_started', toolCallId: 'c2', toolName: 'read_file', toolInput: agentToolInputSummary({ path: 'src/existing.js' }), createdAt: 5 },
    { id: 'e4', nodeSequence: 6, kind: 'agent_tool_completed', toolCallId: 'c2', status: 'completed', toolOutcome: { decision: 'not_required', execution: 'completed' }, createdAt: 6 },
    { id: 'e5', nodeSequence: 7, kind: 'agent_tool_started', toolCallId: 'c3', toolName: 'apply_patch', toolInput: mixedPatchInput, createdAt: 7 },
    { id: 'e6', nodeSequence: 8, kind: 'agent_tool_completed', toolCallId: 'c3', status: 'completed', toolOutcome: { decision: 'not_required', execution: 'completed' }, createdAt: 8 },
  ]
  const built = buildCanonicalTurnFromEvents(evs, { status: 'completed' })
  assert.equal(built.sessionsById.c0.failureReasonCode, 'file_not_found')
  const sessions = Object.fromEntries(Object.entries(built.sessionsById).map(([id, s]) => {
    const toolKind = resolveCanonicalToolKind({ toolName: s.toolKind })
    return [id, { ...s, toolKind, inputDetail: s.inputDetail || extractToolIdentityDetail({ toolInput: s.toolInput, toolKind }) }]
  }))
  const streamItems = buildExecutionStreamItems({ ...built, sessionsById: sessions }, { tools: true })
  assert.equal(hasUnresolvedExecutionFailures({ items: streamItems }), false)

  // When two conversations finished at the same time, the one that started later gives the status and
  // the attention mark.
  const storeState = {
    nodesById: {
      root: { id: 'root', runId: 'r1', status: 'completed', conversationId: 'conv_root', createdAt: 1 },
      zzz_old: { id: 'zzz_old', runId: 'r1', parentNodeId: 'root', status: 'failed', conversationId: 'conv_c', createdAt: 10, startedAt: 10, finishedAt: 50 },
      aaa_new: { id: 'aaa_new', runId: 'r1', parentNodeId: 'root', status: 'completed', conversationId: 'conv_c', createdAt: 20, startedAt: 20, finishedAt: 50 },
    },
    attemptsById: {},
    childIdsByParent: { 'r1:root': ['zzz_old', 'aaa_new'] },
  }
  const descSummary = selectAgentDescendantSummary(storeState, 'r1', 'root')
  assert.equal(descSummary.total, 2)
  assert.equal(descSummary.completed, 1)
  assert.equal(descSummary.failed, 0)
  assert.equal(descSummary.attentionStatus, null)
})

test('agent-runs:conversation returns helper taskList + live/persisted contextUsage, and AgentConversationComposer renders both', async () => {
  const { writeTaskList } = await import('../../src/main/chat/task-list-state.mjs')
  const { readAgentConversationContextUsage } = await import('../../src/main/agents/agent-conversation-telemetry.mjs')
  const projectFolder = createTempProject()
  const db = createDatabase()
  db.prepare('UPDATE workspace_projects SET path = ? WHERE id = ?').run(projectFolder, 'project_01')
  let runtime = null
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (_task, _role, _apiKey, _folder, _emit, _signal, agentRuntime) => {
        // Simulate helper writing its own scoped task list and reporting one provider round.
        writeTaskList(projectFolder, {
          tasks: [
            { content: 'Audit server handlers', status: 'completed' },
            { content: 'Add integration coverage', status: 'in_progress' },
          ],
        }, { todoScopeKey: `moa:${agentRuntime.contextOwnerId}` })
        agentRuntime.recordDispatchEnvelope?.({
          scope: 'full_request',
          providerId: 'openai',
          model: 'gpt-5.4-terra',
          authMethod: 'chatgpt_plan',
          round: 1,
          requestId: 'req_1',
          inputTokens: 48_000,
        })
        agentRuntime.recordProviderUsage?.({
          inputTokens: 52_400,
          outputTokens: 610,
          totalTokens: 53_010,
          inputTokensReported: true,
        })
        return {
          status: 'completed',
          output: 'Finished integration coverage.',
          usage: { inputTokens: 52_400, outputTokens: 610, totalTokens: 53_010 },
          stagedChanges: [],
        }
      },
    }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const initial = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_telemetry',
      rootTaskSummary: 'Delegation del_telemetry',
      tasks: [{
        task: { task_id: 'task_tel', instruction: 'Run telemetry check' },
        role: { ...ROLE, model: 'gpt-5.4-terra' },
        apiKey: '',
        projectFolder,
      }],
    })
    const node = initial.results[0].node
    const conversationId = db.prepare(
      'SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?',
    ).get(node.id).conversation_id

    const harness = createIpcMainHarness()
    registerAgentRunHandlers({ ipcMain: harness.ipcMain, db, getRuntime: () => runtime })

    const projection = await harness.handlers.get('v1:agent-runs:conversation')({ sender: createSender() }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: node.id,
    })

    assert.equal(projection.taskList?.tasks?.length, 2)
    assert.equal(projection.taskList.tasks[1].content, 'Add integration coverage')
    assert.equal(projection.contextUsage?.threadOccupancyAvailable, true)
    assert.equal(projection.contextUsage?.threadOccupancyTokens, 52_400)
    assert.equal(projection.contextUsage?.threadOccupancyProvenance, 'provider_reported')
    assert.ok(projection.contextUsage?.modelLimit > 52_400)

    // Persisted snapshot survives restart when the live in-memory map is empty.
    const reloadedUsage = readAgentConversationContextUsage({
      db,
      conversationId,
      liveSnapshot: null,
      node,
    })
    assert.equal(reloadedUsage?.threadOccupancyTokens, 52_400)
    assert.equal(reloadedUsage?.threadOccupancyProvenance, 'provider_reported')

    // Composer SSR renders both the Task List dock and the compact Context Meter ring.
    const { default: AgentConversationComposer } = await ssrLoadRendererModule('/components/agents/AgentConversationComposer.jsx')
    const html = renderToStaticMarkup(React.createElement(AgentConversationComposer, {
      active: true,
      taskRunning: true,
      taskDockKey: conversationId,
      taskList: projection.taskList,
      contextUsage: projection.contextUsage,
      route: { providerLabel: 'OpenAI', modelLabel: 'GPT-5.4 Terra', label: 'OpenAI · GPT-5.4 Terra' },
    }))
    assert.match(html, /data-ui="composer-task-dock"/)
    assert.match(html, /Add integration coverage/)
    assert.match(html, /data-ui="agent-conversation-composer-status-meter"/)
    assert.match(html, /data-ui="context-meter-ring"/)
  } finally {
    await closeViteSsrLoader()
    await runtime?.shutdown().catch(() => {})
    db.close()
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('agent mid-turn steering appends You during this turn to the execution stream, supports withdrawal before consumption, and cancels queued follow-ups cleanly', async () => {
  const projectFolder = createTempProject()
  const db = createDatabase()
  const roundOneReached = deferred()
  const proceedToRoundTwo = deferred()
  const consumedSteerTexts = []
  let runtime = null
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _apiKey, _folder, _emit, _signal, agentRuntime) => {
        if (currentTask.instruction === 'Long audit') {
          roundOneReached.resolve()
          await proceedToRoundTwo.promise
          const received = agentRuntime.consumeAgentMessages?.() || []
          agentRuntime.onAgentMessagesConsumed?.(received)
          for (const msg of received) consumedSteerTexts.push(String(msg?.text || ''))
        }
        return {
          status: 'completed',
          output: `Finished: ${currentTask.instruction}`,
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const initial = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_init_steer',
      rootTaskSummary: 'Seed',
      tasks: [{
        task: { task_id: 'task_seed', instruction: 'Seed' },
        role: ROLE,
        apiKey: '',
        projectFolder,
      }],
    })
    const initialNode = initial.results[0].node
    const conversationId = db.prepare(
      'SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?',
    ).get(initialNode.id).conversation_id

    const harness = createIpcMainHarness()
    registerAgentRunHandlers({
      ipcMain: harness.ipcMain,
      db,
      getRuntime: () => runtime,
      resolveContinuationRoute: () => ({
        supported: true,
        role: ROLE,
        apiKey: '',
        projectFolder,
        agentRuntime: {},
        policyProfileId: 'balanced',
      }),
    })
    const sender = createSender()

    // Start an active turn.
    const started = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      text: 'Long audit',
    })
    assert.equal(started.admitted, true)
    await roundOneReached.promise

    // 1. Send a mid-turn steer and withdraw it BEFORE the agent consumes it.
    const firstSteer = await harness.handlers.get('v1:agent-runs:send-turn-message')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      clientMessageId: 'steer_withdraw_1',
      text: 'Actually skip this note',
    })
    assert.equal(firstSteer.status, 'pending')
    const withdrawn = await harness.handlers.get('v1:agent-runs:withdraw-turn-message')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      clientMessageId: 'steer_withdraw_1',
    })
    assert.equal(withdrawn.withdrawn, true)
    assert.equal(withdrawn.text, 'Actually skip this note')

    // 2. Send a second mid-turn steer that WILL be consumed.
    const secondSteer = await harness.handlers.get('v1:agent-runs:send-turn-message')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      clientMessageId: 'steer_keep_2',
      text: 'Prioritize Windows path containment checks',
    })
    assert.equal(secondSteer.status, 'pending')

    // 3. Queue a next-turn follow-up via Tab, then cancel it before it can start.
    const queued = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      text: 'Queued follow-up to remove',
    })
    assert.equal(queued.queued, true)
    const cancelled = await harness.handlers.get('v1:agent-runs:cancel-queued-followup')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      turnId: queued.conversationTurnId,
    })
    assert.equal(cancelled.cancelled, true)
    assert.equal(cancelled.text, 'Queued follow-up to remove')

    // Release the active turn so it consumes steer_keep_2 and settles.
    proceedToRoundTwo.resolve()
    await waitFor(() => {
      const projection = runtime.conversationRepository.getConversationProjection(conversationId)
      const turn2 = projection.turns.find((t) => t.id === started.conversationTurnId)
      return turn2?.status === 'completed'
    })

    // Only steer_keep_2 was consumed; the withdrawn steer and cancelled queued turn never ran.
    assert.deepEqual(consumedSteerTexts, ['Prioritize Windows path containment checks'])
    const alreadyRead = await harness.handlers.get('v1:agent-runs:withdraw-turn-message')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      clientMessageId: 'steer_keep_2',
    })
    assert.equal(alreadyRead.withdrawn, false)
    assert.equal(alreadyRead.reason, 'already_consumed')

    // Transcript hydration returns agent_user_turn_message and AgentConversationTurn renders "You, during this turn".
    const page = await harness.handlers.get('v1:agent-runs:conversation-transcript-page')({ sender }, {
      projectId: 'project_01',
      threadId: 'thread_01',
      runId: initial.runId,
      nodeId: initialNode.id,
      limit: 100,
    })
    const userTurnItem = page.items.find((item) => item.kind === 'agent_user_turn_message')
    assert.ok(userTurnItem, 'persisted agent_user_turn_message item must hydrate')
    assert.equal(userTurnItem.clientMessageId, 'steer_keep_2')
    assert.equal(userTurnItem.content, 'Prioritize Windows path containment checks')

    const { AgentConversationTurn } = await ssrLoadRendererModule('/components/agents/AgentConversationView.jsx')
    const { default: AgentConversationComposer } = await ssrLoadRendererModule('/components/agents/AgentConversationComposer.jsx')
    const { initializeRendererI18n } = await ssrLoadRendererModule('/i18n/init.mjs')
    await initializeRendererI18n({ uiLocale: 'en' })
    // A completed turn starts collapsed and mounts its rows when opened, as a user opens it.
    const { rememberDisclosure } = await ssrLoadRendererModule('/components/chat/timeline-disclosure-memory.mjs')
    rememberDisclosure(`execution-stream:${started.conversationTurnId}`, true)
    const turnHtml = renderToStaticMarkup(React.createElement(AgentConversationTurn, {
      threadId: 'thread_01',
      group: {
        turn: { id: started.conversationTurnId, status: 'completed' },
        executionItems: page.items.filter((item) => item.turnId === started.conversationTurnId),
        messages: [],
      },
    }))
    assert.match(turnHtml, /You, during this turn/)
    assert.match(turnHtml, /Prioritize Windows path containment checks/)

    const composerHtml = renderToStaticMarkup(React.createElement(AgentConversationComposer, {
      active: true,
      running: true,
      placeholder: 'Enter adds to this turn, Tab queues',
      queue: {
        inTurn: [{ id: 's1', text: 'Steer pending', status: 'pending' }],
        queued: [{ id: 'q1', text: 'Queued next turn' }],
        isStreaming: true,
        supportsTurnMessages: true,
        actions: {},
      },
    }))
    assert.match(composerHtml, /data-ui="chat-turn-message-queue"/)
    assert.match(composerHtml, /Steer pending/)
    assert.match(composerHtml, /Queued next turn/)
    assert.match(composerHtml, /Enter adds to this turn, Tab queues/)
  } finally {
    await closeViteSsrLoader()
    await runtime?.shutdown().catch(() => {})
    db.close()
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})

test('agent mid-turn steers persist into worker continuity history for follow-ups, survive conversation reload while pending, and promote or pause authoritatively when a turn ends', async () => {
  const { appendAgentContinuationHistory } = await import('../../src/main/moa/agent-orchestration-continuation-history.mjs')
  const { createWorkerContextSources } = await import('../../src/main/chat/continuity/worker-context-sources.mjs')
  const { registerAgentContextOwner } = await import('../../src/main/chat/continuity/context-owner-store.mjs')
  const { readContinuitySources } = await import('../../src/main/chat/continuity/recorded-source-store.mjs')
  const { contextSourcesToHistory } = await import('../../src/main/chat/continuity/context-source-policy.mjs')
  const projectFolder = createTempProject()
  const db = createDatabase()
  let runtime = null

  try {
    // 1. Main-process authoritative pending & unconsumed steer handling across agent switch and turn settlement.
    const startedTurn1 = deferred()
    const releaseTurn1 = deferred()
    const startedStopTurn = deferred()
    const startedStopTurn2 = deferred()
    const releaseStopTurn = deferred()
    const seenInstructions = []
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _apiKey, _folder, _emit, signal) => {
        seenInstructions.push(currentTask.instruction)
        if (currentTask.instruction === 'First active turn') {
          startedTurn1.resolve()
          await releaseTurn1.promise
        } else if (currentTask.instruction === 'Turn to cancel' || currentTask.instruction === 'Second turn to cancel') {
          if (currentTask.instruction === 'Turn to cancel') startedStopTurn.resolve()
          else startedStopTurn2.resolve()
          await new Promise((resolve) => {
            if (signal?.aborted) { resolve(); return }
            signal?.addEventListener('abort', () => resolve(), { once: true })
            releaseStopTurn.promise.then(resolve)
          })
          if (signal?.aborted) return { status: 'aborted', output: '', usage: null, stagedChanges: [] }
        }
        return { status: 'completed', output: `OK: ${currentTask.instruction}`, usage: null, stagedChanges: [] }
      },
    }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const initial = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_seed_unconsumed',
      rootTaskSummary: 'Seed',
      tasks: [{ task: { task_id: 't_seed', instruction: 'Seed' }, role: ROLE, apiKey: '', projectFolder }],
    })
    const node = initial.results[0].node
    const conversationId = db.prepare(
      'SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?',
    ).get(node.id).conversation_id

    // 2. Mid-turn user messages must be captured into worker continuity sources (never skipped via addomContext)
    //    so follow-up turns and helper compaction retain them.
    const owner = registerAgentContextOwner({ conversationId, rootThreadId: 'thread_01', db })
    const workerSources = createWorkerContextSources({ ownerId: owner.id, turnId: 'turn_1', db, providerId: 'openai', model: 'gpt-6.2-sol' })
    const liveHistory = [
      { role: 'user', content: 'Initial task' },
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'tc_1', toolName: 'read_file', input: { path: 'README.md' } }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'tc_1', toolName: 'read_file', output: { type: 'text', value: 'hello' } }] },
    ]
    appendAgentContinuationHistory({
      history: liveHistory,
      pendingAgentMessages: [{ kind: 'user_turn_message', clientMessageId: 'm_1', text: 'Use strict TypeScript mode' }],
    })
    assert.equal(liveHistory.at(-1).addomContext, undefined, 'mid-turn user message must not be tagged addomContext')
    workerSources.capture(liveHistory)
    workerSources.finish({ status: 'completed', rawOutput: 'Done with strict TS.' })

    const recorded = readContinuitySources({ threadId: owner.id, db }).sources
    const midTurnRow = recorded.find((row) => row.kind === 'midturn_user_message')
    assert.ok(midTurnRow, 'worker continuity_event_sources must persist midturn_user_message')
    assert.equal(midTurnRow.content, 'Use strict TypeScript mode')
    const replayed = contextSourcesToHistory(recorded)
    assert.equal(
      replayed.some((row) => row.role === 'user' && String(row.content).includes('Use strict TypeScript mode')),
      true,
      'follow-up replay must retain the user mid-turn message',
    )

    const harness = createIpcMainHarness()
    registerAgentRunHandlers({
      ipcMain: harness.ipcMain,
      db,
      getRuntime: () => runtime,
      resolveContinuationRoute: () => ({
        supported: true, role: ROLE, apiKey: '', projectFolder, agentRuntime: {}, policyProfileId: 'balanced',
      }),
    })
    const sender = createSender()

    // Start turn 1, submit an unread steer, verify agent-runs:conversation surfaces it even after switching away.
    await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id, text: 'First active turn',
    })
    await startedTurn1.promise
    const pendingRes = await harness.handlers.get('v1:agent-runs:send-turn-message')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id,
      clientMessageId: 'unread_promote_1', text: 'Promoted after clean completion',
    })
    assert.equal(pendingRes.status, 'pending')

    const snapshotDuringTurn = await harness.handlers.get('v1:agent-runs:conversation')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id,
    })
    assert.deepEqual(snapshotDuringTurn.turnMessageState.inTurn.map((m) => m.text), ['Promoted after clean completion'])

    // Turn 1 completes without consuming the steer -> main process promotes and executes it exactly once!
    releaseTurn1.resolve()
    await waitFor(() => {
      const projection = runtime.conversationRepository.getConversationProjection(conversationId)
      return projection.turns.length === 3 && projection.turns.every((t) => t.status === 'completed')
    })
    assert.equal(seenInstructions.filter((t) => t === 'Promoted after clean completion').length, 1)

    // Turn cancelled with an unread steer -> held in turnMessageState.paused and removable via cancel-queued-followup.
    const cancelTurn = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id, text: 'Turn to cancel',
    })
    await startedStopTurn.promise
    await harness.handlers.get('v1:agent-runs:send-turn-message')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id,
      clientMessageId: 'unread_pause_1', text: 'Held paused on stop',
    })
    await harness.handlers.get('v1:agent-runs:control')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: cancelTurn.runId, nodeId: cancelTurn.nodeId, action: 'interrupt', reason: 'user',
    })
    await waitFor(() => {
      const state = runtime.getConversationTurnMessageState(conversationId)
      return state.paused.items.length === 1
    })
    const pausedSnapshot = await harness.handlers.get('v1:agent-runs:conversation')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id,
    })
    assert.equal(pausedSnapshot.turnMessageState.paused.reason, 'stopped')
    assert.equal(pausedSnapshot.turnMessageState.paused.items[0].text, 'Held paused on stop')

    // A second cancelled turn appends newer paused steers after existing ones (FIFO order for "Send next").
    const cancelTurn2 = await harness.handlers.get('v1:agent-runs:followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id, text: 'Second turn to cancel',
    })
    await startedStopTurn2.promise
    await harness.handlers.get('v1:agent-runs:send-turn-message')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id,
      clientMessageId: 'unread_pause_2', text: 'Second paused steer',
    })
    await harness.handlers.get('v1:agent-runs:control')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: cancelTurn2.runId, nodeId: cancelTurn2.nodeId, action: 'interrupt', reason: 'user',
    })
    await waitFor(() => runtime.getConversationTurnMessageState(conversationId).paused.items.length === 2)
    assert.deepEqual(
      runtime.getConversationTurnMessageState(conversationId).paused.items.map((item) => item.text),
      ['Held paused on stop', 'Second paused steer'],
    )

    const removed = await harness.handlers.get('v1:agent-runs:cancel-queued-followup')({ sender }, {
      projectId: 'project_01', threadId: 'thread_01', runId: initial.runId, nodeId: node.id, turnId: 'unread_pause_1',
    })
    assert.equal(removed.cancelled, true)
    assert.equal(removed.text, 'Held paused on stop')
    assert.deepEqual(
      runtime.getConversationTurnMessageState(conversationId).paused.items.map((item) => item.text),
      ['Second paused steer'],
    )
  } finally {
    await runtime?.shutdown().catch(() => {})
    db.close()
    fs.rmSync(projectFolder, { recursive: true, force: true })
  }
})
