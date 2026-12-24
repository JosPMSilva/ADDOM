import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { validateAgentArtifact } from '../../../common/agents/agent-artifact-contract.mjs'
import { runGitInCwd } from '../../tools/git-tools-runtime.mjs'
import { EXCLUDED_DIRECTORY_NAMES } from './agent-staged-overlay.mjs'

const EMPTY_DIGEST = digest(Buffer.alloc(0))
const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9_.-]{1,256}$/
const SUPERSEDED_REASON = 'superseded_by_later_capture'
const SAFE_PROVIDER_IMPORT_OPERATIONS = new Set([
  'provider_import',
  'write_file',
  'create_file',
  'update_file',
  'delete_file',
])

function digest(content) {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`
}

function parseJson(value, fallback = {}) {
  try {
    return JSON.parse(String(value || ''))
  } catch {
    return fallback
  }
}

function relativePath(root, absolute) {
  const relative = path.relative(root, absolute)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new TypeError('Workspace artifact path escaped the project view root')
  }
  return relative.split(path.sep).join('/')
}

// A helper's commands run in its workspace and leave dependency, build and cache trees there
// (node_modules, dist, .venv, ...). Those directories are walked only where the base already holds
// files, so a tracked file inside one is still compared; nothing new inside one is ever captured.
async function listRegularFiles(root, { walkExcluded = () => false } = {}) {
  const files = new Map()
  async function visit(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.name === '.git') continue
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRECTORY_NAMES.has(entry.name) && !walkExcluded(relativePath(root, absolute))) continue
        await visit(absolute)
        continue
      }
      if (!entry.isFile()) continue
      const content = await fs.readFile(absolute)
      const key = relativePath(root, absolute)
      files.set(key, {
        absolute,
        digest: digest(content),
        sizeBytes: content.byteLength,
      })
    }
  }
  await visit(root)
  return files
}

function insideExcludedDirectory(filePath) {
  return filePath.split('/').slice(0, -1).some((name) => EXCLUDED_DIRECTORY_NAMES.has(name))
}

function directoriesOf(filePaths) {
  const directories = new Set()
  for (const filePath of filePaths) {
    const parts = filePath.split('/')
    for (let length = 1; length < parts.length; length += 1) directories.add(parts.slice(0, length).join('/'))
  }
  return directories
}

// The untracked files git ignores in a worktree view, as a test of one relative path. When git
// cannot answer, nothing is treated as ignored: a staged edit is never dropped for want of a check.
async function gitIgnoredTest(root) {
  const listed = await runGitInCwd(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], 'ls-files',
    { protocolOutput: true }).catch(() => null)
  if (!listed?.ok) return () => false
  const entries = String(listed.stdout || '').split('\0').filter(Boolean)
  const files = new Set(entries.filter((entry) => !entry.endsWith('/')))
  const directories = entries.filter((entry) => entry.endsWith('/'))
  return (filePath) => files.has(filePath) || directories.some((directory) => filePath.startsWith(directory))
}

/**
 * Where a captured artifact's bytes live: outside every workspace, so a worker that outlives its
 * capture cannot change what Apply writes. Null for ids that could leave the capture root.
 */
export function resolveArtifactSnapshotPath(captureRoot, workspaceId, artifactId) {
  const rootPath = String(captureRoot || '').trim()
  const workspace = String(workspaceId || '').trim()
  const artifact = String(artifactId || '').trim()
  if (!rootPath || !SNAPSHOT_ID_PATTERN.test(workspace) || !SNAPSHOT_ID_PATTERN.test(artifact)) return null
  if (workspace.startsWith('.') || artifact.startsWith('.')) return null
  return path.join(path.resolve(rootPath), workspace, artifact)
}

function captureKey(file) {
  return file ? file.digest : 'deleted'
}

function readWorkspace(db, workspaceId) {
  const row = db.prepare(`
    SELECT * FROM agent_workspaces WHERE id = ?
  `).get(String(workspaceId || '').trim())
  if (!row) throw new TypeError(`Agent workspace ${workspaceId} was not found`)
  return {
    id: row.id,
    runId: row.run_id,
    nodeId: row.node_id,
    attemptId: row.attempt_id,
    mode: row.mode,
    projectViewRoot: row.project_view_root,
    baseRevision: row.base_revision,
    ownership: parseJson(row.ownership_json),
  }
}

export function createAgentWorkspaceArtifacts({
  db,
  eventStore = null,
  now = Date.now,
  idFactory = () => `artifact_${randomUUID()}`,
  captureRoot = null,
} = {}) {
  if (!db) throw new TypeError('Workspace artifact reconciliation requires db')

  async function snapshotBase(workspaceId) {
    const workspace = readWorkspace(db, workspaceId)
    if (!['local_overlay', 'local_worktree'].includes(workspace.mode)) return []
    const root = path.resolve(String(workspace.projectViewRoot || '').trim())
    // A new worktree holds the project's own files only, so its base keeps any inside such a directory.
    const files = await listRegularFiles(root, { walkExcluded: () => workspace.mode === 'local_worktree' })
    const insert = db.prepare(`
      INSERT INTO agent_workspace_base_files (
        workspace_id, relative_path, content_digest, size_bytes
      ) VALUES (?, ?, ?, ?)
    `)
    const persist = db.transaction(() => {
      db.prepare('DELETE FROM agent_workspace_base_files WHERE workspace_id = ?')
        .run(workspace.id)
      for (const [filePath, file] of files) {
        insert.run(workspace.id, filePath, file.digest, file.sizeBytes)
      }
    })
    persist()
    return [...files.keys()]
  }

  function existingArtifacts(workspaceId) {
    return db.prepare(`
      SELECT status, projection_json
      FROM agent_artifact_projections
      WHERE json_extract(projection_json, '$.workspaceId') = ?
      ORDER BY created_at ASC, artifact_id ASC
    `).all(workspaceId)
      .map((row) => {
        const projection = parseJson(row.projection_json)
        return {
          artifact: validateAgentArtifact(projection),
          status: row.status,
          pendingMerge: projection.pendingMerge || null,
          superseded: projection.mergeDecision?.reason === SUPERSEDED_REASON,
        }
      })
  }

  // Copies the bytes Apply will write, read once, so the artifact's digest always describes them.
  async function snapshotFile(workspaceId, artifactId, absolute) {
    const content = await fs.readFile(absolute)
    const target = resolveArtifactSnapshotPath(captureRoot, workspaceId, artifactId)
    if (target) {
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, content, { flag: 'wx' })
    }
    return { digest: digest(content), sizeBytes: content.byteLength, snapshot: !!target }
  }

  async function capture(workspaceId) {
    const workspace = readWorkspace(db, workspaceId)
    if (!['local_overlay', 'local_worktree'].includes(workspace.mode)) return []
    const existingRows = existingArtifacts(workspace.id).filter(row => !row.superseded)
    // The newest artifact per path decides whether the path changed again since it was captured.
    const latestByPath = new Map(existingRows.map(row => [row.artifact.path, row]))
    const baseRows = db.prepare(`
      SELECT relative_path, content_digest, size_bytes
      FROM agent_workspace_base_files
      WHERE workspace_id = ?
      ORDER BY relative_path ASC
    `).all(workspace.id)
    const base = new Map(baseRows.map((row) => [row.relative_path, {
      digest: row.content_digest,
      sizeBytes: Number(row.size_bytes || 0),
    }]))
    const viewRoot = path.resolve(workspace.projectViewRoot)
    const baseDirectories = directoriesOf(base.keys())
    const listed = await listRegularFiles(viewRoot, { walkExcluded: (directory) => baseDirectories.has(directory) })
    // A new file is captured only outside dependency and build trees and, in a worktree, when git does not ignore it.
    const ignored = workspace.mode === 'local_worktree' ? await gitIgnoredTest(viewRoot) : () => false
    const current = new Map([...listed].filter(([filePath]) => base.has(filePath)
      || (!insideExcludedDirectory(filePath) && !ignored(filePath))))
    const superseded = []
    const changedPaths = [...new Set([...base.keys(), ...current.keys()])]
      .filter((filePath) => {
        const latest = latestByPath.get(filePath)
        if (!latest) return base.get(filePath)?.digest !== current.get(filePath)?.digest
        const latestKey = latest.artifact.operationType === 'delete_file' ? 'deleted' : latest.artifact.digest
        if (latestKey === captureKey(current.get(filePath))) return false
        // A worker that outlived an earlier capture changed the file again: the newer bytes replace an
        // artifact nobody has decided on yet. Decided artifacts keep their outcome.
        if (latest.status !== 'staged' || latest.pendingMerge) return false
        superseded.push(latest.artifact)
        return base.get(filePath)?.digest !== current.get(filePath)?.digest
      })
      .sort((left, right) => left.localeCompare(right))
    const artifacts = []
    for (const filePath of changedPaths) {
      const before = base.get(filePath)
      const id = idFactory()
      const after = current.get(filePath)
        ? await snapshotFile(workspace.id, id, current.get(filePath).absolute).catch((error) => {
          if (error?.code === 'ENOENT') return null
          throw error
        })
        : null
      // The file went back to its base between the listing and the copy: nothing to stage.
      if (before ? before.digest === after?.digest : !after) continue
      const operationType = !before
        ? 'create_file'
        : !after
          ? 'delete_file'
          : 'update_file'
      artifacts.push(validateAgentArtifact({
        schemaVersion: 1,
        id,
        runId: workspace.runId,
        nodeId: workspace.nodeId,
        attemptId: workspace.attemptId,
        workspaceId: workspace.id,
        workspaceMode: workspace.mode,
        baseRevision: workspace.baseRevision,
        baseContentDigest: before?.digest || EMPTY_DIGEST,
        baseExists: !!before,
        kind: 'file_snapshot',
        operationType,
        path: filePath,
        originalPath: null,
        digest: after?.digest || EMPTY_DIGEST,
        sizeBytes: after?.sizeBytes || 0,
        dependencies: [],
        provenance: {
          origin: 'local_workspace',
          verifiedLocalImport: false,
          providerArtifactId: null,
        },
        createdAt: now(),
        metadata: after ? { contentPath: filePath, snapshot: after.snapshot } : { deleted: true },
      }))
    }
    if (superseded.length > 0) {
      const replacements = new Map(artifacts.map(artifact => [artifact.path, artifact.id]))
      eventStore?.appendMany(superseded.map(artifact => ({
        runId: artifact.runId,
        nodeId: artifact.nodeId,
        parentNodeId: workspace.ownership.parentNodeId || null,
        attemptId: artifact.attemptId,
        providerEventId: null,
        providerCorrelationKey: null,
        idempotencyKey: `${artifact.runId}:agent_artifact_superseded:${artifact.id}`,
        kind: 'agent_merge_completed',
        payload: {
          mergeId: `supersede_${artifact.id}`,
          artifactIds: [artifact.id],
          status: 'discarded',
          decision: {
            reason: SUPERSEDED_REASON,
            supersededBy: replacements.get(artifact.path) || null,
            discardedAt: now(),
          },
        },
        createdAt: now(),
      })))
    }
    if (artifacts.length > 0) {
      eventStore?.appendMany(artifacts.map(artifact => ({
        runId: artifact.runId,
        nodeId: artifact.nodeId,
        parentNodeId: workspace.ownership.parentNodeId || null,
        attemptId: artifact.attemptId,
        providerEventId: null,
        providerCorrelationKey: null,
        idempotencyKey: `${artifact.runId}:agent_artifact_staged:${artifact.id}`,
        kind: 'agent_artifact_staged',
        payload: {
          artifactId: artifact.id,
          workspaceMode: artifact.workspaceMode,
          path: artifact.path,
          artifact,
        },
        createdAt: artifact.createdAt,
      })))
    }
    const supersededIds = new Set(superseded.map(artifact => artifact.id))
    return [
      ...existingRows.map(row => row.artifact).filter(artifact => !supersededIds.has(artifact.id)),
      ...artifacts,
    ]
  }

  function importProviderArtifact(workspaceId, input = {}) {
    if (!eventStore) {
      throw new TypeError('Verified provider imports require a canonical event store')
    }
    const workspace = readWorkspace(db, workspaceId)
    if (workspace.mode === 'opaque_no_write_surface') {
      throw new TypeError('Opaque workspaces cannot import mergeable artifacts')
    }
    if (workspace.mode !== 'remote_provider_workspace') {
      throw new TypeError('Verified provider imports require a remote provider workspace')
    }
    const providerArtifactId = String(input.providerArtifactId || '').trim()
    if (!providerArtifactId) throw new TypeError('providerArtifactId is required')
    const operationType = String(input.operationType || 'provider_import').trim()
    if (!SAFE_PROVIDER_IMPORT_OPERATIONS.has(operationType)) {
      throw new TypeError('Provider artifact operation is not safe for local import')
    }
    const content = String(input.content ?? '')
    const contentDigest = digest(Buffer.from(content, 'utf8'))
    if (String(input.contentDigest || '').trim() !== contentDigest) {
      throw new TypeError('Provider artifact content digest could not be verified locally')
    }
    const artifact = validateAgentArtifact({
      schemaVersion: 1,
      id: idFactory(),
      runId: workspace.runId,
      nodeId: workspace.nodeId,
      attemptId: workspace.attemptId,
      workspaceId: workspace.id,
      workspaceMode: workspace.mode,
      baseRevision: workspace.baseRevision,
      baseContentDigest: String(input.baseContentDigest || '').trim(),
      ...(input.baseExists === undefined ? {} : { baseExists: input.baseExists }),
      kind: 'provider_reference',
      operationType,
      path: input.path,
      originalPath: input.originalPath ?? null,
      digest: contentDigest,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      dependencies: Array.isArray(input.dependencies) ? input.dependencies : [],
      provenance: {
        origin: 'provider_reference',
        verifiedLocalImport: true,
        providerArtifactId,
        importedAt: now(),
        importDigest: contentDigest,
      },
      createdAt: now(),
      metadata: { content },
    })
    eventStore.append({
      runId: artifact.runId,
      nodeId: artifact.nodeId,
      parentNodeId: workspace.ownership.parentNodeId || null,
      attemptId: artifact.attemptId,
      providerEventId: null,
      providerCorrelationKey: null,
      idempotencyKey: `${artifact.runId}:provider_artifact_imported:${providerArtifactId}`,
      kind: 'agent_artifact_staged',
      payload: {
        artifactId: artifact.id,
        workspaceMode: artifact.workspaceMode,
        path: artifact.path,
        artifact,
      },
      createdAt: artifact.createdAt,
    })
    return artifact
  }

  return Object.freeze({ capture, importProviderArtifact, snapshotBase })
}
