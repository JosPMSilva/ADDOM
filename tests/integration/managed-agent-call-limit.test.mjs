import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-managed-call-limit-'))
process.env.ADDOM_USER_DATA_PATH = path.join(folder, 'profile')
const { runMigrations } = await import('../../src/main/memory/db-migrations.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { seedAgentWorkspace } = await import('../helpers/agent-runtime-fixtures.mjs')
const { createManagedAgentRuntime } = await import('../../src/main/agents/agent-managed-runtime.mjs')
const { createAddomManagedAgentAdapter } = await import('../../src/main/agents/providers/addom-managed-agent-adapter.mjs')
const { createAgentProviderRegistry } = await import('../../src/main/agents/providers/agent-provider-registry.mjs')
const { __setCreateStreamWithToolsForTests, __resetCreateStreamWithToolsForTests } = await import('../../src/main/api-clients/ai-provider.mjs')
test.after(() => { closeDb(); fs.rmSync(folder, { recursive: true, force: true }) })

for (const lastCall of ['answer', 'tool']) test(`a managed helper whose last capped call ${lastCall === 'answer' ? 'answers completes the run' : 'asks for a tool is cut off'}`, async () => {
  const db = new Database(':memory:'); db.pragma('foreign_keys=ON'); runMigrations(db); seedAgentWorkspace(db)
  const project = path.join(folder, lastCall); fs.mkdirSync(project)
  fs.writeFileSync(path.join(project, 'notes.txt'), 'Evidence\n')
  db.prepare("UPDATE workspace_projects SET path=? WHERE id='project_01'").run(project)
  const registry = createAgentProviderRegistry(); registry.register(createAddomManagedAgentAdapter())
  const runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(folder, `work-${lastCall}`) })
  let calls = 0
  __setCreateStreamWithToolsForTests(async () => {
    calls++
    if (calls === 1 || lastCall === 'tool') return { text: '', usage: {}, toolCalls: [{ id: `read-${calls}`, name: 'read_file', input: { path: 'notes.txt' } }] }
    return { text: 'notes.txt holds evidence; nothing else was checked.', usage: {}, toolCalls: [] }
  })
  try {
    const run = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'root', rootTaskSummary: 'Inspect notes.',
      tasks: [{ task: { task_id: 'inspect', instruction: 'Read notes.txt, then report.', expected_output_format: 'summary' },
        role: { id: 'inspector', name: 'Inspector', providerId: 'anthropic', model: 'fixture' }, apiKey: 'offline', projectFolder: project,
        agentRuntime: { policy: { maxAgentCalls: 2 } } }] })
    assert.equal(calls, 2)
    const result = run.results[0]
    const legacy = result.providerResult.legacyResult
    const finished = db.prepare("SELECT kind FROM agent_events WHERE kind IN ('agent_run_completed','agent_run_failed')").all().map(r => r.kind)
    if (lastCall === 'answer') {
      assert.equal(legacy.status, 'completed', legacy.error)
      assert.equal(legacy.stopReason, 'max_tool_rounds')
      assert.equal(result.providerResult.stopReason, 'max_tool_rounds')
      assert.equal(result.node.status, 'completed')
      assert.deepEqual(finished, ['agent_run_completed'])
    } else {
      assert.equal(legacy.status, 'failed')
      assert.equal(legacy.partial, true)
      assert.equal(result.node.status, 'failed')
      assert.deepEqual(finished, ['agent_run_failed'])
    }
  } finally { __resetCreateStreamWithToolsForTests(); await runtime.shutdown(); db.close() }
})
