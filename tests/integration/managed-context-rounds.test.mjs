import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-managed-context-rounds-'))
process.env.ADDOM_USER_DATA_PATH = path.join(folder, 'profile')
const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
const { fixtureResponse } = await import('./context-summary-fixture.mjs')
test.after(() => { closeDb(); fs.rmSync(folder, { recursive: true, force: true }) })
for (const mode of ['agent', 'background', 'quota']) test(`real ${mode} dispatch compacts between completed batches and handles summary failure`, async () => {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, mode); fs.mkdirSync(project)
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  for (let n = 1; n <= 18; n++) fs.writeFileSync(path.join(project, `${n}.txt`), `FILE_${n}\n` + 'row '.repeat(1800))
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, `work-${mode}`) })
  let calls = 0, summaryCalls = 0, sawSummary = false
  const notices = []
  __setCreateStreamWithToolsForTests(async (_p, _k, messages, options) => {
    calls++
    assert.equal(options.contextBudget.inputCeilingTokens, 14200)
    assert.equal(options.contextOrigin, mode === 'background' ? 'background' : 'agent')
    // The budget is stated once, in the task's own text (recorded with it), wherever compaction leaves it.
    const budgetMentions = messages.filter(m => /This task has 30 calls\./.test(typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).length
    assert.equal(budgetMentions, 1)
    assert.equal(messages.filter(m => m.addomRuntime?.kind === 'agent_round_budget').length, 0)
    sawSummary ||= messages.some(m => m.addomContext?.kind === 'checkpoint_summary')
    const text = `OBS_${calls} ` + 'reasoned observation '.repeat(50)
    assert.equal(options.maxOutputTokens, undefined, 'a helper sends no output cap of its own, as the main chat does')
    return calls > 18 ? { text: 'Completed the file inspection.', toolCalls: [], usage: {} }
      : { text, usage: {}, toolCalls: [{ id: `read-${calls}`, name: 'read_file', input: { path: `${calls}.txt` } }] }
  })
  try {
    const run = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Inspect files.',
      tasks: [{ task: { task_id: 'inspect', instruction: 'Read files 1.txt to 18.txt, then report.', expected_output_format: 'summary' },
        role: { id: 'inspector', name: 'Inspector', providerId: 'anthropic', model: 'fixture' }, apiKey: 'offline', projectFolder: project, background: mode === 'background',
        // A call cap, so its budget note is checked to stay single across compaction.
        agentRuntime: { policy: { maxAgentCalls: 30 }, contextModelLimits: { inputTokens: 16000, outputTokens: 1800 }, onAgentContextNotice: n => notices.push(n),
          compactionSummarizer: async (_p, _k, rows) => { summaryCalls++
            if (mode === 'quota') throw Object.assign(new Error('Offline quota fixture'), { code: 'insufficient_quota' })
            return fixtureResponse(rows) } } }] })
    const result = run.results[0].providerResult.legacyResult
    assert.equal(result.status, mode === 'quota' ? 'failed' : 'completed', result.error)
    if (mode === 'quota') {
      assert.ok(calls > 1 && calls < 19)
      assert.equal(summaryCalls, 1)
      assert.equal(result.contextCompaction.reportToParent, true)
      assert.equal(result.retryable, false)
    } else {
      assert.equal(calls, 19)
      assert.ok(summaryCalls > 0 && sawSummary)
      assert.ok(notices.some(n => n.kind === 'context_compacted'))
      const heads = db.prepare('SELECT DISTINCT thread_id FROM continuity_checkpoints').all()
      assert.equal(heads.length, 1); assert.ok(heads[0].thread_id.startsWith('agent-context:'))
    }
    assert.equal(db.prepare('SELECT COUNT(*) n FROM chat_events').get().n, 0)
    const sources = db.prepare('SELECT source_json FROM continuity_event_sources').all().map(row => JSON.parse(row.source_json))
    const captures = sources.filter(s => ['tool_pending', 'tool_result'].includes(s.kind))
    assert.ok(captures.length > 0)
    assert.ok(captures.every(s => s.meta.captureProducer === 'worker_tool' && s.meta.contextEvidence.providerId === 'anthropic'
      && s.meta.contextEvidence.model === 'fixture'))
    assert.ok(sources.some(s => s.kind === 'tool_execution_started'))
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})

test("a helper compacts at the provider's compact-at setting, below its window point", async () => {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, 'configured'); fs.mkdirSync(project)
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  for (let n = 1; n <= 12; n++) fs.writeFileSync(path.join(project, `${n}.txt`), `FILE_${n}\n` + 'row '.repeat(1800))
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, 'work-configured') })
  let calls = 0, summaryCalls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls++
    return calls > 12 ? { text: 'Completed the file inspection.', toolCalls: [], usage: {} }
      : { text: `OBS_${calls}`, usage: {}, toolCalls: [{ id: `read-${calls}`, name: 'read_file', input: { path: `${calls}.txt` } }] }
  })
  try {
    // About 22k tokens of reads in a 200k window: only the 8k setting makes it compact.
    const run = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Inspect files.',
      tasks: [{ task: { task_id: 'inspect', instruction: 'Read files 1.txt to 12.txt, then report.', expected_output_format: 'summary' },
        role: { id: 'inspector', name: 'Inspector', providerId: 'anthropic', model: 'fixture' }, apiKey: 'offline', projectFolder: project,
        agentRuntime: { contextModelLimits: { inputTokens: 200000, outputTokens: 1800 },
          providerRuntimeSettings: { anthropic: { autoCompactTokenLimit: 8000 } },
          compactionSummarizer: async (_p, _k, rows) => { summaryCalls++; return fixtureResponse(rows) } } }] })
    const result = run.results[0].providerResult.legacyResult
    assert.equal(result.status, 'completed', result.error)
    assert.ok(summaryCalls > 0)
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})
