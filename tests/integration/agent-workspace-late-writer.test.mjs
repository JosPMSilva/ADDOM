import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { seedAgentWorkspace } from '../helpers/agent-runtime-fixtures.mjs'
import { createManagedAgentRuntime } from '../../src/main/agents/agent-managed-runtime.mjs'
import { createAgentProviderRegistry } from '../../src/main/agents/providers/agent-provider-registry.mjs'
import { createAddomManagedAgentAdapter } from '../../src/main/agents/providers/addom-managed-agent-adapter.mjs'
import { resolveArtifactSnapshotPath } from '../../src/main/agents/workspaces/agent-workspace-artifacts.mjs'

function artifactRows(db) {
  return db.prepare('SELECT status, projection_json FROM agent_artifact_projections ORDER BY created_at, artifact_id')
    .all().map(row => ({ status: row.status, ...JSON.parse(row.projection_json) }))
}

async function withLateWriter(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-late-writer-'))
  const projectFolder = path.join(root, 'project')
  fs.mkdirSync(projectFolder)
  const db = new Database(':memory:')
  db.pragma('foreign_keys=ON')
  runMigrations(db)
  seedAgentWorkspace(db)
  let startedResolve
  let finishResolve
  let runtime
  const started = new Promise(resolve => { startedResolve = resolve })
  const finish = new Promise(resolve => { finishResolve = resolve })
  const adapters = createAgentProviderRegistry()
  adapters.register(createAddomManagedAgentAdapter({ runSingleAgentFn: async (_task, _role, _key, workspace) => {
    fs.writeFileSync(path.join(workspace, 'draft.txt'), 'initial draft')
    startedResolve(workspace)
    await finish
    fs.writeFileSync(path.join(workspace, 'draft.txt'), 'late finished draft')
    return { status: 'completed', output: 'Late output.', usage: null }
  } }))
  try {
    runtime = createManagedAgentRuntime({ db, adapterRegistry: adapters, workspaceStorageRoot: path.join(root, 'workspaces') })
    const execution = runtime.executeTaskGraph({
      projectId: 'project_01', threadId: 'thread_01', turnId: 'late-writer-turn', rootTaskSummary: 'Late writer',
      tasks: [{
        task: { task_id: 'late-writer-task', instruction: 'Write a draft.', injected_context: '', expected_output_format: 'text' },
        role: { id: 'worker', name: 'worker', providerId: 'deepseek', model: 'fixture', canWriteFiles: true },
        apiKey: '',
        projectFolder,
      }],
    })
    const workspacePath = await started
    // The worker ignores cancellation and outlives the shutdown deadline.
    const stopped = await runtime.shutdown({ timeoutMs: 5 })
    assert.equal(stopped.timedOut, true)
    const [early] = artifactRows(db)
    finishResolve()
    await execution
    await run({ db, runtime, projectFolder, workspacePath, early })
  } finally {
    finishResolve?.()
    if (runtime) await runtime.shutdown({ timeoutMs: 20 })
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

test('a capture taken while a worker still writes is replaced by the finished bytes, which Apply writes', async () => {
  await withLateWriter(async ({ db, runtime, projectFolder, workspacePath, early }) => {
    const [workspace] = runtime.workspaceManager.list({ status: 'reviewable' })
    const artifacts = await runtime.workspaceManager.captureArtifacts({ workspaceId: workspace.id })
    assert.equal(artifacts.length, 1, 'the replaced capture is no longer a staged change')
    const late = artifacts[0]
    assert.notEqual(late.id, early.id)
    const rows = artifactRows(db)
    const replaced = rows.find(row => row.artifactId === early.id || row.id === early.id)
    assert.equal(replaced.status, 'discarded')
    assert.equal(replaced.mergeDecision.reason, 'superseded_by_later_capture')
    assert.equal(replaced.mergeDecision.supersededBy, late.id)
    assert.throws(() => runtime.mergeQueue.enqueue({ runId: early.runId, artifactId: early.id }), /not reviewable/)

    // Apply writes the copy taken at capture, even if the workspace file changes afterwards.
    fs.writeFileSync(path.join(workspacePath, 'draft.txt'), 'edited after capture')
    runtime.mergeQueue.enqueue({ runId: late.runId, artifactId: late.id })
    const merged = await runtime.mergeQueue.processNext()
    assert.equal(merged.entry.status, 'applied')
    assert.equal(fs.readFileSync(path.join(projectFolder, 'draft.txt'), 'utf8'), 'late finished draft')
    assert.equal(fs.existsSync(path.join(runtime.workspaceManager.captureRoot, workspace.id)), false, 'snapshots go with the workspace')
  })
})

test('a failed Apply keeps the workspace and its snapshot until the artifact is discarded', async () => {
  await withLateWriter(async ({ runtime, projectFolder, workspacePath }) => {
    const [workspace] = runtime.workspaceManager.list({ status: 'reviewable' })
    const [late] = await runtime.workspaceManager.captureArtifacts({ workspaceId: workspace.id })
    const snapshot = resolveArtifactSnapshotPath(runtime.workspaceManager.captureRoot, workspace.id, late.id)
    fs.writeFileSync(snapshot, 'corrupted copy')
    runtime.mergeQueue.enqueue({ runId: late.runId, artifactId: late.id })
    const failed = await runtime.mergeQueue.processNext()
    assert.equal(failed.entry.status, 'failed')
    assert.equal(failed.error.reason, 'artifact_digest_mismatch')
    assert.equal(fs.existsSync(path.join(projectFolder, 'draft.txt')), false)
    assert.equal(fs.readFileSync(path.join(workspacePath, 'draft.txt'), 'utf8'), 'late finished draft', 'the finished draft survives')
    assert.equal(runtime.workspaceManager.get(workspace.id).status, 'reviewable')

    runtime.mergeQueue.enqueue({ runId: late.runId, artifactId: late.id, operation: 'discard' })
    const discarded = await runtime.mergeQueue.processNext()
    assert.equal(discarded.entry.status, 'discarded')
    assert.equal(fs.existsSync(workspacePath), false)
    assert.equal(fs.existsSync(snapshot), false)
  })
})

test('snapshot paths never leave the capture root', () => {
  assert.equal(resolveArtifactSnapshotPath('', 'workspace_1', 'artifact_1'), null)
  assert.equal(resolveArtifactSnapshotPath('/captures', '..', 'artifact_1'), null)
  assert.equal(resolveArtifactSnapshotPath('/captures', 'workspace_1', '../x'), null)
  assert.equal(resolveArtifactSnapshotPath('/captures', 'workspace_1', 'artifact_1'), path.join(path.resolve('/captures'), 'workspace_1', 'artifact_1'))
})
