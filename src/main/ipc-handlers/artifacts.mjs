import * as electron from 'electron'
import fs   from 'fs'
import path from 'path'
import {
  listFiles,
  listRevisions,
  listRecentRevisions,
  getRevision,
  getRevisionFor,
  deleteRevisionFor,
  getLatestRevision,
  recordWrite,
  deleteFile,
} from '../memory/artifact-store.mjs'
import { handleVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import { isRegisteredProjectPath } from '../workspace/registered-project.mjs'
import { listProjectPaths } from '../workspace/workspace-store.mjs'
import { generateMergeProposal } from '../chat/merge-resolution.mjs'
import { evaluateMergeResolutionApplyState } from '../artifacts/merge-resolution-guards.mjs'
import { hasUntrackedDiskChange } from '../artifacts/untracked-disk-change.mjs'
import * as vault from '../vault.mjs'
import { resolveOpenAIExecutionAuth } from '../api-clients/openai-execution-auth.mjs'

const { ipcMain } = electron

export function registerArtifactHandlers({ ipcMain: ipcMainImpl = ipcMain, listProjectsImpl = listProjectPaths } = {}) {
  function emitArtifactFileUpdated(event, filePath, {
    projectPath = '',
    treeChanged = false,
    source = 'artifacts',
  } = {}) {
    if (!event || event.sender.isDestroyed()) return
    const normalizedPath = String(filePath || '').trim().replace(/\\/g, '/')
    const eventProjectPath = String(projectPath || '').trim()
    sendVersioned(event.sender, 'artifacts:updated', {
      filePath: normalizedPath || null,
      ...(eventProjectPath ? { projectPath: eventProjectPath } : {}),
    })
    if (!treeChanged || !normalizedPath) return
    sendVersioned(event.sender, 'file:tree-changed', {
      projectPath: String(projectPath || '').trim(),
      filePath: normalizedPath,
      eventType: 'change',
      changedAt: Date.now(),
      source,
    })
  }

  function resolveProjectPath(project, filePath) {
    // Disk writes and deletes from here only ever touch a project the user added.
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
    const abs = path.resolve(project, filePath)
    const rel = path.relative(project, abs)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return { ok: false, error: 'Path escapes project root.' }
    }
    // Writes must not follow a link out of the project: check the deepest existing ancestor.
    try {
      const realRoot = fs.realpathSync(project)
      let probe = abs
      while (!fs.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe)
      const realProbe = fs.realpathSync(probe)
      const relReal = path.relative(realRoot, realProbe)
      if (relReal.startsWith('..') || path.isAbsolute(relReal)) {
        return { ok: false, error: 'Path escapes project root.' }
      }
      if (fs.lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink()) {
        return { ok: false, error: 'Path is a symbolic link.' }
      }
    } catch (err) {
      return { ok: false, error: `Path check failed: ${err.message}` }
    }
    return { ok: true, abs }
  }

  const RECENT_REVISION_LIMIT = 40
  const MAX_DISK_COMPARE_BYTES = 2_097_152

  // True when the file on disk is no longer the last revision ADDOM recorded: something outside
  // ADDOM edited or deleted it. Files too large to compare are not reported. Read without blocking
  // the main process: every turn with file changes asks this for each of its files. The comparison
  // ignores a BOM and CRLF endings, so neither the size nor a hash of the raw bytes can stand in for it.
  async function diskDiffersFromRevision(project, filePath, revision) {
    if (!revision) return false
    const resolved = resolveProjectPath(project, filePath)
    if (!resolved.ok) return false
    try {
      const stat = await fs.promises.stat(resolved.abs).catch((error) => {
        if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null
        throw error
      })
      if (!stat) return String(revision.content || '').length > 0
      if (!stat.isFile() || stat.size > MAX_DISK_COMPARE_BYTES) return false
      const diskContent = await fs.promises.readFile(resolved.abs, 'utf8')
      return hasUntrackedDiskChange({ diskContent, revisionContent: revision.content })
    } catch {
      return false
    }
  }

  // A staged suggestion was never written, so only a file that reached disk can count as deleted. Read
  // without blocking the main process, as a history can be long and a project on a slow disk.
  async function isMissingOnDisk(project, file) {
    if (file?.latest_source === 'ai_suggestion') return false
    const abs = path.resolve(project, String(file?.file_path || ''))
    const rel = path.relative(project, abs)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false
    return await fs.promises.lstat(abs).then(() => false, (error) => error?.code === 'ENOENT' || error?.code === 'ENOTDIR')
  }

  // Revision 0 is the pre-AI baseline, so it is a valid number to show.
  function formatRevisionNumber(revision) {
    const value = Number(revision?.rev)
    return Number.isInteger(value) && value >= 0 ? value : 'n/a'
  }

  function readFileIfExists(absPath) {
    try {
      if (fs.existsSync(absPath)) return fs.readFileSync(absPath, 'utf8')
    } catch {
      // non-fatal
    }
    return null
  }

  // The store only learns about writes made through the app. Keep a copy of
  // anything edited elsewhere before a restore replaces it.
  function preserveUntrackedDiskContent(project, filePath, diskContent) {
    const latest = getLatestRevision(project, filePath)
    if (!latest) return
    if (!hasUntrackedDiskChange({ diskContent, revisionContent: latest.content })) return
    recordWrite({
      project,
      filePath,
      newContent: diskContent,
      prevContent: null,
      source: 'manual_edit',
      note: 'Saved before restore',
    })
  }

  function writeRevisionToDisk(project, filePath, revision, {
    source = 'manual_rollback',
    note = '',
    event,
  } = {}) {
    const resolved = resolveProjectPath(project, filePath)
    if (!resolved.ok) return { ok: false, error: resolved.error }
    const prevContent = readFileIfExists(resolved.abs)
    preserveUntrackedDiskContent(project, filePath, prevContent)
    try {
      fs.mkdirSync(path.dirname(resolved.abs), { recursive: true })
      fs.writeFileSync(resolved.abs, String(revision?.content ?? ''), 'utf8')
    } catch (err) {
      return { ok: false, error: `Write failed: ${err.message}` }
    }

    const { newRevId, rev: newRev } = recordWrite({
      project,
      filePath,
      newContent: String(revision?.content ?? ''),
      prevContent,
      source,
      note,
    })

    emitArtifactFileUpdated(event, filePath, {
      projectPath: project,
      treeChanged: true,
      source: 'artifacts-write',
    })
    return { ok: true, newRevId, newRev, mode: 'rollback' }
  }

  function deleteCreatedFile(project, filePath, {
    source = 'manual_rollback',
    note = '',
    event,
  } = {}) {
    const resolved = resolveProjectPath(project, filePath)
    if (!resolved.ok) return { ok: false, error: resolved.error }
    const prevContent = readFileIfExists(resolved.abs)
    try {
      if (fs.existsSync(resolved.abs)) fs.unlinkSync(resolved.abs)
    } catch (err) {
      return { ok: false, error: `Delete failed: ${err.message}` }
    }

    const { newRevId, rev: newRev } = recordWrite({
      project,
      filePath,
      newContent: '',
      prevContent,
      source,
      note,
    })

    emitArtifactFileUpdated(event, filePath, {
      projectPath: project,
      treeChanged: true,
      source: 'artifacts-delete',
    })
    return { ok: true, newRevId, newRev, mode: 'delete_created', deleted: true }
  }

  function evaluateUndoConflict(project, filePath, expectedNewRevId) {
    const latest = getLatestRevision(project, filePath)
    const latestId = String(latest?.id || '')
    if (expectedNewRevId && latestId && latestId !== expectedNewRevId) {
      return {
        conflict: true,
        latestId,
        latestRev: Number(latest?.rev || 0) || 0,
      }
    }
    return {
      conflict: false,
      latestId,
      latestRev: Number(latest?.rev || 0) || 0,
    }
  }

  function isUndoRevisionChainSafe(expectedRevision, previousRevId) {
    if (!expectedRevision) return false
    const turnId = String(expectedRevision.origin_turn_id || '')
    const threadId = String(expectedRevision.origin_thread_id || '')
    const visited = new Set([expectedRevision.id])
    let cursorId = String(expectedRevision.prev_rev_id || '')

    // Whole-turn undo may span several AI writes. Every intervening revision
    // must still belong to that turn; a manual save is never part of its undo.
    while (cursorId !== previousRevId) {
      if (!turnId || !cursorId || visited.has(cursorId)) return false
      visited.add(cursorId)
      const revision = getRevision(cursorId)
      if (!revision
        || revision.project !== expectedRevision.project
        || revision.file_path !== expectedRevision.file_path
        || String(revision.source || '').startsWith('manual_')
        || String(revision.origin_turn_id || '') !== turnId
        || String(revision.origin_thread_id || '') !== threadId) {
        return false
      }
      cursorId = String(revision.prev_rev_id || '')
    }
    return true
  }

  function recordedCreation(project, filePath, revId) {
    let revision = revId ? getRevisionFor(revId, project, filePath) : null
    for (let steps = 0; revision && steps < 10_000; steps += 1) {
      if (!revision.prev_rev_id) return revision.source !== 'baseline'
      revision = getRevisionFor(revision.prev_rev_id, project, filePath)
    }
    return false
  }

  function undoFileChangeInternal(event, {
    project,
    filePath,
    newRevId = '',
    prevRevId = '',
  } = {}) {
    if (!project || !filePath) {
      return { ok: false, error: 'Missing required fields.' }
    }

    const normalizedPath = String(filePath || '').trim()
    const expectedNewRevId = String(newRevId || '').trim()
    const previousRevId = String(prevRevId || '').trim()

    const conflict = evaluateUndoConflict(project, normalizedPath, expectedNewRevId)
    if (conflict.conflict) {
      return {
        ok: false,
        conflict: true,
        reason: 'changed_since_turn',
        latestId: conflict.latestId,
        latestRev: conflict.latestRev,
      }
    }

    if (expectedNewRevId) {
      const resolved = resolveProjectPath(project, normalizedPath)
      if (!resolved.ok) return { ok: false, error: resolved.error }
      const expectedRevision = getRevisionFor(expectedNewRevId, project, normalizedPath)
      if (!isUndoRevisionChainSafe(expectedRevision, previousRevId)) {
        return {
          ok: false,
          conflict: true,
          reason: 'changed_since_turn',
          latestId: conflict.latestId,
          latestRev: conflict.latestRev,
        }
      }
      if (expectedRevision && hasUntrackedDiskChange({
        diskContent: readFileIfExists(resolved.abs),
        revisionContent: expectedRevision.content,
      })) {
        return {
          ok: false,
          conflict: true,
          reason: 'changed_on_disk',
          latestId: conflict.latestId,
          latestRev: conflict.latestRev,
        }
      }
    }

    if (previousRevId) {
      const rev = getRevisionFor(previousRevId, project, normalizedPath)
      if (!rev) return { ok: false, error: 'Revision not found.' }
      return writeRevisionToDisk(project, normalizedPath, rev, {
        source: 'manual_rollback',
        note: `Rolled back to rev ${formatRevisionNumber(rev)}`,
        event,
      })
    }

    // Only a file ADDOM recorded creating is deleted: the first revision of its history is
    // ADDOM's own write, not a baseline of content that was there before. The renderer's
    // change type alone never decides a delete.
    if (recordedCreation(project, normalizedPath, expectedNewRevId)) {
      return deleteCreatedFile(project, normalizedPath, {
        source: 'manual_rollback',
        note: 'Undid created file change',
        event,
      })
    }

    return { ok: false, error: 'Undo action is not supported for this file change.' }
  }


  handleVersioned(ipcMainImpl, 'artifacts:listFiles', async (_event, { project, threadId = '' }) => {
    if (!project) return []
    const files = listFiles(project, { threadId })
    // A project folder that is gone (moved, or a drive not attached) says nothing about its files. Only a
    // project the user added is looked up on disk, so a renderer path never probes another place (a share).
    const projectOnDisk = isRegisteredProjectPath(project, listProjectsImpl)
      && await fs.promises.stat(project).then((stat) => stat.isDirectory(), () => false)
    return await Promise.all(files.map(async (file) => ({
      ...file,
      missing_on_disk: projectOnDisk && await isMissingOnDisk(project, file),
    })))
  })

  handleVersioned(ipcMainImpl, 'artifacts:listRevisions', (_event, { project, filePath }) => {
    if (!project || !filePath) return []
    return listRevisions(project, filePath)
  })

  handleVersioned(ipcMainImpl, 'artifacts:getRevision', (_event, { id, project = '', filePath = '' }) => {
    if (!id) return null
    if (project && filePath) return getRevisionFor(id, project, filePath) || null
    return getRevision(id)
  })

  // Whether the file is no longer what the history last recorded for it. A suggestion never reached disk.
  handleVersioned(ipcMainImpl, 'artifacts:changedOnDisk', async (_event, { project, filePath }) => {
    if (!project || !filePath) return false
    const written = listRevisions(project, filePath).find((revision) => revision.source !== 'ai_suggestion')
    return written ? await diskDiffersFromRevision(project, filePath, getRevisionFor(written.id, project, filePath)) : false
  })

  handleVersioned(ipcMainImpl, 'artifacts:rollback', async (event, { project, filePath, revId }) => {
    if (!project || !filePath || !revId) {
      return { ok: false, error: 'Missing required fields.' }
    }

    const rev = getRevisionFor(revId, project, filePath)
    if (!rev) return { ok: false, error: 'Revision not found.' }

    return writeRevisionToDisk(project, filePath, rev, {
      source: 'manual_rollback',
      note: `Rolled back to rev ${formatRevisionNumber(rev)}`,
      event,
    })
  })

  handleVersioned(ipcMainImpl, 'artifacts:deleteFile', (event, { project, filePath }) => {
    if (!project || !filePath) return { ok: false, error: 'Missing fields.' }
    deleteFile(project, filePath)
    emitArtifactFileUpdated(event, filePath)
    return { ok: true }
  })

  handleVersioned(ipcMainImpl, 'artifacts:deleteRevision', (event, { project, filePath, id }) => {
    if (!id || !project || !filePath) return { ok: false, error: 'Missing revision id.' }
    if (!deleteRevisionFor(id, project, filePath)) return { ok: false, error: 'Revision not found.' }
    emitArtifactFileUpdated(event, filePath)
    return { ok: true }
  })

  handleVersioned(ipcMainImpl, 'artifacts:applyToDisk', async (event, { project, filePath, revId }) => {
    if (!project || !filePath || !revId) {
      return { ok: false, error: 'Missing required fields.' }
    }

    const rev = getRevisionFor(revId, project, filePath)
    if (!rev) return { ok: false, error: 'Revision not found.' }

    return writeRevisionToDisk(project, filePath, rev, {
      source: 'ai_write',
      note: `Applied suggestion (from rev ${Number(rev.rev || 0) || 'n/a'})`,
      event,
    })
  })

  handleVersioned(ipcMainImpl, 'artifacts:getLatestForFiles', async (_event, { project, filePaths = [] } = {}) => {
    if (!project || !Array.isArray(filePaths)) return { ok: false, rows: [] }
    const uniquePaths = Array.from(new Set(filePaths.map((p) => String(p || '').trim()).filter(Boolean)))
    const rows = await Promise.all(uniquePaths.map(async (filePath) => {
      const latest = getLatestRevision(project, filePath)
      return {
        filePath,
        latestId: String(latest?.id || ''),
        latestRev: Number(latest?.rev || 0) || 0,
        latestSource: String(latest?.source || ''),
        latestNote: String(latest?.note || ''),
        latestPrevRevId: String(latest?.prev_rev_id || ''),
        latestContentLength: String(latest?.content || '').length,
        latestAt: Number(latest?.created_at || 0) || 0,
        diskChanged: await diskDiffersFromRevision(project, filePath, latest),
        // Recent history, so each turn's row can say what changed the file after it.
        laterRevisions: latest ? listRecentRevisions(project, filePath, RECENT_REVISION_LIMIT).map((revision) => ({
          rev: Number(revision.rev || 0) || 0,
          source: String(revision.source || ''),
          note: String(revision.note || ''),
          originThreadId: String(revision.origin_thread_id || ''),
          originTurnId: String(revision.origin_turn_id || ''),
          createdAt: Number(revision.created_at || 0) || 0,
        })) : [],
      }
    }))
    return { ok: true, rows }
  })

  handleVersioned(ipcMainImpl, 'artifacts:undoFileChange', (event, payload = {}) => {
    return undoFileChangeInternal(event, payload || {})
  })

  handleVersioned(ipcMainImpl, 'artifacts:undoTurnFileChanges', (event, { project, changes = [] } = {}) => {
    if (!project || !Array.isArray(changes)) {
      return { ok: false, error: 'Missing required fields.', results: [], summary: { success: 0, conflicts: 0, failed: 0 } }
    }
    const normalized = changes
      .map((row) => ({
        project,
        filePath: String(row?.filePath || '').trim(),
        newRevId: String(row?.newRevId || '').trim(),
        prevRevId: String(row?.prevRevId || '').trim(),
        sequence: Number(row?.sequence || 0) || 0,
      }))
      .filter((row) => row.filePath)
      .sort((a, b) => Number(a.sequence || 0) - Number(b.sequence || 0))

    const results = normalized.map((row) => {
      const res = undoFileChangeInternal(event, row)
      return {
        filePath: row.filePath,
        ok: !!res?.ok,
        mode: String(res?.mode || ''),
        conflict: !!res?.conflict,
        reason: String(res?.reason || ''),
        error: String(res?.error || ''),
        newRevId: String(res?.newRevId || ''),
        newRev: Number(res?.newRev || 0) || 0,
        deleted: !!res?.deleted,
      }
    })

    const summary = results.reduce((acc, row) => {
      if (row.ok) acc.success += 1
      else if (row.conflict) acc.conflicts += 1
      else acc.failed += 1
      return acc
    }, { success: 0, conflicts: 0, failed: 0 })

    return { ok: true, results, summary }
  })

  // ── Merge resolution ────────────────────────────────────────────────────

  handleVersioned(ipcMainImpl, 'artifacts:requestMergeProposal', async (_event, {
    project,
    conflictBaseRevId = '',
    conflictActualRevId = '',
    newRevId = '',
    filePath = '',
    providerId = '',
    model = '',
  } = {}) => {
    if (!project || !filePath) {
      return { ok: false, error: 'Missing required fields (project, filePath).' }
    }
    if (!newRevId || !conflictActualRevId) {
      return { ok: false, error: 'Missing revision ids for conflict resolution.' }
    }

    // Fetch the three revisions
    const baseRev = conflictBaseRevId ? getRevisionFor(conflictBaseRevId, project, filePath) : null
    const theirsRev = getRevisionFor(conflictActualRevId, project, filePath)
    const oursRev = getRevisionFor(newRevId, project, filePath)

    if (!theirsRev) return { ok: false, error: `"Theirs" revision not found: ${conflictActualRevId}` }
    if (!oursRev) return { ok: false, error: `"Ours" revision not found: ${newRevId}` }

    const baseContent = String(baseRev?.content ?? '')
    const theirsContent = String(theirsRev.content ?? '')
    const oursContent = String(oursRev.content ?? '')

    const resolvedProviderId = String(providerId || '').trim()
    const resolvedModel = String(model || '').trim()
    if (!resolvedProviderId || !resolvedModel) {
      return { ok: false, error: 'No AI provider or model specified for merge resolution.' }
    }
    const normalizedProviderId = resolvedProviderId.toLowerCase()
    const openAIExecutionAuth = normalizedProviderId === 'openai'
      ? resolveOpenAIExecutionAuth()
      : null
    if (normalizedProviderId === 'openai' && openAIExecutionAuth?.ok !== true) {
      return {
        ok: false,
        error: String(
          openAIExecutionAuth?.userFacingBlockedMessage
          || openAIExecutionAuth?.blockedMessage
          || 'OpenAI authentication is unavailable for merge resolution.',
        ),
      }
    }
    const apiKey = normalizedProviderId === 'openai'
      ? String(openAIExecutionAuth?.apiKey || '')
      : (vault.getKey(resolvedProviderId) ?? '')

    return generateMergeProposal({
      baseContent,
      oursContent,
      theirsContent,
      filePath,
      providerId: resolvedProviderId,
      apiKey,
      model: resolvedModel,
    })
  })

  handleVersioned(ipcMainImpl, 'artifacts:applyMergeResolution', async (event, {
    project,
    filePath = '',
    mergedContent = '',
    conflictId = '',
    conflictBaseRevId = '',
    conflictActualRevId = '',
    newRevId = '',
  } = {}) => {
    if (!project || !filePath) {
      return { ok: false, error: 'Missing required fields (project, filePath).' }
    }
    if (typeof mergedContent !== 'string') {
      return { ok: false, error: 'Missing merged content.' }
    }

    // Write to disk and record in the artifact store in a single step.
    // We pass the merged content as a synthetic revision object to
    // writeRevisionToDisk which handles both the fs write and the
    // recordWrite call — avoiding the double-recording that would occur
    // if we called recordWrite separately before writeRevisionToDisk.
    const resolved = resolveProjectPath(project, filePath)
    if (!resolved.ok) return { ok: false, error: resolved.error }

    const guard = evaluateMergeResolutionApplyState({
      project,
      filePath,
      absPath: resolved.abs,
      expectedLatestRevId: String(newRevId || '').trim(),
    })
    if (!guard.ok) {
      return {
        ok: false,
        conflict: !!guard.conflict,
        reason: String(guard.reason || ''),
        latestId: String(guard.latestId || ''),
        latestRev: Number(guard.latestRev || 0) || 0,
        error: String(guard.error || 'Merge apply is no longer valid for this file.'),
      }
    }

    const prevContent = readFileIfExists(resolved.abs)
    try {
      fs.mkdirSync(path.dirname(resolved.abs), { recursive: true })
      fs.writeFileSync(resolved.abs, mergedContent, 'utf8')
    } catch (err) {
      return { ok: false, error: `Write failed: ${err.message}` }
    }

    const mergeNote = [
      'AI-assisted merge of conflicting revisions',
      conflictId ? `conflictId=${conflictId}` : '',
      conflictBaseRevId ? `base=${conflictBaseRevId}` : '',
      conflictActualRevId ? `theirs=${conflictActualRevId}` : '',
      newRevId ? `ours=${newRevId}` : '',
    ].filter(Boolean).join(' | ')

    const { newRevId: mergeRevId, rev: mergeRev } = recordWrite({
      project,
      filePath,
      newContent: mergedContent,
      prevContent,
      source: 'merge_resolution',
      note: mergeNote,
    })

    emitArtifactFileUpdated(event, filePath, {
      projectPath: project,
      treeChanged: true,
      source: 'artifacts-merge',
    })

    return {
      ok: true,
      newRevId: mergeRevId,
      newRev: mergeRev,
      conflictId,
    }
  })
}
