import { resolveExactFileEdit } from '../tools/file-exact-edit.mjs'
import fs from 'fs'
import path from 'path'

import { assertFileInspection, recordFileInspection } from '../tools/file-revision-context.mjs'
import { safePath } from '../tools/path-guards.mjs'
import { assertAgentToolOutsideAddomData } from '../tools/addom-data-guard.mjs'
import { assertUtf8TextBytes } from '../utils/text-file-bytes.mjs'
import { countLineDelta } from '../../common/chat/diff-math.mjs'
import { recordWrite } from '../memory/artifact-store.mjs'
import { normalizeApplyPatchInput, resolveApplyPatchPreview } from '../tools/apply-patch-core.mjs'
import { buildStagedArtifactNote } from '../tools/staged-artifact-note.mjs'

// The file tools' own guard: a path that leaves the project by its text or through a symlink or junction is refused.
const safeProjectPath = (projectRoot, filePath) => safePath(projectRoot, filePath)

export function ensureStagedState(runtime = {}) {
  if (!runtime.stagedState || typeof runtime.stagedState !== 'object') {
    runtime.stagedState = {
      totalFiles: 0,
      totalBytes: 0,
      byTask: new Map(),
    }
  }
  if (!(runtime.stagedState.byTask instanceof Map)) {
    runtime.stagedState.byTask = new Map()
  }
  if (!Array.isArray(runtime.stagedChanges)) {
    runtime.stagedChanges = []
  }
  return runtime.stagedState
}

function normalizeAgentWriteInput(input = {}) {
  return {
    path: String(input.path || '').trim(),
    content: String(input.content ?? ''),
  }
}

function normalizeAgentPatchInput(input = {}) {
  const source = input && typeof input === 'object' ? input : {}
  return {
    patch: typeof source.patch === 'string' ? source.patch : '',
  }
}

export function toStageError(code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

function buildStageNote({
  delegationId,
  taskId,
  roleId,
  role,
  reason = '',
  operationType = '',
  originalPath = '',
  targetPath = '',
  baseFileExists = true,
}) {
  return buildStagedArtifactNote({
    source: 'moa_agent_stage',
    delegationId: String(delegationId || ''),
    taskId: String(taskId || ''),
    roleId: String(roleId || ''),
    role: String(role || ''),
    reason: String(reason || '').trim().slice(0, 200),
    operationType: String(operationType || '').trim(),
    originalPath: String(originalPath || '').trim(),
    targetPath: String(targetPath || '').trim(),
    baseFileExists,
  })
}

// An agent's later edit to a file it already staged reads its own unapplied edit. The merge base
// stays the file as the agent first read it, so applying its latest revision carries every edit.
// `current` is null for a file that does not exist yet.
// One key per file however its path is spelled ("./src/a.js", "src\a.js"; any case on Windows).
export function stagedBaseKey(workspaceFolder, filePath) {
  const resolved = path.resolve(workspaceFolder, String(filePath || ''))
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

// A file a staged move put at a new path: later revisions there carry the move, so the latest one
// alone moves the file and holds every edit, like any other chain.
// Two spellings of one place. A move that changes only letter case is still a rename, even on a
// file system that ignores case.
function samePlace(workspaceFolder, a, b) {
  return path.resolve(workspaceFolder, String(a || '')) === path.resolve(workspaceFolder, String(b || ''))
}

function stagedMoveSource(runtime, workspaceFolder, filePath) {
  if (!(runtime?.stagedMoves instanceof Map)) return ''
  return runtime.stagedMoves.get(stagedBaseKey(workspaceFolder, filePath)) || ''
}

// Only a file the project holds is remembered as moved: one the agent created is simply created at
// its new path. A file moved back to where the project holds it is no longer moved.
function rememberStagedMove(runtime, workspaceFolder, originalPath, targetPath, { inProject = true } = {}) {
  if (!String(runtime?.agentWorkspace?.mode || '').trim()) return
  if (!(runtime.stagedMoves instanceof Map)) runtime.stagedMoves = new Map()
  const source = stagedMoveSource(runtime, workspaceFolder, originalPath) || (inProject ? originalPath : '')
  runtime.stagedMoves.delete(stagedBaseKey(workspaceFolder, originalPath))
  if (source && !samePlace(workspaceFolder, source, targetPath)) {
    runtime.stagedMoves.set(stagedBaseKey(workspaceFolder, targetPath), source)
  }
}

// What a staged change does to the project, which can differ from what the agent did in its own
// workspace: an edit or a further move of a moved file moves it from where the project holds it, a
// delete there deletes it at that place, and a move of a file the project never had creates it.
function projectOperation(runtime, workspaceFolder, { operationType, originalPath, targetPath, base }) {
  const movedFrom = operationType === 'create_file' ? '' : stagedMoveSource(runtime, workspaceFolder, originalPath)
  if (operationType === 'delete_file') {
    return movedFrom
      ? { operationType, originalPath: movedFrom, targetPath: movedFrom }
      : { operationType, originalPath, targetPath }
  }
  if (operationType === 'create_file' && base !== null) {
    // Recreating a path that already existed in the project before this agent deleted it:
    // against project disk it is an update with the original file content as base.
    return { operationType: 'write_file', originalPath: targetPath, targetPath }
  }
  if (movedFrom && !samePlace(workspaceFolder, movedFrom, targetPath)) {
    return { operationType: 'move_file', originalPath: movedFrom, targetPath }
  }
  // Moved back to where the project holds it: an edit of that file.
  if (movedFrom) return { operationType: 'write_file', originalPath: targetPath, targetPath }
  if (operationType === 'move_file' && base === null) return { operationType: 'create_file', originalPath: targetPath, targetPath }
  return { operationType, originalPath, targetPath }
}

function stagedChainBase(runtime, workspaceFolder, filePath, current) {
  if (!(runtime.stagedBases instanceof Map)) runtime.stagedBases = new Map()
  // Without its own workspace the agent reads the project itself, which is already the base.
  if (!String(runtime?.agentWorkspace?.mode || '').trim()) return current
  const key = stagedBaseKey(workspaceFolder, filePath)
  return runtime.stagedBases.has(key) ? runtime.stagedBases.get(key) : current
}

function rememberStagedBase(runtime, workspaceFolder, filePath, base) {
  if (!String(runtime?.agentWorkspace?.mode || '').trim()) return
  const key = stagedBaseKey(workspaceFolder, filePath)
  if (!runtime.stagedBases.has(key)) runtime.stagedBases.set(key, base)
}

function readExistingTextFile(absPath, displayPath, fileRevisionContext) {
  if (!fs.existsSync(absPath)) {
    assertFileInspection(fileRevisionContext, absPath, null, displayPath)
    return null
  }
  const stat = fs.statSync(absPath)
  if (stat.isDirectory()) {
    throw toStageError('invalid_target', `"${displayPath}" is a directory, not a file.`)
  }
  if (stat.size > 1_048_576) {
    throw toStageError('staged_base_too_large', `Cannot stage a safe change to "${displayPath}": its base exceeds 1 MB.`)
  }
  const raw = fs.readFileSync(absPath)
  assertUtf8TextBytes(raw, displayPath, 'Staging a change')
  assertFileInspection(fileRevisionContext, absPath, raw, displayPath)
  return raw.toString('utf8')
}

// Keep only the latest effective revision per target file within one agent's staged list
// while preserving prerequisite deletes and moves when paths are reused or chained.
const stagedPathIdentity = (value = '') => {
  const raw = String(value || '').trim().replace(/\\/g, '/')
  if (!raw) return ''
  const normalized = path.posix.normalize(raw).replace(/^(\.\/)+/, '').replace(/\/+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

export function latestAgentStagedChanges(rows = []) {
  const valid = (Array.isArray(rows) ? rows : []).filter((row) => String(row?.revisionId || '').trim())
  const active = []
  for (const row of valid) {
    const target = stagedPathIdentity(row.filePath || row.path)
    const from = stagedPathIdentity(row.renamedFrom)
    const replaced = stagedPathIdentity(row.replacedStagedPath)
    const type = String(row.changeType || '').trim().toLowerCase()
    for (let index = active.length - 1; index >= 0; index -= 1) {
      const prior = active[index]
      const priorTarget = stagedPathIdentity(prior.filePath || prior.path)
      const priorFrom = stagedPathIdentity(prior.renamedFrom)
      const priorType = String(prior.changeType || '').trim().toLowerCase()
      const sameTarget = Boolean(target && priorTarget && target === priorTarget)
      // Preserve a prerequisite delete_file when a later move_file moves another file into that path.
      const supersedesSameTarget = sameTarget && !(type === 'move_file' && priorType === 'delete_file')
      // Moving or deleting a previously staged file supersedes the prior draft at its previous workspace path.
      const supersedesMovedSource = Boolean(
        priorTarget && priorType !== 'delete_file'
        && ((from && from === priorTarget) || (replaced && replaced === priorTarget)),
      )
      // Chained move or delete of the same project source file supersedes its earlier move revision.
      const supersedesSameProjectSource = Boolean(
        priorFrom && ((from && from === priorFrom) || (type === 'delete_file' && target && target === priorFrom)),
      )
      if (supersedesSameTarget || supersedesMovedSource || supersedesSameProjectSource) {
        active.splice(index, 1)
      }
    }
    active.push(row)
  }
  return active
}

function captureWorkspaceSnapshot(runtime, projectFolder, paths = []) {
  const mode = String(runtime?.agentWorkspace?.mode || '').trim()
  if (!mode || !['local_overlay', 'local_worktree'].includes(mode)) return null
  const files = new Map()
  for (const rel of paths) {
    if (!rel) continue
    const abs = safeProjectPath(projectFolder, rel)
    if (files.has(abs)) continue
    if (fs.existsSync(abs)) {
      const stat = fs.statSync(abs)
      if (!stat.isDirectory()) files.set(abs, { existed: true, content: fs.readFileSync(abs) })
    } else {
      files.set(abs, { existed: false, content: null })
    }
  }
  return files
}

function restoreWorkspaceSnapshot(files, fileRevisionContext, savedRevisions) {
  if (files instanceof Map) {
    for (const [abs, snap] of files) {
      try {
        if (snap.existed) {
          fs.mkdirSync(path.dirname(abs), { recursive: true })
          fs.writeFileSync(abs, snap.content)
        } else {
          fs.rmSync(abs, { force: true })
        }
      } catch { /* best-effort rollback */ }
    }
  }
  if (fileRevisionContext instanceof Map && savedRevisions instanceof Map) {
    fileRevisionContext.clear()
    for (const [k, v] of savedRevisions) fileRevisionContext.set(k, v)
  }
}

function applyManagedWorkspaceChange({
  runtime,
  projectFolder,
  operationType,
  originalPath,
  targetPath,
  content,
  fileRevisionContext = null,
}) {
  const mode = String(runtime?.agentWorkspace?.mode || '').trim()
  if (!mode) return
  if (!['local_overlay', 'local_worktree'].includes(mode)) {
    throw toStageError(
      'workspace_not_locally_writable',
      `Workspace mode "${mode}" does not permit local staged writes.`,
    )
  }
  const target = safeProjectPath(projectFolder, targetPath)
  if (operationType === 'delete_file') {
    fs.rmSync(target, { force: true })
    recordFileInspection(fileRevisionContext, target, null)
    return
  }
  const original = operationType === 'move_file' ? safeProjectPath(projectFolder, originalPath) : target
  // A case-only rename is one file under both names where case is ignored: rename it, never write
  // then remove.
  const caseOnly = original !== target && sameFileOnDisk(original, target)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  if (caseOnly) fs.renameSync(original, target)
  fs.writeFileSync(target, content, 'utf8')
  if (original !== target && !caseOnly) {
    fs.rmSync(original, { force: true })
    recordFileInspection(fileRevisionContext, original, null)
  }
  recordFileInspection(fileRevisionContext, target, Buffer.from(content, 'utf8'))
}

// The same path ignoring case, opening one real file (not a hard link, not a disk reporting inode 0).
function sameFileOnDisk(left, right) {
  if (left.toLowerCase() !== right.toLowerCase()) return false
  try {
    const a = fs.statSync(left, { bigint: true })
    const b = fs.statSync(right, { bigint: true })
    return a.ino !== 0n && a.dev === b.dev && a.ino === b.ino
  } catch {
    return false
  }
}

function taskStageRecord(state, taskId) {
  const existing = state.byTask.get(taskId)
  if (existing) {
    if (!(existing.fileBytes instanceof Map)) existing.fileBytes = new Map()
    return existing
  }
  return { files: 0, bytes: 0, fileBytes: new Map() }
}

function planStageLimitDeltas(state, taskId, entries = []) {
  const taskState = taskStageRecord(state, taskId)
  const simulated = new Map(taskState.fileBytes)
  let deltaFiles = 0
  let deltaBytes = 0
  for (const { fileKey = '', previousFileKey = '', bytes = 0 } of entries) {
    const nextBytes = Math.max(0, Number(bytes || 0))
    if (previousFileKey && previousFileKey !== fileKey && simulated.has(previousFileKey)) {
      const prevBytes = simulated.get(previousFileKey)
      simulated.delete(previousFileKey)
      if (fileKey && simulated.has(fileKey)) {
        deltaFiles -= 1
        deltaBytes += nextBytes - prevBytes - simulated.get(fileKey)
        simulated.set(fileKey, nextBytes)
      } else {
        deltaBytes += nextBytes - prevBytes
        if (fileKey) simulated.set(fileKey, nextBytes)
      }
      continue
    }
    if (fileKey && simulated.has(fileKey)) {
      deltaBytes += nextBytes - simulated.get(fileKey)
      simulated.set(fileKey, nextBytes)
      continue
    }
    deltaFiles += 1
    deltaBytes += nextBytes
    if (fileKey) simulated.set(fileKey, nextBytes)
  }
  return { taskState, simulated, deltaFiles, deltaBytes }
}

function enforceStageLimits({
  state,
  taskId,
  bytes = 0,
  fileKey = '',
  previousFileKey = '',
  entries = null,
  policy,
}) {
  const batch = Array.isArray(entries) ? entries : [{ fileKey, previousFileKey, bytes }]
  const { taskState, deltaFiles, deltaBytes } = planStageLimitDeltas(state, taskId, batch)
  if (taskState.files + deltaFiles > Number(policy.maxAgentStagedFilesPerTask || 0)) {
    throw toStageError(
      'staged_task_file_limit',
      `Task "${taskId}" exceeded maxAgentStagedFilesPerTask (${Number(policy.maxAgentStagedFilesPerTask || 0)}).`,
    )
  }
  if (state.totalFiles + deltaFiles > Number(policy.maxAgentStagedFilesPerDelegation || 0)) {
    throw toStageError(
      'staged_delegation_file_limit',
      `Delegation exceeded maxAgentStagedFilesPerDelegation (${Number(policy.maxAgentStagedFilesPerDelegation || 0)}).`,
    )
  }
  if (state.totalBytes + deltaBytes > Number(policy.maxAgentStagedTotalBytesPerDelegation || 0)) {
    throw toStageError(
      'staged_delegation_byte_limit',
      `Delegation exceeded maxAgentStagedTotalBytesPerDelegation (${Number(policy.maxAgentStagedTotalBytesPerDelegation || 0)} bytes).`,
    )
  }
  return taskState
}

function commitStagedChange({
  state,
  taskId,
  bytes,
  fileKey = '',
  previousFileKey = '',
  change,
  runtime,
}) {
  const { taskState, simulated, deltaFiles, deltaBytes } = planStageLimitDeltas(state, taskId, [{ fileKey, previousFileKey, bytes }])
  state.totalFiles = Math.max(0, state.totalFiles + deltaFiles)
  state.totalBytes = Math.max(0, state.totalBytes + deltaBytes)
  state.byTask.set(taskId, {
    files: Math.max(0, taskState.files + deltaFiles),
    bytes: Math.max(0, taskState.bytes + deltaBytes),
    fileBytes: simulated,
  })
  runtime.stagedChanges.push(change)
}

function emitStagedChange({
  emit,
  threadId,
  turnId,
  stepId,
  delegationId,
  taskId,
  roleId,
  role,
  stagedChange,
}) {
  emit('moa:agent-file-staged', {
    threadId,
    turnId,
    stepId,
    delegationId,
    taskId,
    agentRoleId: roleId,
    agentRole: role,
    filePath: stagedChange.filePath,
    renamedFrom: String(stagedChange.renamedFrom || ''),
    changeType: String(stagedChange.changeType || ''),
    revisionId: stagedChange.revisionId,
    rev: stagedChange.rev,
    prevRevisionId: stagedChange.prevRevisionId,
    contentBytes: stagedChange.bytes,
    addedLines: stagedChange.addedLines,
    removedLines: stagedChange.removedLines,
    status: 'staged',
    startedAt: stagedChange.createdAt,
    finishedAt: stagedChange.createdAt,
    durationMs: 0,
  })
}

export function stageAgentWrite({
  projectFolder,
  taskId,
  roleId,
  role,
  delegationId,
  turnId,
  threadId,
  stepId,
  toolInput,
  editInput = null,
  policy,
  runtime,
  emit,
  fileRevisionContext,
}) {
  const state = ensureStagedState(runtime)
  const normalized = normalizeAgentWriteInput(toolInput)
  if (!normalized.path) {
    throw toStageError('missing_path', 'write_file requires a non-empty "path".')
  }

  assertAgentToolOutsideAddomData(projectFolder, 'write_file', { path: normalized.path })
  const abs = safeProjectPath(projectFolder, normalized.path)
  const prevContent = readExistingTextFile(abs, normalized.path, fileRevisionContext)
  if (editInput) {
    if (prevContent === null) throw toStageError('file_not_found', `File not found: ${normalized.path}`)
    normalized.content = resolveExactFileEdit(prevContent, editInput)
  }
  const bytes = Buffer.byteLength(normalized.content, 'utf8')
  if (bytes > Number(policy.maxAgentStagedBytesPerFile || 0)) {
    throw toStageError(
      'staged_file_too_large',
      `Staged write exceeds maxAgentStagedBytesPerFile (${Number(policy.maxAgentStagedBytesPerFile || 0)} bytes).`,
    )
  }
  const fileKey = stagedBaseKey(projectFolder, normalized.path)
  const previousDeleteKey = `delete:${fileKey}`
  enforceStageLimits({ state, taskId, bytes, fileKey, previousFileKey: previousDeleteKey, policy })

  const createdAt = Date.now()
  const base = stagedChainBase(runtime, projectFolder, normalized.path, prevContent)
  const effect = projectOperation(runtime, projectFolder,
    { operationType: 'write_file', originalPath: normalized.path, targetPath: normalized.path, base })
  const note = buildStageNote({
    delegationId,
    taskId,
    roleId,
    role,
    reason: 'agent_write_file',
    ...effect,
    baseFileExists: base !== null,
  })
  // Apply isolated workspace mutation before persisting artifact/limit state so workspace failures leave no split-brain records.
  const savedFiles = captureWorkspaceSnapshot(runtime, projectFolder, [normalized.path])
  const savedRevisions = fileRevisionContext instanceof Map ? new Map(fileRevisionContext) : null
  try {
    applyManagedWorkspaceChange({
      runtime,
      projectFolder,
      operationType: 'write_file',
      originalPath: normalized.path,
      targetPath: normalized.path,
      content: normalized.content,
      fileRevisionContext,
    })
  } catch (error) {
    restoreWorkspaceSnapshot(savedFiles, fileRevisionContext, savedRevisions)
    throw error
  }
  const artifactRecord = recordWrite({
    project: runtime.sourceProjectFolder || projectFolder,
    filePath: normalized.path,
    newContent: normalized.content,
    prevContent,
    source: 'ai_suggestion',
    note,
    stagedBaseContent: base ?? '',
    threadId,
    turnId,
  })
  rememberStagedBase(runtime, projectFolder, normalized.path, base)

  const lineDelta = countLineDelta(prevContent ?? '', normalized.content)
  const stagedChange = {
    filePath: normalized.path,
    revisionId: String(artifactRecord?.newRevId || ''),
    rev: Number(artifactRecord?.rev || 0) || 0,
    prevRevisionId: String(artifactRecord?.prevRevId || ''),
    taskId: String(taskId || ''),
    roleId: String(roleId || ''),
    role: String(role || ''),
    bytes,
    addedLines: Number(lineDelta?.addedLines || 0) || 0,
    removedLines: Number(lineDelta?.removedLines || 0) || 0,
    createdAt,
    // What applying it does to the project, as the note says.
    changeType: effect.operationType,
    renamedFrom: effect.operationType === 'move_file' ? effect.originalPath : '',
  }

  commitStagedChange({
    state,
    taskId,
    bytes,
    fileKey,
    previousFileKey: previousDeleteKey,
    change: stagedChange,
    runtime,
  })
  emitStagedChange({
    emit,
    threadId,
    turnId,
    stepId,
    delegationId,
    taskId,
    roleId,
    role,
    stagedChange,
  })
  return stagedChange
}

export function stageAgentPatch({
  projectFolder,
  taskId,
  roleId,
  role,
  delegationId,
  turnId,
  threadId,
  stepId,
  toolInput,
  policy,
  runtime,
  emit,
  fileRevisionContext,
}) {
  const state = ensureStagedState(runtime)
  const normalized = normalizeAgentPatchInput(toolInput)
  if (!normalized.patch.trim()) {
    throw toStageError('missing_operation', 'apply_patch requires a non-empty patch string.')
  }

  const parsed = normalizeApplyPatchInput({
    toolInput: { patch: normalized.patch },
  })
  const touchedKeys = new Set()
  for (const entry of parsed.operations) {
    // Compare across operations so a case-only rename within one move block stays allowed.
    const entryKeys = [...new Set([entry.path, entry.newPath].filter(Boolean).map((target) => stagedBaseKey(projectFolder, target)))]
    for (const key of entryKeys) {
      if (touchedKeys.has(key)) {
        const display = [entry.path, entry.newPath].find((target) => target && stagedBaseKey(projectFolder, target) === key) || entry.path
        throw toStageError(
          'duplicate_patch_target',
          `apply_patch cannot target "${display}" more than once in one patch; combine hunks or split into separate calls.`,
        )
      }
    }
    for (const key of entryKeys) touchedKeys.add(key)
  }

  assertAgentToolOutsideAddomData(projectFolder, 'apply_patch', { patch: normalized.patch })
  if (fileRevisionContext) {
    for (const entry of parsed.operations) {
      for (const target of [entry.path, entry.newPath].filter(Boolean)) {
        readExistingTextFile(safeProjectPath(projectFolder, target), target, fileRevisionContext)
      }
    }
  }
  const previewResult = resolveApplyPatchPreview({
    projectRoot: projectFolder,
    toolInput: { patch: normalized.patch },
  })
  const changes = Array.isArray(previewResult.changes) && previewResult.changes.length > 0
    ? previewResult.changes
    : [previewResult]

  const prepared = changes.map((preview) => {
    const operationType = String(preview.type || '').trim().toLowerCase()
    const originalPath = String(preview.relativePath || '').trim()
    const targetPath = String(preview.targetRelativePath || preview.relativePath || '').trim()
    const previousContent = String(preview.previousContent ?? '')
    const nextContent = String(preview.nextContent ?? '')
    const bytes = Buffer.byteLength(nextContent, 'utf8')
    if (bytes > Number(policy.maxAgentStagedBytesPerFile || 0)) {
      throw toStageError(
        'staged_file_too_large',
        `Staged patch exceeds maxAgentStagedBytesPerFile (${Number(policy.maxAgentStagedBytesPerFile || 0)} bytes).`,
      )
    }
    const base = stagedChainBase(runtime, projectFolder, originalPath, operationType === 'create_file' ? null : previousContent)
    const effect = projectOperation(runtime, projectFolder, { operationType, originalPath, targetPath, base })
    const deletesMovedFile = operationType === 'delete_file' && !samePlace(projectFolder, effect.targetPath, originalPath)
    const rawTargetKey = stagedBaseKey(projectFolder, operationType === 'move_file' ? targetPath : effect.targetPath)
    const fileKey = effect.operationType === 'delete_file' ? `delete:${rawTargetKey}` : rawTargetKey
    const previousFileKey = operationType === 'move_file' || operationType === 'delete_file'
      ? stagedBaseKey(projectFolder, originalPath)
      : `delete:${rawTargetKey}`
    const replacedStagedPath = (operationType === 'move_file' || deletesMovedFile) ? originalPath : ''
    return { operationType, originalPath, targetPath, previousContent, nextContent, bytes, base, effect, deletesMovedFile, fileKey, previousFileKey, replacedStagedPath }
  })

  enforceStageLimits({ state, taskId, entries: prepared, policy })

  // Apply all isolated workspace changes atomically with rollback before persisting any SQLite revisions or emitting UI events.
  const savedFiles = captureWorkspaceSnapshot(runtime, projectFolder, prepared.flatMap((item) => [item.originalPath, item.targetPath]))
  const savedRevisions = fileRevisionContext instanceof Map ? new Map(fileRevisionContext) : null
  try {
    for (const item of prepared) {
      applyManagedWorkspaceChange({
        runtime,
        projectFolder,
        operationType: item.operationType,
        originalPath: item.originalPath,
        targetPath: item.targetPath,
        content: item.nextContent,
        fileRevisionContext,
      })
    }
  } catch (error) {
    restoreWorkspaceSnapshot(savedFiles, fileRevisionContext, savedRevisions)
    throw error
  }

  const stagedChanges = []
  for (const item of prepared) {
    const { operationType, originalPath, targetPath, previousContent, nextContent, bytes, base, effect, deletesMovedFile, fileKey, previousFileKey, replacedStagedPath } = item
    const createdAt = Date.now()
    const note = buildStageNote({
      delegationId,
      taskId,
      roleId,
      role,
      reason: 'agent_apply_patch',
      ...effect,
      baseFileExists: base !== null,
    })
    const artifactRecord = recordWrite({
      project: runtime.sourceProjectFolder || projectFolder,
      filePath: effect.targetPath,
      newContent: nextContent,
      prevContent: previousContent,
      source: 'ai_suggestion',
      note,
      stagedBaseContent: base ?? '',
      threadId,
      turnId,
    })
    // A moved file's chain base follows it to its new path (replacing any deleted-file base previously there);
    // the old path is free for a new file.
    if (operationType === 'move_file' && runtime.stagedBases instanceof Map) {
      runtime.stagedBases.delete(stagedBaseKey(projectFolder, originalPath))
      runtime.stagedBases.set(stagedBaseKey(projectFolder, targetPath), base)
    }
    if (operationType === 'move_file') rememberStagedMove(runtime, projectFolder, originalPath, targetPath, { inProject: base !== null })
    if (deletesMovedFile) {
      runtime.stagedMoves?.delete(stagedBaseKey(projectFolder, originalPath))
      runtime.stagedBases?.delete(stagedBaseKey(projectFolder, originalPath))
    } else if (operationType !== 'move_file') {
      rememberStagedBase(runtime, projectFolder, originalPath, base)
    }

    const lineDelta = countLineDelta(previousContent, nextContent)
    const stagedChange = {
      filePath: effect.targetPath,
      revisionId: String(artifactRecord?.newRevId || ''),
      rev: Number(artifactRecord?.rev || 0) || 0,
      prevRevisionId: String(artifactRecord?.prevRevId || ''),
      taskId: String(taskId || ''),
      roleId: String(roleId || ''),
      role: String(role || ''),
      bytes,
      addedLines: Number(lineDelta?.addedLines || 0) || 0,
      removedLines: Number(lineDelta?.removedLines || 0) || 0,
      createdAt,
      // What applying it does to the project, as the note says.
      changeType: effect.operationType,
      renamedFrom: effect.operationType === 'move_file' ? effect.originalPath : '',
      ...(replacedStagedPath ? { replacedStagedPath } : {}),
    }

    commitStagedChange({
      state,
      taskId,
      bytes,
      fileKey,
      previousFileKey,
      change: stagedChange,
      runtime,
    })
    emitStagedChange({
      emit,
      threadId,
      turnId,
      stepId,
      delegationId,
      taskId,
      roleId,
      role,
      stagedChange,
    })
    stagedChanges.push(stagedChange)
  }
  return stagedChanges.length === 1 ? stagedChanges[0] : { ...stagedChanges[0], stagedChanges }
}
