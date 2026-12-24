import assert from 'node:assert/strict'
import test from 'node:test'
import fs, { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import Database from 'better-sqlite3'

import { runMigrations } from '../../src/main/memory/db-migrations.mjs'
import { insertAgentWorkspaceOwnership } from '../helpers/agent-workspace-fixtures.mjs'
import { createAgentMergeQueue } from '../../src/main/agents/workspaces/agent-merge-queue.mjs'
import { withFileMutationLocks } from '../../src/main/tools/file-revision-context.mjs'

const digest = text => `sha256:${createHash('sha256').update(text).digest('hex')}`

function mergeFixture({ operationType = 'write_file', target = 'app.txt', originalPath = null, base = 'base' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-merge-race-'))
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
  const content = operationType === 'delete_file' ? '' : 'agent version'
  const artifact = { schemaVersion: 1, id: 'artifact_01', runId: 'run_01', nodeId: 'node_01', attemptId: 'attempt_01', workspaceId: 'workspace_01',
    workspaceMode: 'local_overlay', baseRevision: 'base', baseContentDigest: base === null ? digest('') : digest(base), kind: 'file_patch', operationType,
    baseExists: base !== null, path: target, originalPath, digest: digest(content), sizeBytes: content.length, dependencies: [],
    provenance: { origin: 'local_workspace', verifiedLocalImport: false, providerArtifactId: null }, createdAt: now, metadata: { content } }
  db.prepare(`INSERT INTO agent_artifact_projections (artifact_id,run_id,node_id,attempt_id,status,projection_json,updated_sequence,created_at,updated_at)
    VALUES ('artifact_01','run_01','node_01','attempt_01','staged',?,1,?,?)`).run(JSON.stringify(artifact), now, now)
  if (base !== null) fs.writeFileSync(path.join(projectRoot, originalPath || target), base)
  const queue = createAgentMergeQueue({ db })
  queue.enqueue({ runId: 'run_01', artifactId: 'artifact_01' })
  return { db, root, projectRoot, queue, cleanup() { db.close(); fs.rmSync(root, { recursive: true, force: true }) } }
}

// Runs `edit` once, after the merge validated the target and before it commits.
async function withEditBeforeCommit(match, edit, run) {
  const originalWriteFile = fsp.writeFile
  const originalStat = fsp.stat
  let fired = false
  const fire = async () => { if (!fired) { fired = true; await edit() } }
  fsp.writeFile = async (file, ...rest) => {
    const result = await originalWriteFile(file, ...rest)
    if (match.temporary && String(file).includes('.addom-')) await fire()
    return result
  }
  let statCalls = 0
  fsp.stat = async (file, ...rest) => {
    // prepare, the locked check, then the commit-time recheck: edit before the last.
    if (match.statOf && path.resolve(String(file)) === match.statOf && ++statCalls === 3) await fire()
    return originalStat(file, ...rest)
  }
  try { return await run(() => fired) } finally { fsp.writeFile = originalWriteFile; fsp.stat = originalStat }
}

function leftoverTemporaries(dir) {
  return fs.readdirSync(dir).filter(name => name.includes('.addom-'))
}

test('an edit that lands after validation is kept and the merge reports a conflict', async () => {
  const fixture = mergeFixture()
  const target = path.join(fixture.projectRoot, 'app.txt')
  try {
    await withEditBeforeCommit({ temporary: true }, () => fs.writeFileSync(target, 'newer user edit'), async fired => {
      const result = await fixture.queue.processNext()
      assert.equal(fired(), true)
      assert.equal(result.entry.status, 'conflicted')
      assert.equal(result.conflict.reason, 'target_changed_during_merge')
      assert.equal(result.conflict.actualDigest, digest('newer user edit'))
    })
    assert.equal(fs.readFileSync(target, 'utf8'), 'newer user edit')
    assert.deepEqual(leftoverTemporaries(fixture.projectRoot), [])
  } finally { fixture.cleanup() }
})

test('a file created after validation is not replaced by an agent create', async () => {
  const fixture = mergeFixture({ base: null, target: 'new.txt' })
  const target = path.join(fixture.projectRoot, 'new.txt')
  try {
    await withEditBeforeCommit({ temporary: true }, () => fs.writeFileSync(target, 'user created'), async () => {
      const result = await fixture.queue.processNext()
      assert.equal(result.entry.status, 'conflicted')
      assert.equal(result.conflict.reason, 'target_changed_during_merge')
    })
    assert.equal(fs.readFileSync(target, 'utf8'), 'user created')
  } finally { fixture.cleanup() }
})

test('a move does not replace a target created after validation and keeps its source', async () => {
  const fixture = mergeFixture({ operationType: 'move_file', target: 'moved.txt', originalPath: 'app.txt' })
  const target = path.join(fixture.projectRoot, 'moved.txt')
  try {
    await withEditBeforeCommit({ temporary: true }, () => fs.writeFileSync(target, 'user created'), async () => {
      const result = await fixture.queue.processNext()
      assert.equal(result.entry.status, 'conflicted')
    })
    assert.equal(fs.readFileSync(target, 'utf8'), 'user created')
    assert.equal(fs.readFileSync(path.join(fixture.projectRoot, 'app.txt'), 'utf8'), 'base')
  } finally { fixture.cleanup() }
})

test('a delete keeps a file edited after validation', async () => {
  const fixture = mergeFixture({ operationType: 'delete_file' })
  const target = path.join(fixture.projectRoot, 'app.txt')
  try {
    await withEditBeforeCommit({ statOf: path.resolve(target) }, () => fs.writeFileSync(target, 'newer user edit'), async fired => {
      const result = await fixture.queue.processNext()
      assert.equal(fired(), true)
      assert.equal(result.entry.status, 'conflicted')
      assert.equal(result.conflict.reason, 'target_changed_during_merge')
    })
    assert.equal(fs.readFileSync(target, 'utf8'), 'newer user edit')
  } finally { fixture.cleanup() }
})

test('an in-app save waits for the merge commit instead of interleaving with it', async () => {
  const fixture = mergeFixture()
  const target = path.join(fixture.projectRoot, 'app.txt')
  let save
  let bytesAtSave
  try {
    await withEditBeforeCommit({ temporary: true }, () => {
      // Editor saves and model file tools take the same lock as the merge.
      save = withFileMutationLocks([target], () => {
        bytesAtSave = fs.readFileSync(target, 'utf8')
        fs.writeFileSync(target, 'editor save')
      })
    }, async () => {
      const result = await fixture.queue.processNext()
      assert.equal(result.entry.status, 'applied')
    })
    await save
    // Interleaved, the save would have read 'base' and been replaced by the merge.
    assert.equal(bytesAtSave, 'agent version', 'the save saw the merged bytes and can check its revision')
    assert.equal(fs.readFileSync(target, 'utf8'), 'editor save')
  } finally { fixture.cleanup() }
})
