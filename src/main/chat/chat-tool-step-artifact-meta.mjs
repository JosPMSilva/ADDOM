import fs from 'node:fs/promises'
import path from 'path'
import { getLatestRevision, getRevision, getTurnBaselineContent, recordWrite, getBaseRevisionId } from '../memory/artifact-store.mjs'
import { countLineDelta } from '../../common/chat/diff-math.mjs'
import { buildPreviewableUnifiedDiff } from '../tools/apply-patch-core.mjs'

const MAX_PREVIEW_FILE_BYTES = 1_048_576

async function readFileIfSmall(absPath) {
  try {
    const stat = await fs.stat(absPath)
    if (stat.isDirectory() || stat.size > MAX_PREVIEW_FILE_BYTES) return null
    return await fs.readFile(absPath, 'utf8')
  } catch {
    return null
  }
}

// A later write, restore or rollback can rewrite lines an earlier write of the same turn added, so
// each row reports the turn's net change from the file's content before the turn rather than
// adding its own counts to theirs.
export function withTurnNetFromBaseline(fileChange, { projectFolder, filePath, turnId, finalContent }) {
  if (!fileChange || typeof finalContent !== 'string') return fileChange
  const baseline = getTurnBaselineContent(projectFolder, filePath, turnId)
  if (baseline === null) return fileChange
  const net = countLineDelta(baseline, finalContent)
  return { ...fileChange, turnNetAddedLines: net.addedLines, turnNetRemovedLines: net.removedLines,
    turnNetFromBaseline: true, turnNetUnchanged: baseline === finalContent }
}

function readKnownContent(value) {
  return typeof value === 'string' ? value : null
}

function buildArtifactBackedFileChange({
  filePath = '',
  artifactRecord = null,
  fallbackBeforeContent = null,
  fallbackAfterContent = null,
  exactBeforeContent = null,
  changeType = '',
  source = '',
  renamedFrom = '',
  contentBytes = null,
} = {}) {
  const normalizedPath = String(filePath || '').trim()
  if (!normalizedPath) return null
  const newRevId = String(artifactRecord?.newRevId || artifactRecord?.id || '').trim()
  const prevRevId = String(artifactRecord?.prevRevId || artifactRecord?.prev_rev_id || '').trim()
  const previousRevision = prevRevId ? getRevision(prevRevId) : null
  const nextRevision = newRevId ? getRevision(newRevId) : null
  // A rename compares with its source file, not with older history stored under the new path.
  const previousContent = readKnownContent(exactBeforeContent)
    ?? readKnownContent(previousRevision?.content)
    ?? readKnownContent(fallbackBeforeContent)
  const nextContent = readKnownContent(nextRevision?.content) ?? readKnownContent(fallbackAfterContent)
  const hasExactContent = previousContent !== null && nextContent !== null
  const lineDelta = hasExactContent ? countLineDelta(previousContent, nextContent) : null
  const exactContentBytes = nextContent === null ? null : Buffer.byteLength(nextContent, 'utf8')
  const normalizedContentBytes = Number.isFinite(Number(contentBytes))
    ? Math.max(0, Number(contentBytes) || 0)
    : (exactContentBytes ?? 0)

  return {
    filePath: normalizedPath,
    renamedFrom: String(renamedFrom || '').trim(),
    newRevId,
    prevRevId,
    rev: Number(artifactRecord?.rev || 0) || 0,
    contentBytes: normalizedContentBytes,
    ...(lineDelta
      ? {
          addedLines: Number(lineDelta.addedLines || 0) || 0,
          removedLines: Number(lineDelta.removedLines || 0) || 0,
        }
      : {}),
    ...(hasExactContent
      ? {
          diffText: buildPreviewableUnifiedDiff({
            previousContent,
            nextContent,
          }),
        }
      : {}),
    changeType,
    source,
    ...(artifactRecord?.conflict
      ? {
          conflict: true,
          conflictBaseRevId: artifactRecord.conflictBaseRevId,
          conflictActualRevId: artifactRecord.conflictActualRevId,
        }
      : {}),
  }
}

// A file is created when it was not there before. Older history under its path does not change that; a
// link to an earlier revision of the same turn does, since the turn then started with the file.
function createdOrModified(prevExisted, artifactRecord) {
  return prevExisted === true || artifactRecord?.prevRevId ? 'modified' : 'created'
}

export async function resolveToolWriteArtifactMeta({
  tc = {},
  projectFolder = '',
  toolInput = {},
  execResult = {},
  applyPreviewContent = '',
  sendArtifactsUpdated = () => {},
  expectedBaseRevId = '',
  threadId = '',
  turnId = '',
} = {}) {
  const toolName = String(tc?.name || '')

  if (toolName === 'save_attachment' && execResult.attachmentSave) {
    // A byte-for-byte copy is a proven file creation, not a text revision or invented diff.
    // Replacing a text file records a revision so the change can be rolled back.
    const saved = execResult.attachmentSave
    if (saved.changeType === 'modified' && typeof execResult.prevContent === 'string' && projectFolder) {
      try {
        const newContent = await readFileIfSmall(path.resolve(projectFolder, saved.filePath))
        if (typeof newContent === 'string') {
          const artifactRecord = recordWrite({ project: projectFolder, filePath: saved.filePath, newContent,
            prevContent: execResult.prevContent, prevExists: true, source: 'ai_write', expectedBaseRevId, threadId, turnId })
          const lineDelta = countLineDelta(execResult.prevContent, newContent)
          sendArtifactsUpdated(saved.filePath)
          return withTurnNetFromBaseline({ ...saved, newRevId: artifactRecord?.newRevId ?? '', prevRevId: artifactRecord?.prevRevId ?? '',
            rev: Number(artifactRecord?.rev || 0), addedLines: Number(lineDelta?.addedLines || 0), removedLines: Number(lineDelta?.removedLines || 0) },
          { projectFolder, filePath: saved.filePath, turnId, finalContent: newContent })
        }
      } catch { /* non-fatal: the save stands without a rollback revision */ }
    }
    sendArtifactsUpdated(saved.filePath)
    return saved
  }

  // A project instruction file is recorded like a write, so the turn shows it with its diff and Undo.
  const instructionUpdate = toolName === 'update_instructions' ? execResult?.instructionUpdate : null
  if (instructionUpdate?.relativePath && projectFolder) {
    try {
      const filePath = instructionUpdate.relativePath
      const artifactRecord = recordWrite({ project: projectFolder, filePath, newContent: instructionUpdate.newContent,
        prevContent: instructionUpdate.prevContent, prevExists: instructionUpdate.prevExisted === true, source: 'ai_write',
        expectedBaseRevId, threadId, turnId })
      const lineDelta = countLineDelta(instructionUpdate.prevContent ?? '', instructionUpdate.newContent)
      sendArtifactsUpdated(filePath)
      return withTurnNetFromBaseline({
        filePath, newRevId: artifactRecord?.newRevId ?? '', prevRevId: artifactRecord?.prevRevId ?? '',
        rev: Number(artifactRecord?.rev || 0), contentBytes: Buffer.byteLength(instructionUpdate.newContent, 'utf8'),
        addedLines: Number(lineDelta?.addedLines || 0), removedLines: Number(lineDelta?.removedLines || 0),
        changeType: instructionUpdate.prevExisted ? 'edited' : 'created', source: 'ai_write',
      }, { projectFolder, filePath, turnId, finalContent: instructionUpdate.newContent })
    } catch {
      return null
    }
  }

  if ((toolName === 'write_file' || toolName === 'edit_file') && projectFolder && toolInput?.path) {
    try {
      const newContent = toolName === 'edit_file'
        ? await fs.readFile(path.resolve(projectFolder, toolInput.path), 'utf8')
        : (toolInput.content ?? '')
      const artifactRecord = recordWrite({
        project: projectFolder,
        filePath: toolInput.path,
        newContent,
        prevContent: execResult.prevContent,
        prevExists: execResult.prevExisted === true,
        source: 'ai_write',
        expectedBaseRevId,
        threadId,
        turnId,
      })
      const lineDelta = countLineDelta(execResult.prevContent ?? '', newContent)
      sendArtifactsUpdated(toolInput.path)
      return withTurnNetFromBaseline({
        filePath: String(toolInput.path ?? '').trim(),
        newRevId: artifactRecord?.newRevId ?? '',
        prevRevId: artifactRecord?.prevRevId ?? '',
        rev: Number(artifactRecord?.rev || 0),
        contentBytes: Buffer.byteLength(String(newContent), 'utf8'),
        addedLines: Number(lineDelta?.addedLines || 0),
        removedLines: Number(lineDelta?.removedLines || 0),
        changeType: toolName === 'edit_file' ? 'edited' : createdOrModified(execResult.prevExisted, artifactRecord),
        source: 'ai_write',
        ...(artifactRecord?.conflict ? { conflict: true, conflictBaseRevId: artifactRecord.conflictBaseRevId, conflictActualRevId: artifactRecord.conflictActualRevId } : {}),
      }, { projectFolder, filePath: toolInput.path, turnId, finalContent: String(newContent) })
    } catch {
      return null
    }
  }

  if (toolName === 'apply_patch' && projectFolder && execResult?.applyPatchMeta && typeof execResult.applyPatchMeta === 'object') {
    try {
      const patchMeta = execResult.applyPatchMeta
      const originalPath = String(patchMeta.path || '').trim()
      const targetPath = String(patchMeta.newPath || patchMeta.path || '').trim()
      const changeType = String(patchMeta.type || '').trim().toLowerCase()
      const newContent = changeType === 'delete_file'
        ? ''
        : (Object.prototype.hasOwnProperty.call(patchMeta, 'newContent')
            ? String(patchMeta.newContent ?? '')
            : String(applyPreviewContent ?? ''))
      // For apply_patch, the target path may differ from the pre-captured
      // expectedBaseRevId (which was based on toolInput.path). Re-resolve
      // the base revision for the actual target path to avoid false
      // positive / false negative conflict detection.
      let patchExpectedBaseRevId = expectedBaseRevId
      if (targetPath && typeof getBaseRevisionId === 'function') {
        try {
          const resolvedBase = getBaseRevisionId(projectFolder, targetPath)
          if (resolvedBase) patchExpectedBaseRevId = resolvedBase
        } catch { /* non-fatal */ }
      }
      const artifactRecord = recordWrite({
        project: projectFolder,
        filePath: targetPath,
        newContent,
        prevContent: changeType === 'move_file' ? readKnownContent(patchMeta.targetPrevContent) : execResult.prevContent,
        // An update or delete patch acts on a file that was there, so its empty content is an empty file.
        prevExists: changeType === 'create_file' ? patchMeta.prevExisted === true : changeType === 'move_file' ? null : true,
        source: 'ai_write',
        expectedBaseRevId: patchExpectedBaseRevId,
        threadId,
        turnId,
        ...(changeType === 'delete_file' ? { note: 'Deleted via apply_patch' } : {}),
      })
      if (changeType === 'move_file' && originalPath && originalPath !== targetPath) {
        recordWrite({ project: projectFolder, filePath: originalPath, newContent: '', prevContent: execResult.prevContent, prevExists: true,
          source: 'ai_write', note: `Moved to ${targetPath} via apply_patch`, threadId, turnId })
      }
      const lineDelta = countLineDelta(execResult.prevContent ?? '', newContent)
      if (targetPath) sendArtifactsUpdated(targetPath)
      if (changeType === 'move_file' && originalPath && originalPath !== targetPath) {
        sendArtifactsUpdated(originalPath)
      }
      const patchFileChange = {
        filePath: targetPath,
        newRevId: artifactRecord?.newRevId ?? '',
        prevRevId: artifactRecord?.prevRevId ?? '',
        rev: Number(artifactRecord?.rev || 0),
        contentBytes: Buffer.byteLength(String(newContent), 'utf8'),
        addedLines: Number(lineDelta?.addedLines || 0),
        removedLines: Number(lineDelta?.removedLines || 0),
        diffText: buildPreviewableUnifiedDiff({
          diffText: String(patchMeta.diffText || ''),
          previousContent: execResult.prevContent,
          nextContent: newContent,
        }),
        changeType: changeType === 'create_file'
          ? createdOrModified(patchMeta.prevExisted, artifactRecord)
          : changeType === 'delete_file'
            ? 'deleted'
            : changeType === 'move_file'
              ? 'moved'
              : 'modified',
        source: 'ai_write',
        ...(artifactRecord?.conflict ? { conflict: true, conflictBaseRevId: artifactRecord.conflictBaseRevId, conflictActualRevId: artifactRecord.conflictActualRevId } : {}),
      }
      return changeType === 'move_file' || changeType === 'delete_file'
        ? patchFileChange
        : withTurnNetFromBaseline(patchFileChange, { projectFolder, filePath: targetPath, turnId, finalContent: newContent })
    } catch {
      return null
    }
  }

  if (toolName === 'delete_file' && projectFolder && toolInput?.path) {
    try {
      const artifactRecord = recordWrite({
        project: projectFolder,
        filePath: toolInput.path,
        newContent: '',
        prevContent: execResult.prevContent,
        source: 'ai_write',
        note: 'Deleted via delete_file',
        expectedBaseRevId,
        threadId,
        turnId,
      })
      const lineDelta = countLineDelta(execResult.prevContent ?? '', '')
      sendArtifactsUpdated(toolInput.path)
      return {
        filePath: String(toolInput.path ?? '').trim(),
        newRevId: artifactRecord?.newRevId ?? '',
        prevRevId: artifactRecord?.prevRevId ?? '',
        rev: Number(artifactRecord?.rev || 0),
        contentBytes: 0,
        addedLines: Number(lineDelta?.addedLines || 0),
        removedLines: Number(lineDelta?.removedLines || 0),
        changeType: 'deleted',
        source: 'ai_write',
        ...(artifactRecord?.conflict ? { conflict: true, conflictBaseRevId: artifactRecord.conflictBaseRevId, conflictActualRevId: artifactRecord.conflictActualRevId } : {}),
      }
    } catch {
      return null
    }
  }

  if (toolName === 'rename_file' && projectFolder && toolInput?.old_path && toolInput?.new_path) {
    try {
      const oldPath = String(toolInput.old_path || '').trim()
      const newPath = String(toolInput.new_path || '').trim()
      const renamedAbs = path.resolve(projectFolder, newPath)
      const renamedStat = await fs.stat(renamedAbs)
      let previousContent = readKnownContent(execResult.prevContent)
      const sourcePrevContent = previousContent
      if (previousContent === null) {
        previousContent = readKnownContent(getLatestRevision(projectFolder, oldPath)?.content)
      }
      let newContent = null
      try {
        const maybe = await readFileIfSmall(renamedAbs)
        if (typeof maybe === 'string') newContent = maybe
      } catch {
        // Non-fatal.
      }
      if (newContent === null && previousContent !== null) {
        newContent = previousContent
      }
      if (newContent === null) {
        sendArtifactsUpdated(oldPath)
        sendArtifactsUpdated(newPath)
        return {
          filePath: newPath,
          renamedFrom: oldPath,
          contentBytes: Number(renamedStat.size || 0) || 0,
          changeType: 'renamed',
          source: 'ai_write',
        }
      }
      const createdRecord = recordWrite({
        project: projectFolder,
        filePath: newPath,
        newContent,
        prevContent: readKnownContent(execResult.renameMeta?.destinationPrevContent),
        source: 'ai_write',
        note: `Renamed from ${oldPath}`,
        threadId,
        turnId,
      })
      if (previousContent !== null) {
        recordWrite({
          project: projectFolder,
          filePath: oldPath,
          newContent: '',
          prevContent: sourcePrevContent,
          source: 'ai_write',
          expectedBaseRevId,
          note: `Renamed to ${newPath}`,
          threadId,
          turnId,
        })
      }
      sendArtifactsUpdated(oldPath)
      sendArtifactsUpdated(newPath)
      return buildArtifactBackedFileChange({
        filePath: newPath,
        artifactRecord: createdRecord,
        fallbackBeforeContent: previousContent,
        fallbackAfterContent: newContent,
        exactBeforeContent: previousContent,
        changeType: 'renamed',
        source: 'ai_write',
        renamedFrom: oldPath,
        contentBytes: Number(renamedStat.size || 0) || 0,
      })
    } catch {
      return null
    }
  }

  if (toolName === 'git_checkout_file' && projectFolder && toolInput?.path && typeof execResult?.prevContent === 'string') {
    try {
      const filePath = String(toolInput.path ?? '').trim()
      const absPath = path.resolve(projectFolder, filePath)
      const restoredContent = await readFileIfSmall(absPath)
      if (typeof restoredContent !== 'string' || restoredContent === execResult.prevContent) return null
      const ref = String(toolInput.ref ?? 'HEAD').trim() || 'HEAD'
      const artifactRecord = recordWrite({
        project: projectFolder,
        filePath,
        newContent: restoredContent,
        prevContent: execResult.prevContent,
        source: 'ai_write',
        note: `Restored from Git ${ref}`,
        threadId,
        turnId,
      })
      sendArtifactsUpdated(filePath)
      return withTurnNetFromBaseline(buildArtifactBackedFileChange({
        filePath,
        artifactRecord,
        fallbackBeforeContent: execResult.prevContent,
        exactBeforeContent: execResult.prevContent,
        fallbackAfterContent: restoredContent,
        changeType: 'rolled_back',
        source: 'ai_write',
        contentBytes: Buffer.byteLength(restoredContent, 'utf8'),
      }), { projectFolder, filePath, turnId, finalContent: restoredContent })
    } catch {
      return null
    }
  }

  if (toolName === 'rollback_file' && projectFolder && toolInput?.path && execResult?.prevContent !== undefined) {
    try {
      const filePath = String(toolInput.path ?? '').trim()
      const latestRevision = getLatestRevision(projectFolder, filePath)
      const absPath = path.resolve(projectFolder, filePath)
      const fileStat = await fs.stat(absPath)
      let nextContent = readKnownContent(latestRevision?.content)
      if (nextContent === null) {
        nextContent = await fs.readFile(absPath, 'utf8')
      }
      sendArtifactsUpdated(filePath)
      return withTurnNetFromBaseline(buildArtifactBackedFileChange({
        filePath,
        artifactRecord: latestRevision,
        fallbackBeforeContent: readKnownContent(execResult.prevContent),
        exactBeforeContent: readKnownContent(execResult.prevContent),
        fallbackAfterContent: nextContent,
        changeType: 'rolled_back',
        source: 'rollback',
        contentBytes: Number(fileStat.size || 0) || 0,
      }), { projectFolder, filePath, turnId, finalContent: nextContent })
    } catch {
      return null
    }
  }

  if (toolName === 'apply_artifact_revision' && execResult?.artifactApply) {
    const applyMeta = execResult.artifactApply
    const appliedRevision = applyMeta.newRevId ? getRevision(applyMeta.newRevId) : null
    const actualContent = readKnownContent(appliedRevision?.content) ?? String(applyPreviewContent ?? '')
    // The apply reports what it wrote (merged, line endings kept); the preview is only a fallback.
    const lineDelta = Number.isFinite(applyMeta.addedLines) && Number.isFinite(applyMeta.removedLines)
      ? { addedLines: applyMeta.addedLines, removedLines: applyMeta.removedLines }
      : countLineDelta(execResult.prevContent ?? '', actualContent)
    const writeArtifactMeta = {
      filePath: String(applyMeta.filePath || '').trim(),
      newRevId: String(applyMeta.newRevId || ''),
      prevRevId: String(applyMeta.prevRevId || ''),
      rev: Number(applyMeta.newRev || 0) || 0,
      contentBytes: Number(applyMeta.contentBytes || 0) || 0,
      addedLines: Number(lineDelta?.addedLines || 0),
      removedLines: Number(lineDelta?.removedLines || 0),
      diffText: buildPreviewableUnifiedDiff({ previousContent: execResult.prevContent ?? '', nextContent: actualContent }),
      changeType: String(applyMeta.changeType || 'applied').trim().toLowerCase() || 'applied',
      renamedFrom: String(applyMeta.renamedFrom || '').trim(),
      source: 'apply_artifact_revision',
    }
    if (writeArtifactMeta.filePath) {
      sendArtifactsUpdated(writeArtifactMeta.filePath)
    }
    for (const extraPath of Array.isArray(applyMeta.auxiliaryPaths) ? applyMeta.auxiliaryPaths : []) {
      const normalized = String(extraPath || '').trim()
      if (normalized) sendArtifactsUpdated(normalized)
    }
    return writeArtifactMeta
  }

  return null
}
