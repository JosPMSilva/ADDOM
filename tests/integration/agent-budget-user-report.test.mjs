import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { createAgentBudgetLimitError } from '../../src/main/moa/agent-budget-limit-report.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { createAgentRunQueryService } from '../../src/main/agents/agent-run-query-service.mjs'
import { projectAgentEvent } from '../../src/main/agents/agent-run-renderer-projection.mjs'
import { persistManagedFinalMessage } from '../../src/main/agents/agent-managed-final-message.mjs'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { unified } from 'unified'
import remarkParse from 'remark-parse'

const history = [
  { role: 'assistant', content: 'Earlier agent notes.' },
  { role: 'tool', content: [{ type: 'tool-result', toolName: 'fetch_page',
    output: { type: 'error-text', value: 'Tool error: fetch_page rate limit exceeded. Retry after 1166 ms.' } }] },
]

test('a budget report keeps generated English notices model-facing and user findings separate', () => {
  for (const limitType of ['tool_rounds', 'cost']) {
    const partial = createAgentBudgetLimitError({ limitType, limit: 2, history, finalText: 'No price was verified.' }).partialResult
    assert.equal(partial.userReport, 'No price was verified.')
    assert.equal(partial.reportMarkdown, partial.userReport)
    assert.match(partial.output, /Observed tool results:[\s\S]*fetch_page: failed/)
    assert.match(partial.rawOutput, /Retry after 1166 ms/)
    assert.doesNotMatch(partial.userReport, /Earlier agent notes|fetch_page|1166|Observed tool results|Latest agent response|Incomplete agent report/)
    assert.equal(partial.partial, true)
  }
})

test('empty, earlier, structured and capped user reports contain only the agent text', () => {
  const empty = createAgentBudgetLimitError().partialResult
  assert.equal(empty.userReport, '')
  const notes = createAgentBudgetLimitError({ history }).partialResult
  assert.match(notes.userReport, /Earlier agent notes\./)
  assert.doesNotMatch(notes.userReport, /fetch_page/)
  const long = createAgentBudgetLimitError({ finalText: 'Evidence '.repeat(3000), maxOutputChars: 500 }).partialResult
  assert.ok(long.userReport.length <= 500)
  assert.ok(long.userReport.startsWith('Evidence '))
  const structured = createAgentBudgetLimitError({ finalText: '{"incomplete":', maxOutputChars: 500 }).partialResult
  assert.equal(unified().use(remarkParse).parse(structured.userReport).children[0].type, 'code')
  const fence = createAgentBudgetLimitError({ finalText: '```text\nPartial code' }).partialResult
  const tree = unified().use(remarkParse).parse(fence.userReport)
  assert.equal(tree.children[0].type, 'code')
})

test('no authored findings produces no invented English final message', () => {
  const result = { ...createAgentBudgetLimitError().partialResult, summary: 'Model-facing stop diagnostic.' }
  let writes = 0
  persistManagedFinalMessage({ result,
    eventStore: { append: () => { writes++ } },
    conversationRepository: { appendFinalForAttempt: () => { writes++ } } })
  assert.equal(writes, 0)
  assert.match(result.rawOutput, /Incomplete agent report/)
})

test('the managed closing message stores only the user report while the parent result retains raw observations', async () => {
  const db = new Database(':memory:')
  runMigrations(db); seedAgentWorkspace(db)
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-budget-display-'))
  const partial = createAgentBudgetLimitError({ history, finalText: 'No verified offer.', limitType: 'cost', limit: 5 }).partialResult
  const registry = createAgentProviderRegistry()
  registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async () => ({
    status: 'failed', error: 'Configured tool-round limit.', usage: null, stagedChanges: [], ...partial,
  }) }))
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'workspaces') })
  const live = []
  runtime.eventStore.subscribe(events => live.push(...events.map(projectAgentEvent)))
  try {
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'partial',
      rootTaskSummary: 'Inspect.', tasks: [{ task: { task_id: 'scout', instruction: 'Inspect.' },
        role: { id: 'scout', name: 'Scout', providerId: 'anthropic', model: 'fixture' }, apiKey: 'fixture', projectFolder: folder }] })
    const row = result.results[0]
    assert.equal(row.providerResult.summary, partial.userReport)
    assert.match(row.providerResult.legacyResult.output, /fetch_page: failed/)
    const binding = runtime.conversationRepository.getConversationBindingForNode(row.node.id)
    const conversation = runtime.conversationRepository.getConversationProjection(binding.conversationId)
    const final = conversation.messages.find(message => message.kind === 'final')
    assert.equal(final.contentParts[0].text, partial.userReport)
    assert.equal(live.find(event => event.kind === 'agent_final_message').payload.text, partial.userReport)
    const query = createAgentRunQueryService({ db, repository: runtime.repository })
    const saved = query.getConversationTranscriptPage({ projectId: 'project_01', threadId: 'thread_01', runId: result.runId, nodeId: row.node.id })
    assert.equal(saved.items.find(item => item.kind === 'agent_final_message').content, partial.userReport)
    const recorded = runtime.repository.getRunGraph(result.runId).attempts.find(attempt => attempt.nodeId === row.node.id)
    assert.equal(recorded.stopReason, 'max_cost')
    const finalEvent = live.find(event => event.kind === 'agent_final_message')
    assert.equal(finalEvent.payload.stopReason, 'max_cost')
    assert.doesNotMatch(row.providerResult.summary, /Partial results|tool-round|fetch_page|1166/)
    assert.equal(conversation.turns[0].status, 'failed', 'a short closing message must not claim completion')
  } finally {
    await runtime.shutdown(); db.close(); fs.rmSync(folder, { recursive: true, force: true })
  }
})
