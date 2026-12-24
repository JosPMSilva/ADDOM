import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'

test('completed agent output and workspace survive an artifact capture failure', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-capture-failure-'))
  const projectFolder = path.join(root, 'project')
  fs.mkdirSync(projectFolder)
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  let runtime
  let calls = 0
  try {
    const registry = createAgentProviderRegistry()
    registry.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (_task, _role, _key, workspace) => {
      calls += 1
      fs.writeFileSync(path.join(workspace, 'draft.txt'), 'draft')
      db.exec("CREATE TRIGGER fail_artifact BEFORE INSERT ON agent_events WHEN NEW.kind = 'agent_artifact_staged' BEGIN SELECT RAISE(ABORT, 'capture failed'); END")
      return { status: 'completed', output: 'Distinct completed findings.', rawOutput: 'Distinct completed findings.', usage: null }
    } }))
    runtime = createManagedAgentRuntime({ db, adapterRegistry: registry, workspaceStorageRoot: path.join(root, 'workspaces') })
    const result = await runtime.executeTaskGraph({ projectId: 'project_01', threadId: 'thread_01', turnId: 'turn_capture',
      rootTaskSummary: 'Review.', tasks: [{ task: { task_id: 'task_capture', instruction: 'Review.', injected_context: '', expected_output_format: 'text' },
        role: { id: 'worker', name: 'worker', providerId: 'deepseek', model: 'fixture', canWriteFiles: true }, apiKey: '', projectFolder }] })
    assert.equal(calls, 1)
    assert.equal(result.status, 'completed')
    const graph = runtime.repository.getRunGraph(result.runId)
    assert.ok(graph.transcript.some(row => row.kind === 'agent_final_message' && row.payload.text.includes('Distinct completed findings.')))
    assert.ok(graph.transcript.some(row => row.kind === 'agent_final_message' && /artifact capture failed/i.test(row.payload.text)))
    assert.match(JSON.stringify(result), /artifact.*capture/i)
    const [workspace] = runtime.workspaceManager.list({ runId: result.runId })
    assert.equal(workspace.status, 'interrupted')
    assert.equal(workspace.recovery.reason, 'artifact_capture_failed')
    assert.match(workspace.recovery.detail, /capture failed/)
    const final = graph.transcript.find(row => row.kind === 'agent_final_message')
    assert.equal(final.payload.artifactCaptureFailed, true)
    assert.equal(final.payload.artifactWorkspaceId, workspace.id)
    assert.equal(final.payload.text.match(/artifact capture failed/gi).length, 1)
    assert.equal(fs.existsSync(path.join(workspace.projectViewRoot, 'draft.txt')), true)
    db.exec('DROP TRIGGER fail_artifact')
    const artifacts = await runtime.workspaceManager.captureArtifacts({ workspaceId: workspace.id })
    assert.deepEqual(artifacts.map(artifact => artifact.path), ['draft.txt'])
    assert.deepEqual((await runtime.workspaceManager.captureArtifacts({ workspaceId: workspace.id })).map(artifact => artifact.path), ['draft.txt'])
    assert.equal(calls, 1)
  } finally {
    db.exec('DROP TRIGGER IF EXISTS fail_artifact')
    if (runtime) await runtime.shutdown()
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
