import assert from 'node:assert/strict'
import test from 'node:test'
import Database from 'better-sqlite3'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { finalizeInterruptedManagedRuns } from '../../src/main/agents/agent-managed-restart-finalization.mjs'

test('startup closes interrupted managed runs and conversations without discarding completed reports', async () => {
  const db = new Database(':memory:')
  let restartedDb, runtime, restarted
  let release
  const pending = new Promise(resolve => { release = resolve })
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (task) => {
    if (task.task_id === 'unfinished') await pending
    return { status: 'completed', reportMarkdown: `Report for ${task.task_id}`, usage: null }
  } }))
  try {
    runMigrations(db); seedAgentWorkspace(db)
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const execution = runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'restart_turn', rootTaskSummary: 'Review both.',
      tasks: ['finished', 'unfinished'].map(id => ({
        task: { task_id: id, instruction: `Review ${id}`, expected_output_format: 'summary' },
        role: { id: 'reviewer', name: 'Reviewer', providerId: 'ollama', model: 'fixture' },
        apiKey: '', projectFolder: 'C:/workspace/project-01',
      })),
    })
    execution.catch(() => {})
    let graph
    for (let index = 0; index < 300; index += 1) {
      const row = db.prepare('SELECT id FROM agent_runs').get()
      graph = row && runtime.repository.getRunGraph(row.id)
      if (graph?.nodes.some(node => node.taskId === 'finished' && node.status === 'completed')
        && graph.nodes.some(node => node.taskId === 'unfinished' && node.status === 'running')) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.ok(graph.nodes.some(node => node.taskId === 'unfinished' && node.status === 'running'))
    assert.deepEqual(finalizeInterruptedManagedRuns({ db, registry: { list: () => [{ owned: true }] },
      runService: runtime.runService, conversationLifecycle: { cancelMany: () => assert.fail('Live run must stay active') },
    }), [])
    // A byte-for-byte durable snapshot has no controllers in the new process.
    restartedDb = new Database(db.serialize())
    restarted = createManagedAgentRuntime({ db: restartedDb, adapterRegistry: registry })
    await restarted.ready()
    const recovered = restarted.repository.getRunGraph(graph.run.id)
    assert.equal(recovered.run.status, 'cancelled')
    assert.equal(recovered.run.completionReason, 'application_restart')
    assert.equal(recovered.run.activeNodeCount, 0)
    assert.equal(recovered.run.queuedNodeCount, 0)
    assert.equal(recovered.run.terminalNodeCount, recovered.nodes.length)
    const completed = recovered.nodes.find(node => node.taskId === 'finished')
    assert.equal(completed.status, 'completed')
    assert.equal(completed.resultSummary, 'Report for finished')
    const interrupted = recovered.nodes.find(node => node.taskId === 'unfinished')
    assert.equal(interrupted.status, 'cancelled')
    const binding = restarted.conversationRepository.getTurnBindingForAttempt(interrupted.attemptId)
    const conversation = restarted.conversationRepository.getConversationProjection(binding.conversationId)
    assert.equal(conversation.turns.at(-1).status, 'cancelled')
    assert.equal(conversation.turns.at(-1).finishedAt !== null, true)
    await restarted.ready()
    assert.equal(restarted.repository.listEvents(graph.run.id).filter(event => event.kind === 'agent_run_cancelled').length, 1)
    release()
    await execution
    assert.equal(runtime.repository.getRunGraph(graph.run.id).run.status, 'completed', 'live controllers remain untouched')
  } finally {
    release()
    await runtime?.shutdown(); await restarted?.shutdown()
    restartedDb?.close(); db.close()
  }
})
