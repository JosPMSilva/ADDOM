import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import Database from 'better-sqlite3'

import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAgentScheduler } from '../../src/main/agents/agent-scheduler.mjs'
import { createUsage, recordAgentRoundUsage } from '../../src/main/moa/usage-math.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { resolveDelegationPolicy } from '../../src/common/agents/agent-delegation-grant.mjs'
import { buildMoaAgentReportMarkdown } from '../../src/common/moa/moa-display-formatters.mjs'
import { buildAgentConversationTimeline } from '../../src/renderer/components/agents/agent-conversation-view-model.mjs'

const TS = 1_752_600_000_000

test('managed reports preserve original response bytes separately from display and parsing diagnostics', async () => {
  const db = createDatabase()
  const malformed = String.raw`{"summary":"Two conclusions.","findings":[{"severity":"security","file":"C:\Users\test\project\src\file.js","issue":"First finding.","evidence":"Path with "unescaped quotes".","suggestion":"First conclusion."},{"severity":"info","file":"other.js","issue":"Second finding.","evidence":"Second evidence.","suggestion":"Second conclusion."}]}`
  const valid = JSON.stringify({ summary: 'Valid conclusion.', findings: [{ severity: 'info', file: String.raw`C:\Users\test\project\src\file.js`, issue: 'Valid finding.' }] })
  try {
    for (const [index, text] of [malformed, valid].entries()) {
      const original = ` \r\n${text}\r\n `
      const registry = createAgentProviderRegistry()
      registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => ({
        status: 'completed', output: original, rawOutput: original,
        reportMarkdown: buildMoaAgentReportMarkdown({ rawOutput: original }), usage: null, stagedChanges: [],
      }) }))
      const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
      const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01',
        turnId: `report_${index}`, rootTaskSummary: 'Review evidence.', tasks: [{
          task: task(`report_task_${index}`, 'Review.'), role: role('deepseek', 'deepseek-flash', 'reviewer'),
          apiKey: '', projectFolder: 'C:/workspace/project-01',
        }] })
      const graph = runtime.repository.getRunGraph(result.runId)
      const child = graph.nodes.find(node => node.parentNodeId)
      const binding = runtime.conversationRepository.getConversationBindingForNode(child.id)
      const conversation = runtime.conversationRepository.getConversationProjection(binding.conversationId)
      const saved = conversation.messages.find(message => message.kind === 'final').contentParts[0].text
      assert.deepEqual(Buffer.from(saved), Buffer.from(original))
      const finalEvent = graph.transcript.find(segment => segment.nodeId === child.id && segment.kind === 'agent_final_message')
      assert.deepEqual(Buffer.from(finalEvent.payload.text), Buffer.from(original))
      const display = buildAgentConversationTimeline(conversation.messages).find(message => message.role === 'assistant').content
      assert.match(display, /## Findings/)
      assert.ok(display.includes(String.raw`C:\Users\test\project\src\file.js`))
      if (!index) for (const text of ['First finding.', 'First conclusion.', 'Second finding.', 'Second conclusion.']) assert.ok(display.includes(text), text)
      const diagnostic = graph.diagnostics.find(item => item.metadata.provider?.reportParsing)
      assert.equal(diagnostic.metadata.provider.reportParsing.status, index ? 'valid_json' : 'invalid_json')
      assert.equal(diagnostic.metadata.provider.reportParsing.displayRecovered, !index)
      assert.equal(diagnostic.metadata.provider.reportParsing.originalChars, original.length)
      assert.equal(diagnostic.metadata.provider.reportParsing.conversationTruncated, false)
      await runtime.shutdown()
    }
  } finally { db.close() }
})

function createDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  return db
}

function role(providerId, model, id, canWriteFiles = false) {
  return {
    id,
    name: id,
    providerId,
    model,
    canWriteFiles,
  }
}

function task(taskId, instruction) {
  return {
    task_id: taskId,
    instruction,
    injected_context: 'Test context',
    expected_output_format: 'Concise result',
  }
}

test('managed runtime does not persist a spawned node when scheduler admission rejects it', async () => {
  const db = createDatabase()
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async () => ({
        status: 'completed',
        output: 'should not run',
        usage: null,
        stagedChanges: [],
      }),
    }))
    const scheduler = createAgentScheduler(db, {
      governor: {
        evaluateAdmission() {
          return { admitted: false, reason: 'test_rejection' }
        },
        evaluateExecution() {
          return { granted: true, reason: null }
        },
      },
    })
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      scheduler,
    })
    assert.equal(typeof runtime.retryAgent, 'function')

    await assert.rejects(
      runtime.executeTaskGraph({
        projectId: 'project_01',
        threadId: 'thread_01',
        turnId: 'turn_rejected_01',
        rootTaskSummary: 'Reject child admission.',
        tasks: [{
          task: task('task_rejected', 'This task should not be admitted.'),
          role: role('openai', 'gpt-5.4', 'rejected-reviewer'),
          apiKey: '',
          projectFolder: 'C:/workspace/project-01',
        }],
      }),
      /Agent spawn rejected: test_rejection/,
    )

    assert.equal(
      db.prepare('SELECT COUNT(*) AS count FROM agent_nodes').get().count,
      1,
    )
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM agent_events WHERE kind = 'agent_spawned'").get().count,
      0,
    )
  } finally {
    db.close()
  }
})

test('managed runtime executes mixed-provider siblings and a grandchild through one canonical graph', async () => {
  const db = createDatabase()
  try {
    const registry = createAgentProviderRegistry()
    const adapter = createAddomManagedAgentAdapter({
      now: (() => {
        let value = TS + 10
        return () => value += 1
      })(),
      runSingleAgentFn: async (currentTask, currentRole, _apiKey, _folder, _legacy, _signal, runtime) => {
        await runtime.onAgentStreamEvent({
          kind: 'commentary',
          payload: { delta: `Working on ${currentTask.task_id}.` },
        })
        if (currentTask.task_id === 'task_parent') {
          const spawned = await runtime.managedAgentRuntime.spawnAgent({
            owner: runtime.agentCollaborationContext,
            task: 'Inspect nested behavior.',
            role: 'nested-reviewer',
            providerId: 'openrouter',
            modelId: 'anthropic/claude-sonnet-5',
            background: false,
          })
          const nested = await runtime.managedAgentRuntime.waitAgent({
            owner: runtime.agentCollaborationContext,
            targetNodeId: spawned.nodeId,
          })
          const followed = await runtime.managedAgentRuntime.followupAgent({
            owner: runtime.agentCollaborationContext,
            targetNodeId: spawned.nodeId,
            text: 'Check the follow-up conclusion.',
          })
          const followup = await runtime.managedAgentRuntime.waitAgent({
            owner: runtime.agentCollaborationContext,
            targetNodeId: followed.nodeId,
          })
          return {
            status: 'completed',
            output: `Parent received: ${nested.resultSummary}; ${followup.resultSummary}`,
            usage: null,
            stagedChanges: [],
          }
        }
        return {
          status: 'completed',
          output: `${currentRole.name} completed ${currentTask.task_id}.`,
          usage: null,
          stagedChanges: [],
        }
      },
    })
    registry.register(adapter)
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      now: (() => {
        let value = TS
        return () => value += 1
      })(),
      idFactory: (() => {
        let value = 0
        return (prefix) => `${prefix}_${String(value += 1).padStart(2, '0')}`
      })(),
      resolveChildRoute: ({ providerId, modelId, role: roleLabel }) => ({
        role: role(providerId || 'openrouter', modelId || 'model-child', roleLabel || 'child'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }),
    })

    const result = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_recursive_01',
      policyProfileId: 'high',
      delegationPolicy: resolveDelegationPolicy({ tasks: [{ task_id: 'task_parent' }, { task_id: 'task_sibling' }], requestedStep: 'plus_8', settingStep: 'plus_8' }),
      rootTaskSummary: 'Coordinate recursive review.',
      tasks: [
        {
          task: task('task_parent', 'Run a nested review.'),
          role: role('openai', 'gpt-5.4', 'parent-reviewer'),
          apiKey: '',
          projectFolder: 'C:/workspace/project-01',
        },
        {
          task: task('task_sibling', 'Review independently.'),
          role: role('openrouter', 'anthropic/claude-sonnet-5', 'sibling-reviewer'),
          apiKey: '',
          projectFolder: 'C:/workspace/project-01',
        },
      ],
    })

    assert.equal(result.status, 'completed')
    const graph = runtime.repository.getRunGraph(result.runId)
    assert.equal(graph.run.status, 'completed')
    assert.deepEqual(result.results.find(row => row.node.taskId === 'task_parent').subagentActivity,
      { started: 1, refused: 0, refusedBecauseOff: 0 }, 'a follow-up does not invent a second nested agent')
    assert.equal(graph.run.exclusiveUsage.scope, 'exclusive')
    assert.equal(graph.run.inclusiveUsage.scope, 'inclusive')
    const parentExecutionNode = graph.nodes.find((node) => node.taskId === 'task_parent')
    const nestedExecutionNode = graph.nodes.find((node) => node.depth === 2)
    const followupExecutionNode = graph.nodes.find((node) => (
      node.depth === 2 && node.id !== nestedExecutionNode.id
    ))
    const parentBinding = db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?
    `).get(parentExecutionNode.id)
    const nestedBinding = db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?
    `).get(nestedExecutionNode.id)
    const followupBinding = db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?
    `).get(followupExecutionNode.id)
    const parentConversation = JSON.parse(db.prepare(`
      SELECT contract_json FROM agent_conversations WHERE id = ?
    `).get(parentBinding.conversation_id).contract_json)
    const nestedConversation = JSON.parse(db.prepare(`
      SELECT contract_json FROM agent_conversations WHERE id = ?
    `).get(nestedBinding.conversation_id).contract_json)
    const authoredMessages = db.prepare(`
      SELECT contract_json FROM agent_messages WHERE kind = 'authored' ORDER BY created_at ASC
    `).all().map((row) => JSON.parse(row.contract_json))
    assert.equal(nestedConversation.parentConversationId, parentConversation.id)
    assert.equal(followupBinding.conversation_id, nestedConversation.id)
    assert.equal(nestedConversation.creatorTurnId.startsWith('agent_turn:'), true)
    assert.deepEqual(
      authoredMessages.map((message) => message.contentParts[0].text),
      [
        'Run a nested review.',
        'Review independently.',
        'Inspect nested behavior.',
        'Check the follow-up conclusion.',
      ],
    )
    // The root's briefs are the assistant's; the helper's brief and follow-up
    // to its own child are that helper's, so the child's view names it.
    assert.deepEqual(authoredMessages.map((message) => message.authorKind), ['orchestrator', 'orchestrator', 'agent', 'agent'])
    assert.deepEqual(authoredMessages.slice(2).map((message) => message.authorId), [parentExecutionNode.id, parentExecutionNode.id])
    assert.equal(parentConversation.createdByKind, 'orchestrator')
    assert.equal(nestedConversation.createdByKind, 'agent')
    assert.equal(nestedConversation.createdById, parentExecutionNode.id)
    const nestedView = buildAgentConversationTimeline(
      runtime.conversationRepository.getConversationProjection(nestedConversation.id).messages, { threadId: 'thread_01' })
    assert.deepEqual(nestedView.filter((message) => message.kind === 'authored').map((message) => [message.role, message.authorKind]),
      [['user', 'agent'], ['user', 'agent']])
    assert.equal(graph.run.usageProvenance.authoritativeCostUsd, 0)
    assert.deepEqual(graph.run.providerMix.sort(), ['openai', 'openrouter'])
    assert.equal(graph.nodes.length, 5)
    assert.deepEqual(
      graph.nodes.map((node) => node.depth).sort((left, right) => left - right),
      [0, 1, 1, 2, 2],
    )
    const nestedNode = graph.nodes.find((node) => node.depth === 2)
    assert.equal(
      graph.nodes
        .filter((node) => node.id !== graph.run.rootNodeId)
        .every((node) => (
          node.permissionSnapshotHash?.length === 64
          && node.capabilitySnapshotHash?.length === 64
        )),
      true,
    )
    assert.equal(
      graph.transcript.filter((segment) => segment.kind === 'agent_context_sent').length,
      4,
    )
    assert.equal(
      graph.transcript.filter((segment) => segment.kind === 'agent_context_received').length,
      4,
    )
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM agent_scheduler_entries').get().count, 0)
    const parentNode = graph.nodes.find((node) => node.id === nestedNode.parentNodeId)
    assert.equal(parentNode.taskId, 'task_parent')
    assert.match(parentNode.resultSummary, /Parent received:/)
    assert.equal(
      graph.transcript.filter((segment) => segment.kind === 'agent_commentary_delta').length,
      4,
    )
    const nestedDelivery = graph.transcript.find((segment) => (
      segment.kind === 'agent_orchestration_continuation_received'
      && segment.nodeId === parentNode.id
      && segment.payload.peerNodeId === nestedNode.id
    ))
    assert.ok(nestedDelivery)
    assert.equal(nestedDelivery.payload.continuation.source.nodeId, nestedNode.id)
    assert.equal(nestedDelivery.payload.continuation.inspectable, true)
    assert.equal(
      graph.transcript.some((segment) => (
        segment.kind === 'agent_orchestration_continuation_received'
        && segment.nodeId === graph.run.rootNodeId
        && segment.payload.peerNodeId === nestedNode.id
      )),
      false,
    )
    assert.equal(
      runtime.repository.listEvents(result.runId)
        .filter((event) => event.kind === 'agent_run_completed')
        .every((event) => event.nodeId === graph.run.rootNodeId),
      true,
    )
    const finalMessages = graph.transcript.filter((segment) => (
      segment.kind === 'agent_final_message'
    ))
    assert.equal(finalMessages.length, 4)
    assert.equal(
      finalMessages.every((segment) => String(segment.payload.text || '').includes('completed')),
      true,
    )
    const runSnapshots = runtime.repository.listEvents(result.runId)
      .filter((event) => (
        event.kind === 'agent_status_changed'
        && event.payload.entity === 'run'
      ))
      .map((event) => event.payload.snapshot)
    assert.equal(runSnapshots.some((run) => run.queuedNodeCount >= 2), true)
    assert.equal(runSnapshots.some((run) => run.activeNodeCount >= 1), true)
  } finally {
    db.close()
  }
})

test('managed runtime continues the same completed conversation after runtime re-instantiation', async () => {
  const db = createDatabase()
  const observedContexts = []
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _key, _folder, _emit, _signal, runtime) => {
        observedContexts.push(runtime.contextOwnerId)
        return {
          status: 'completed',
          output: `Completed: ${currentTask.instruction}`,
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const firstRuntime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const first = await firstRuntime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_before_restart',
      rootTaskSummary: 'Initial conversation turn.',
      tasks: [{
        task: task('task_before_restart', 'Inspect before restart.'),
        role: role('openai', 'gpt-5.4', 'restart-reviewer'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }],
    })
    const firstNode = first.results[0].node
    const conversationId = db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?
    `).get(firstNode.id).conversation_id
    const direct = await firstRuntime.continueConversation({
      conversationId,
      text: 'Inspect through the user conversation route.',
      role: role('openai', 'gpt-5.4', 'restart-reviewer'),
      apiKey: '',
      projectFolder: 'C:/workspace/project-01',
      authorKind: 'user',
      authorId: 'user_local',
    })
    assert.equal(direct.status, 'completed')
    await firstRuntime.shutdown()

    const reloadedRuntime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const continued = await reloadedRuntime.continueConversation({
      conversationId,
      text: 'Inspect after restart.',
      role: role('openai', 'gpt-5.4', 'restart-reviewer'),
      apiKey: '',
      projectFolder: 'C:/workspace/project-01',
    })
    assert.equal(continued.status, 'completed')
    // Every turn, before and after the restart, runs in the one conversation whose recorded
    // history the helper replays (agent-conversation-revival.test.mjs covers the replay).
    assert.equal(new Set(observedContexts).size, 1)
    assert.equal(observedContexts[0], `agent-context:${conversationId}`)
    const projection = reloadedRuntime.conversationRepository.getConversationProjection(conversationId)
    assert.deepEqual(projection.turns.map((turn) => turn.status), ['completed', 'completed', 'completed'])
    assert.deepEqual(
      projection.messages.map((message) => message.contentParts[0].text),
      [
        'Inspect before restart.',
        'Completed: Inspect before restart.',
        'Inspect through the user conversation route.',
        'Completed: Inspect through the user conversation route.',
        'Inspect after restart.',
        'Completed: Inspect after restart.',
      ],
    )
    assert.equal(new Set(db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE conversation_id = ?
    `).all(conversationId).map((row) => row.conversation_id)).size, 1)
    await reloadedRuntime.shutdown()
  } finally {
    db.close()
  }
})

test('managed runtime durably queues a user follow-up while the conversation turn is active', async () => {
  const db = createDatabase()
  let releaseInitial = null
  let reportStarted = null
  const initialGate = new Promise((resolve) => { releaseInitial = resolve })
  const started = new Promise((resolve) => { reportStarted = resolve })
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _key, _folder, _legacy, _signal, executionRuntime) => {
        if (currentTask.instruction === 'Hold the active turn.') {
          reportStarted(executionRuntime.agentCollaborationContext)
          await initialGate
        }
        return {
          status: 'completed',
          output: `Completed: ${currentTask.instruction}`,
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const runPromise = runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_queue_followup',
      rootTaskSummary: 'Queue a follow-up.',
      tasks: [{
        task: task('task_queue_followup', 'Hold the active turn.'),
        role: role('openai', 'gpt-5.4', 'queue-reviewer'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }],
    })
    const owner = await started
    const conversationId = db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?
    `).get(owner.nodeId).conversation_id
    const queued = await runtime.continueConversation({
      conversationId,
      text: 'Run after the active turn.',
      role: role('openai', 'gpt-5.4', 'queue-reviewer'),
      apiKey: '',
      projectFolder: 'C:/workspace/project-01',
      authorKind: 'user',
      authorId: 'user_local',
    })
    assert.equal(queued.queued, true)
    releaseInitial()
    const result = await runPromise
    const projection = runtime.conversationRepository.getConversationProjection(conversationId)
    assert.equal(result.status, 'completed')
    assert.deepEqual(projection.turns.map((turn) => turn.status), ['completed', 'completed'])
    assert.equal(projection.messages.at(-1).contentParts[0].text, 'Completed: Run after the active turn.')
    assert.deepEqual(projection.mailbox.map((entry) => entry.deliveryState), ['delivered', 'delivered'])
    await runtime.shutdown()
  } finally {
    releaseInitial?.()
    db.close()
  }
})

test('managed runtime preserves the full final message while keeping graph summaries bounded', async () => {
  const db = createDatabase()
  try {
    const fullFinal = `Completed the long review.\n\n${'Evidence line.\n'.repeat(500)}`
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async () => ({
        status: 'completed',
        output: fullFinal,
        reportMarkdown: fullFinal,
        usage: null,
        stagedChanges: [],
      }),
    }))
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
    })

    const result = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_full_final_01',
      rootTaskSummary: 'Preserve a rich child answer.',
      tasks: [{
        task: task('task_full_final', 'Return detailed evidence.'),
        role: role('openai', 'gpt-5.4', 'reviewer'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }],
    })

    const graph = runtime.repository.getRunGraph(result.runId)
    const child = graph.nodes.find((node) => node.id !== graph.run.rootNodeId)
    const final = graph.transcript.find((segment) => (
      segment.nodeId === child.id && segment.kind === 'agent_final_message'
    ))
    assert.equal(final.payload.text, fullFinal.trim())
    assert.equal(child.resultSummary.length, 4_000)
  } finally {
    db.close()
  }
})

test('managed runtime cancellation waits for the provider attempt to settle through the control plane', async () => {
  const db = createDatabase()
  let markStarted
  const started = new Promise((resolve) => {
    markStarted = resolve
  })
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (_currentTask, _currentRole, _key, _folder, _emit, signal) => {
        markStarted()
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
        return {
          status: 'aborted',
          error: 'Parent cancelled.',
          output: null,
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const controller = new AbortController()
    const execution = runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_cancel_01',
      rootTaskSummary: 'Cancel a running child.',
      abortSignal: controller.signal,
      tasks: [{
        task: task('task_cancel', 'Wait for cancellation.'),
        role: role('openai', 'gpt-5.4', 'worker'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }],
    })

    await started
    controller.abort('user_stop')
    const result = await execution
    const graph = runtime.repository.getRunGraph(result.runId)

    assert.equal(result.status, 'cancelled')
    assert.equal(result.results[0].node.status, 'cancelled')
    assert.equal(result.results[0].providerResult.status, 'cancelled')
    assert.equal(graph.run.completionReason, 'user_stop')
    const cancelledConversationId = db.prepare(`
      SELECT conversation_id FROM agent_node_conversation_bindings WHERE node_id = ?
    `).get(result.results[0].node.id).conversation_id
    assert.deepEqual(
      runtime.conversationRepository.getConversationProjection(cancelledConversationId)
        .turns.map((turn) => turn.status),
      ['cancelled'],
    )
    assert.equal(
      runtime.repository.listEvents(result.runId)
        .some((event) => event.kind === 'agent_run_completed'),
      false,
    )
  } finally {
    db.close()
  }
})

// The outer timeout includes workspace setup and recovery on a busy disk.
// Both tests still give the non-settling provider just 10 ms to shut down.
test('managed runtime shutdown bounds provider settlement and preserves isolated work for recovery', {
  timeout: 5_000,
}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-managed-shutdown-'))
  const projectFolder = path.join(root, 'project')
  const workspaceStorageRoot = path.join(root, 'agent-workspaces')
  fs.mkdirSync(projectFolder)
  fs.writeFileSync(path.join(projectFolder, 'base.txt'), 'source\n', 'utf8')
  const db = createDatabase()
  let markStarted
  const started = new Promise((resolve) => {
    markStarted = resolve
  })
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (
        _currentTask,
        _currentRole,
        _key,
        isolatedProjectFolder,
      ) => {
        fs.writeFileSync(path.join(isolatedProjectFolder, 'recover-me.txt'), 'draft\n', 'utf8')
        markStarted()
        return new Promise(() => {})
      },
    }))
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      workspaceStorageRoot,
    })
    void runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_shutdown_01',
      rootTaskSummary: 'Preserve interrupted work.',
      tasks: [{
        task: task('task_shutdown', 'Wait through shutdown.'),
        role: role('openai', 'gpt-5.4', 'worker', true),
        apiKey: '',
        projectFolder,
      }],
    })

    await started
    const shutdown = await runtime.shutdown({
      reason: 'test_shutdown',
      timeoutMs: 10,
    })

    assert.equal(shutdown.timedOut, true)
    assert.equal(shutdown.stoppedRunIds.length, 1)
    assert.equal(fs.existsSync(path.join(projectFolder, 'recover-me.txt')), false)
    const [workspace] = runtime.workspaceManager.list()
    // A timed-out shutdown keeps the isolated work for recovery instead of cleaning it up.
    assert.equal(workspace.status, 'interrupted')
    assert.equal(fs.existsSync(workspace.workspaceRoot), true)
    assert.equal(workspace.recovery.reason, 'shutdown_timeout_execution_still_running')
    const graph = runtime.repository.getRunGraph(workspace.runId)
    assert.deepEqual(graph.artifacts.map((artifact) => artifact.path), ['recover-me.txt'])
    // Startup recovery promotes the preserved draft to reviewable instead of discarding it.
    const recovery = await runtime.workspaceCleanup.recoverInterrupted()
    assert.deepEqual(recovery.recoveredWorkspaceIds, [workspace.id])
    assert.deepEqual(recovery.interruptedWorkspaceIds, [])
    assert.equal(runtime.workspaceCleanup.get(workspace.id).status, 'reviewable')
  } finally {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('managed runtime shutdown timeout without artifacts stays interrupted and keeps the workspace root', {
  timeout: 5_000,
}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-managed-shutdown-empty-'))
  const projectFolder = path.join(root, 'project')
  const workspaceStorageRoot = path.join(root, 'agent-workspaces')
  fs.mkdirSync(projectFolder)
  fs.writeFileSync(path.join(projectFolder, 'base.txt'), 'source\n', 'utf8')
  const db = createDatabase()
  let markStarted
  const started = new Promise((resolve) => {
    markStarted = resolve
  })
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async () => {
        // The executor never writes anything before it hangs past shutdown.
        markStarted()
        return new Promise(() => {})
      },
    }))
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      workspaceStorageRoot,
    })
    void runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_shutdown_empty_01',
      rootTaskSummary: 'Stop without output.',
      tasks: [{
        task: task('task_shutdown_empty', 'Wait through shutdown.'),
        role: role('openai', 'gpt-5.4', 'worker', true),
        apiKey: '',
        projectFolder,
      }],
    })

    await started
    const shutdown = await runtime.shutdown({
      reason: 'test_shutdown',
      timeoutMs: 10,
    })

    assert.equal(shutdown.timedOut, true)
    const [workspace] = runtime.workspaceManager.list()
    assert.equal(workspace.status, 'interrupted')
    assert.equal(workspace.recovery.reason, 'shutdown_timeout_execution_still_running')
    assert.equal(fs.existsSync(workspace.workspaceRoot), true)
    const graph = runtime.repository.getRunGraph(workspace.runId)
    assert.deepEqual(graph.artifacts, [])
  } finally {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('managed runtime cleans a finished run without artifacts and keeps the changes of one with artifacts', {
  timeout: 2_000,
}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-managed-finish-'))
  const projectFolder = path.join(root, 'project')
  const workspaceStorageRoot = path.join(root, 'agent-workspaces')
  fs.mkdirSync(projectFolder)
  fs.writeFileSync(path.join(projectFolder, 'base.txt'), 'source\n', 'utf8')
  const db = createDatabase()
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _key, isolatedProjectFolder) => {
        if (currentTask.task_id === 'task_with_artifact') {
          fs.writeFileSync(path.join(isolatedProjectFolder, 'agent-result.txt'), 'done\n', 'utf8')
        }
        return {
          status: 'completed',
          output: 'Done.',
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      workspaceStorageRoot,
    })
    const runTask = (turnId, taskId) => runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId,
      rootTaskSummary: 'Finish without a timeout.',
      tasks: [{
        task: task(taskId, 'Finish quickly.'),
        role: role('openai', 'gpt-5.4', 'worker', true),
        apiKey: '',
        projectFolder,
      }],
    })

    const clean = await runTask('turn_finish_clean_01', 'task_no_artifact')
    const withArtifact = await runTask('turn_finish_reviewable_01', 'task_with_artifact')

    assert.equal(clean.status, 'completed')
    assert.equal(withArtifact.status, 'completed')
    assert.deepEqual(runtime.repository.getRunGraph(clean.runId).artifacts, [])
    assert.deepEqual(
      runtime.repository.getRunGraph(withArtifact.runId).artifacts.map((artifact) => artifact.path),
      ['agent-result.txt'],
    )
    const [cleanWorkspace] = runtime.workspaceManager.list({ runId: clean.runId })
    const [reviewWorkspace] = runtime.workspaceManager.list({ runId: withArtifact.runId })
    assert.equal(cleanWorkspace.status, 'cleaned')
    assert.equal(fs.existsSync(cleanWorkspace.workspaceRoot), false)
    assert.equal(reviewWorkspace.status, 'reviewable')
    // The change can still be applied without the helper's copy of the project.
    assert.equal(fs.existsSync(reviewWorkspace.workspaceRoot), false)
    const [change] = runtime.repository.getRunGraph(withArtifact.runId).artifacts
    runtime.mergeQueue.enqueue({ runId: withArtifact.runId, artifactId: change.id })
    assert.equal((await runtime.mergeQueue.processNext()).entry.status, 'applied')
    assert.equal(fs.readFileSync(path.join(projectFolder, 'agent-result.txt'), 'utf8'), 'done\n')
  } finally {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('managed runtime keeps the run open until recursively spawned background work is terminal', {
  timeout: 2_000,
}, async () => {
  const db = createDatabase()
  let markChildStarted
  let releaseChild
  const childStarted = new Promise((resolve) => {
    markChildStarted = resolve
  })
  const childRelease = new Promise((resolve) => {
    releaseChild = resolve
  })
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, _role, _key, _folder, _emit, _signal, runtime) => {
        if (currentTask.task_id === 'task_parent_background') {
          await runtime.managedAgentRuntime.spawnAgent({
            owner: runtime.agentCollaborationContext,
            task: 'Finish in the background.',
            role: 'background-reviewer',
            providerId: 'openrouter',
            modelId: 'anthropic/claude-sonnet-5',
            background: true,
          })
          return {
            status: 'completed',
            output: 'Parent returned.',
            usage: null,
            stagedChanges: [],
          }
        }
        markChildStarted()
        await childRelease
        return {
          status: 'completed',
          output: 'Background child returned.',
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      resolveChildRoute: ({ providerId, modelId, role: roleLabel }) => ({
        role: role(providerId, modelId, roleLabel),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }),
    })
    let executionSettled = false
    const execution = runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_background_01',
      delegationPolicy: resolveDelegationPolicy({ tasks: [{ task_id: 'task_parent_background' }], requestedStep: 'plus_8', settingStep: 'plus_8' }),
      rootTaskSummary: 'Run background work.',
      tasks: [{
        task: task('task_parent_background', 'Spawn background work.'),
        role: role('openai', 'gpt-5.4', 'parent'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }],
    }).then((result) => {
      executionSettled = true
      return result
    })

    await childStarted
    await Promise.resolve()
    assert.equal(executionSettled, false)
    releaseChild()
    const result = await execution
    const graph = runtime.repository.getRunGraph(result.runId)

    assert.equal(graph.run.status, 'completed')
    assert.equal(graph.nodes.find((node) => node.depth === 2).status, 'completed')
  } finally {
    db.close()
  }
})

test('managed runtime retries a transient failure as a new attempt under the same node', async () => {
  const db = createDatabase()
  let calls = 0
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async () => {
        calls += 1
        if (calls === 1) {
          return {
            status: 'rate_limited',
            error: 'Transient provider rate limit.',
            output: null,
            usage: null,
            stagedChanges: [],
          }
        }
        return {
          status: 'completed',
          output: 'Recovered on the retry attempt.',
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const result = await runtime.executeTaskGraph({
      projectId: 'project_01',
      threadId: 'thread_01',
      turnId: 'turn_retry_01',
      rootTaskSummary: 'Retry transient work.',
      tasks: [{
        task: task('task_retry', 'Retry once if transient.'),
        role: role('openai', 'gpt-5.4', 'worker'),
        apiKey: '',
        projectFolder: 'C:/workspace/project-01',
      }],
    })
    const graph = runtime.repository.getRunGraph(result.runId)

    assert.equal(calls, 2)
    assert.equal(result.results[0].attemptCount, 2)
    assert.equal(result.results[0].providerResult.status, 'completed')
    assert.equal(graph.nodes.filter((node) => node.depth === 1).length, 1)
    assert.deepEqual(
      graph.attempts.map((attempt) => attempt.attemptNumber),
      [1, 2],
    )
    assert.equal(graph.attempts[0].stopReason, 'retryable_failure')
    assert.equal(graph.attempts[1].status, 'completed')
    assert.equal(new Set(graph.attempts.map((attempt) => attempt.workspaceId)).size, 2)
    assert.equal(runtime.workspaceManager.list({ runId: result.runId }).length, 2)
  } finally {
    db.close()
  }
})

test('managed runtime persists measured spend before checking the shared run cost budget', async () => {
  const db = createDatabase()
  let charged = 0
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (...args) => {
        const runtime = args[6]
        charged = runtime.agentCollaborationContext.policyLimits.maxCostUsd + 1
        const usage = { inputTokens: 100, outputTokens: 20, totalTokens: 120, costUsd: charged, costAvailable: true }
        runtime.onUsageUpdate(usage)
        assert.throws(runtime.assertCostBudget, { code: 'agent_cost_limit' })
        return { status: 'failed', error: 'This turn reached its cost limit.', usage, stagedChanges: [] }
      },
    }))
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_spend',
      rootTaskSummary: 'Check measured spending.', tasks: [{ task: task('spend', 'Report usage.'),
        role: role('openai', 'gpt-5.4', 'worker'), apiKey: '', projectFolder: 'C:/workspace/project-01' }] })
    const graph = runtime.repository.getRunGraph(result.runId)
    assert.ok(graph.attempts[0].usage, graph.nodes.map(node => node.errorSummary).filter(Boolean).join('\n'))
    assert.equal(graph.attempts[0].usage.costUsd, charged)
    assert.equal(graph.attempts[0].usage.costAvailable, true)
    assert.equal(graph.attempts[0].status, 'failed')
  } finally { db.close() }
})

test('managed runtime keeps what each helper request read, cached and wrote, beside the running total', async () => {
  const db = createDatabase()
  const requests = [
    { inputTokens: 4500, outputTokens: 90, totalTokens: 4590, reasoningTokens: 40, inputTokenDetails: { cacheReadTokens: 0 } },
    { inputTokens: 9800, outputTokens: 120, totalTokens: 9920, reasoningTokens: 10, inputTokenDetails: { cacheReadTokens: 4480 } },
  ]
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (...args) => {
        const usage = createUsage()
        for (const request of requests) {
          recordAgentRoundUsage(usage, request, { providerId: 'openai', model: 'gpt-5.4', authMethod: 'api_key',
            ...(request === requests[1] ? { purpose: 'summary' } : {}), runtime: args[6] })
        }
        return { status: 'completed', result: 'Done.', usage, stagedChanges: [] }
      },
    }))
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_requests',
      rootTaskSummary: 'Check request figures.', tasks: [{ task: task('requests', 'Make two requests.'),
        role: role('openai', 'gpt-5.4', 'worker'), apiKey: '', projectFolder: 'C:/workspace/project-01' }] })
    const recorded = db.prepare(`SELECT payload_json FROM agent_events WHERE run_id = ? AND kind = 'agent_status_changed' ORDER BY run_sequence`)
      .all(result.runId).map((row) => JSON.parse(row.payload_json)).filter((payload) => payload.requestUsage)
    assert.deepEqual(recorded.map(({ requestUsage: r }) => [r.purpose, r.providerId, r.modelId, r.inputTokens, r.cachedInputTokens, r.outputTokens, r.reasoningTokens]), [
      ['step', 'openai', 'gpt-5.4', 4500, 0, 90, 40],
      ['summary', 'openai', 'gpt-5.4', 9800, 4480, 120, 10],
    ])
    assert.equal(recorded.at(-1).snapshot.usage.inputTokens, 14300)
    assert.equal(recorded.at(-1).snapshot.usage.cachedInputTokens, 4480)
  } finally { db.close() }
})

test('managed runtime isolates concurrent cross-provider writes across projects and captures artifacts', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-managed-workspaces-'))
  const projectA = path.join(root, 'project-a')
  const projectB = path.join(root, 'project-b')
  const storageRoot = path.join(root, 'agent-workspaces')
  fs.mkdirSync(projectA)
  fs.mkdirSync(projectB)
  fs.writeFileSync(path.join(projectA, 'base.txt'), 'project-a\n', 'utf8')
  fs.writeFileSync(path.join(projectB, 'base.txt'), 'project-b\n', 'utf8')
  const db = createDatabase()
  try {
    db.prepare('UPDATE workspace_projects SET path = ? WHERE id = ?')
      .run(projectA, 'project_01')
    db.prepare(`
      INSERT INTO workspace_projects (
        id, path, name, created_at, last_opened_at, last_worked_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run('project_02', projectB, 'Project 02', TS, TS, TS)
    db.prepare(`
      INSERT INTO chat_threads (
        id, project_id, title, created_at, updated_at, last_viewed_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run('thread_02', 'project_02', 'Second project', TS, TS, TS)
    const seenFolders = []
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({
      runSingleAgentFn: async (currentTask, currentRole, _key, projectFolder) => {
        seenFolders.push(projectFolder)
        const content = `${currentRole.providerId}:${currentTask.task_id}\n`
        fs.writeFileSync(path.join(projectFolder, 'agent-result.txt'), content, 'utf8')
        return {
          status: 'completed',
          output: `${currentRole.name} completed.`,
          usage: null,
          stagedChanges: [],
        }
      },
    }))
    const runtime = createManagedAgentRuntime({
      db,
      adapterRegistry: registry,
      workspaceStorageRoot: storageRoot,
    })

    const [first, second] = await Promise.all([
      runtime.executeTaskGraph({
        projectId: 'project_01',
        threadId: 'thread_01',
        turnId: 'turn_workspace_a',
        rootTaskSummary: 'Write in project A.',
        tasks: [{
          task: task('task_workspace_a', 'Write A.'),
          role: role('openai', 'gpt-5.4', 'writer-a', true),
          apiKey: '',
          projectFolder: projectA,
        }],
      }),
      runtime.executeTaskGraph({
        projectId: 'project_02',
        threadId: 'thread_02',
        turnId: 'turn_workspace_b',
        rootTaskSummary: 'Write in project B.',
        tasks: [{
          task: task('task_workspace_b', 'Write B.'),
          role: role('openrouter', 'anthropic/claude-sonnet-5', 'writer-b', true),
          apiKey: '',
          projectFolder: projectB,
        }],
      }),
    ])

    assert.equal(first.status, 'completed')
    assert.equal(second.status, 'completed')
    assert.equal(fs.existsSync(path.join(projectA, 'agent-result.txt')), false)
    assert.equal(fs.existsSync(path.join(projectB, 'agent-result.txt')), false)
    assert.equal(seenFolders.every((folder) => ![projectA, projectB].includes(folder)), true)
    const firstGraph = runtime.repository.getRunGraph(first.runId)
    const secondGraph = runtime.repository.getRunGraph(second.runId)
    assert.deepEqual(firstGraph.artifacts.map((artifact) => artifact.path), ['agent-result.txt'])
    assert.deepEqual(secondGraph.artifacts.map((artifact) => artifact.path), ['agent-result.txt'])
    assert.equal(firstGraph.artifacts[0].nodeId, first.results[0].node.id)
    assert.equal(secondGraph.artifacts[0].nodeId, second.results[0].node.id)
    assert.notEqual(firstGraph.artifacts[0].workspaceId, secondGraph.artifacts[0].workspaceId)
    assert.equal(runtime.workspaceManager.list({ status: 'reviewable' }).length, 2)
  } finally {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})


test('delegation root records its own route independently from the first helper', async () => {
  const db = createDatabase()
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => ({ status: 'completed', output: 'Done.', usage: null, stagedChanges: [] }) }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
  try {
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root_route',
      rootRoute: { providerId: 'deepseek', modelId: 'deepseek-flash' }, rootTaskSummary: 'Review.',
      tasks: [{ task: task('helper', 'Review.'), role: role('openrouter', 'deepseek/deepseek-flash', 'reviewer'), projectFolder: '.' }] })
    const graph = runtime.repository.getRunGraph(result.runId)
    const root = graph.nodes.find(node => node.id === graph.run.rootNodeId)
    assert.equal(root.providerId, 'deepseek')
    assert.equal(root.modelId, 'deepseek-flash')
    assert.equal(root.providerCapabilitySnapshot.providerId, 'deepseek')
    assert.ok(graph.run.providerMix.includes('deepseek'))
    assert.ok(graph.run.providerMix.includes('openrouter'))
  } finally { await runtime.shutdown(); db.close() }
})

test('a stop that arrives while the provider session is still being created never starts the attempt', {
  timeout: 3_000,
}, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-stop-create-'))
  const projectFolder = path.join(root, 'project')
  fs.mkdirSync(projectFolder)
  const db = createDatabase()
  let releaseCreate
  const gate = new Promise((resolve) => { releaseCreate = resolve })
  let createEntered
  const entered = new Promise((resolve) => { createEntered = resolve })
  let providerRuns = 0
  let creates = 0
  try {
    const base = createAddomManagedAgentAdapter({ runSingleAgentFn: async () => {
      providerRuns += 1
      return { status: 'completed', output: 'done', rawOutput: 'done', usage: null, stagedChanges: [] }
    } })
    const adapter = Object.freeze({
      ...base,
      create: async (...args) => {
        creates += 1
        if (creates === 1) { createEntered(); await gate }
        return base.create(...args)
      },
    })
    const registry = createAgentProviderRegistry()
    registry.register(adapter)
    const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(root, 'agent-workspaces') })
    const finished = runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_stop_create',
      rootTaskSummary: 'Stop during create.',
      tasks: [
        { task: task('task_stop_create', 'Never start.'), role: role('openai', 'gpt-5.4', 'worker', true), apiKey: '', projectFolder },
        { task: task('task_sibling', 'Keep going.'), role: role('openai', 'gpt-5.4', 'worker', true), apiKey: '', projectFolder },
      ],
    }).catch(() => null)
    await entered
    const runId = db.prepare('SELECT id FROM agent_runs').get().id
    const firstChild = runtime.repository.getRunGraph(runId).nodes.find((node) => node.parentNodeId)
    runtime.controlService.stopNode({ runId, nodeId: firstChild.id, reason: 'user_stop' })
    releaseCreate()
    await finished
    await runtime.shutdown()
    const graph = runtime.repository.getRunGraph(runId)
    const stopped = graph.attempts.find((attempt) => attempt.nodeId === firstChild.id)
    assert.equal(providerRuns, 1, 'only the sibling reaches the provider')
    assert.equal(graph.transcript.filter((segment) => segment.nodeId === firstChild.id && segment.kind === 'agent_started').length, 0)
    assert.equal(stopped.status, 'cancelled')
    assert.equal(graph.nodes.find((node) => node.id === firstChild.id).status, 'cancelled')
  } finally {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
