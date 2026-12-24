import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { projectAgentRunGraph } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { createAgentRunState, hydrateAgentRunSnapshot } from '../../src/renderer/store/agents/agent-run-reducer.mjs'
import { selectAgentNavigatorModel } from '../../src/renderer/store/agents/agent-navigator-view-model.mjs'

test('a cutoff stores the full partial final message and remains a failed attempt after hydration', async () => {
  const db = new Database(':memory:')
  let runtime
  try {
    runMigrations(db); seedAgentWorkspace(db)
    const report = `Incomplete report.\n\n${'Supported finding.\n'.repeat(700)}LAST FINDING`
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => ({
      status: 'failed', partial: true, stopReason: 'max_tool_rounds',
      error: 'Agent reached its round limit.', reportMarkdown: report, usage: null,
    }) }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry })
    const result = await runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'partial_turn', rootTaskSummary: 'Review.',
      tasks: [{ task: { task_id: 'review', instruction: 'Review.', expected_output_format: 'summary' },
        role: { id: 'reviewer', name: 'Reviewer', providerId: 'anthropic', model: 'fixture' },
        apiKey: '', projectFolder: 'C:/workspace/project-01' }],
    })
    const graph = runtime.repository.getRunGraph(result.runId)
    const child = graph.nodes.find(node => node.parentNodeId)
    assert.equal(child.status, 'failed', 'partial work must never become completed')
    assert.ok(child.errorSummary.length <= 4000)
    const partial = graph.transcript.find(segment => segment.nodeId === child.id && segment.kind === 'agent_final_message')
    assert.ok(partial, `the partial report must be inspectable as a final message: ${child.errorSummary}`)
    assert.match(partial.payload.text, /LAST FINDING$/)
    const attempt = graph.attempts.find(item => item.nodeId === child.id)
    assert.equal(attempt.stopReason, 'max_tool_rounds')
    const state = hydrateAgentRunSnapshot(createAgentRunState(), projectAgentRunGraph(graph))
    const navigator = selectAgentNavigatorModel(state, { projectId: 'project_01', threadId: 'thread_01' })
    assert.equal(navigator.active.length, 0)
    const row = navigator.done.find(item => item.nodeId === child.id)
    assert.equal(row.status, 'cut_off')
    assert.equal(row.attentionStatus, 'cut_off')
    const binding = runtime.conversationRepository.getTurnBindingForAttempt(attempt.id)
    const conversation = runtime.conversationRepository.getConversationProjection(binding.conversationId)
    assert.equal(conversation.turns.at(-1).status, 'failed')
    assert.ok(conversation.turns.at(-1).finalMessageId)
    assert.match(conversation.messages.at(-1).contentParts[0].text, /LAST FINDING$/)
  } finally { await runtime?.shutdown(); db.close() }
})
