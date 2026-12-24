import '../helpers/network-guard.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { insertAgentWorkspaceOwnership } from '../helpers/agent-workspace-fixtures.mjs'
import { createAgentMergeQueue } from '../../src/main/agents/workspaces/agent-merge-queue.mjs'

const digest = text => `sha256:${createHash('sha256').update(text).digest('hex')}`

// Two staged artifacts from one workspace, each replacing its own file.
function twoArtifactFixture(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-merge-consumers-'))
  const projectRoot = path.join(root, 'project')
  const workspaceRoot = path.join(root, 'workspace')
  fs.mkdirSync(projectRoot)
  fs.mkdirSync(workspaceRoot)
  const db = new Database(':memory:')
  runMigrations(db)
  const now = Date.now()
  insertAgentWorkspaceOwnership(db, { projectId: 'project_01', threadId: 'thread_run_01', runId: 'run_01', nodeId: 'node_01',
    attemptId: 'attempt_01', projectRoot, workspaceId: 'workspace_01', workspaceMode: 'local_overlay', now })
  db.prepare(`INSERT INTO agent_workspaces (id,run_id,node_id,attempt_id,project_id,mode,status,source_root,workspace_root,project_view_root,
    base_revision,lease_expires_at,ownership_json,recovery_json,created_at,updated_at)
    VALUES ('workspace_01','run_01','node_01','attempt_01','project_01','local_overlay','reviewable',?,?,?,'base',?,'{}','{}',?,?)`)
    .run(projectRoot, workspaceRoot, workspaceRoot, now + 60_000, now, now)
  const insert = db.prepare(`INSERT INTO agent_artifact_projections (artifact_id,run_id,node_id,attempt_id,status,projection_json,updated_sequence,created_at,updated_at)
    VALUES (?,'run_01','node_01','attempt_01','staged',?,?,?,?)`)
  for (const [index, [id, file]] of [['artifact_01', 'first.txt'], ['artifact_02', 'second.txt']].entries()) {
    const artifact = { schemaVersion: 1, id, runId: 'run_01', nodeId: 'node_01', attemptId: 'attempt_01', workspaceId: 'workspace_01',
      workspaceMode: 'local_overlay', baseRevision: 'base', baseContentDigest: digest('base'), kind: 'file_patch', operationType: 'write_file',
      path: file, originalPath: null, digest: digest('agent version'), sizeBytes: 13, dependencies: [],
      provenance: { origin: 'local_workspace', verifiedLocalImport: false, providerArtifactId: null }, createdAt: now, metadata: { content: 'agent version' } }
    insert.run(id, JSON.stringify(artifact), index + 1, now, now)
    fs.writeFileSync(path.join(projectRoot, file), 'base')
  }
  const queue = createAgentMergeQueue({ db, ...options })
  const bytes = file => fs.readFileSync(path.join(projectRoot, file), 'utf8')
  return { queue, bytes, projectRoot, cleanup() { db.close(); fs.rmSync(root, { recursive: true, force: true }) } }
}

test('two concurrent consumers each apply a different queued entry', async () => {
  const fixture = twoArtifactFixture()
  try {
    fixture.queue.enqueue({ runId: 'run_01', artifactId: 'artifact_01' })
    fixture.queue.enqueue({ runId: 'run_01', artifactId: 'artifact_02' })
    const results = await Promise.all([fixture.queue.processNext(), fixture.queue.processNext()])
    assert.deepEqual(results.map(result => result.entry.artifactId), ['artifact_01', 'artifact_02'])
    assert.deepEqual(fixture.queue.list().map(entry => entry.status), ['applied', 'applied'])
    assert.equal(fixture.bytes('first.txt'), 'agent version')
    assert.equal(fixture.bytes('second.txt'), 'agent version')
  } finally { fixture.cleanup() }
})

test('an Apply request returns the outcome of the artifact it named', async () => {
  const fixture = twoArtifactFixture()
  try {
    const first = fixture.queue.enqueue({ runId: 'run_01', artifactId: 'artifact_01' })
    const second = fixture.queue.enqueue({ runId: 'run_01', artifactId: 'artifact_02' })
    // The later request arrives first; the queue still applies in order and answers each request with its own entry.
    const [secondResult, firstResult] = await Promise.all([fixture.queue.processThrough(second.id), fixture.queue.processThrough(first.id)])
    assert.equal(secondResult.entry.artifactId, 'artifact_02')
    assert.equal(secondResult.entry.status, 'applied')
    assert.equal(firstResult.entry.artifactId, 'artifact_01')
    assert.equal(firstResult.entry.status, 'applied')
    assert.equal(fixture.bytes('second.txt'), 'agent version')

    const repeated = await fixture.queue.processThrough(second.id)
    assert.equal(repeated.entry.status, 'applied', 'a repeated request reports the settled entry without reapplying')
  } finally { fixture.cleanup() }
})

test('the queue names the project folder only while an apply writes to it', async () => {
  const seen = []
  let fixture = null
  fixture = twoArtifactFixture({ operationCheckpoint: () => { seen.push(fixture.queue.applyingRoots()) } })
  try {
    fixture.queue.enqueue({ runId: 'run_01', artifactId: 'artifact_01' })
    assert.deepEqual(fixture.queue.applyingRoots(), [])
    await fixture.queue.processNext()
    assert.ok(seen.length > 0)
    assert.deepEqual(seen[0], [fixture.projectRoot])
    assert.deepEqual(fixture.queue.applyingRoots(), [])
  } finally { fixture.cleanup() }
})
