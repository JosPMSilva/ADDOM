import { promises as fs } from 'node:fs'
import path from 'node:path'

import { countLineDelta } from '../../common/chat/diff-math.mjs'
import { getRevision, recordWrite } from '../memory/artifact-store.mjs'
import { MAX_WRITE_FILE_BYTES } from './file-tools.mjs'
import { classifyPathAccess, safePath, sameProjectRoot } from './path-guards.mjs'
import { parseStagedArtifactNote } from './staged-artifact-note.mjs'
import { mergeThreeWayLines } from './three-way-line-merge.mjs'
import { matchLineEndings } from './line-endings.mjs'
import { writeFileAtomic } from './file-tools-path-utils.mjs'
import { renameWithRetryAsync } from './rename-with-retry.mjs'
import { assertUtf8TextBytes, isUtf8TextBytes } from '../utils/text-file-bytes.mjs'

const applyQueues = new Map()

async function statIfExists(absPath = '') {
  try {
    return await fs.stat(absPath)
  } catch (error) {
    const code = String(error?.code || '')
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw error
  }
}

// A staged revision is text, so applying it over bytes that are not UTF-8 text is refused. A staged
// delete may still remove such a file; its previous content is then unknown (null), not lossy text.
async function readTextIfSmall(absPath = '', displayPath = '', { forDelete = false } = {}) {
  const stat = await statIfExists(absPath)
  if (!stat) return { stat: null, content: null }
  if (stat.isDirectory()) {
    throw new Error(`"${displayPath || absPath}" is a directory, not a file.`)
  }
  if (stat.size > 1_048_576) return { stat, content: null }
  const raw = await fs.readFile(absPath)
  if (forDelete) return { stat, content: isUtf8TextBytes(raw) ? raw.toString('utf8') : null }
  assertUtf8TextBytes(raw, displayPath || absPath, 'Applying the staged revision')
  return { stat, content: raw.toString('utf8') }
}

// Two names that differ only in letter case, for one file. Where case matters and both names are on
// disk, they are two files and the move is an ordinary one.
// Two spellings of one file, as where case is ignored (Windows, macOS): the paths differ only in
// case, a folder's included, and the file system opens one file for both. A hard link under another
// name is two names, and a disk reporting inode 0 cannot tell, so neither counts.
async function isCaseOnlyRename(sourceAbs = '', targetAbs = '') {
  if (sourceAbs === targetAbs || sourceAbs.toLowerCase() !== targetAbs.toLowerCase()) return false
  const [source, target] = await Promise.all([sourceAbs, targetAbs].map((file) => fs.stat(file, { bigint: true }).catch(() => null)))
  return Boolean(source && target && source.ino !== 0n && source.dev === target.dev && source.ino === target.ino)
}

// The names a project path has on disk, folder by folder, whatever case it was asked for in.
async function namesOnDisk(projectRoot = '', relPath = '') {
  const names = []
  let folder = projectRoot
  for (const wanted of relPath.split(/[\\/]/)) {
    const entries = await fs.readdir(folder).catch(() => [])
    const name = entries.find((entry) => entry === wanted)
      || entries.find((entry) => entry.toLowerCase() === wanted.toLowerCase()) || wanted
    names.push(name)
    folder = path.join(folder, name)
  }
  return names
}

const sameRelPath = (a = '', b = '') => a.replace(/\\/g, '/') === b.replace(/\\/g, '/')

// Where case is ignored, renaming a file leaves its folders' names as they were. A folder takes the new
// spelling only when all it holds, down to the file, is this file: each folder on the way holds one entry.
// One with other files, at any depth, or one in use, keeps its name, and the path returned is the one on disk.
async function alignFolderCase(projectRoot = '', targetPath = '') {
  const wanted = targetPath.split(/[\\/]/)
  const onDisk = await namesOnDisk(projectRoot, targetPath)
  const folders = wanted.length - 1
  const sole = []
  let below = true
  for (let index = folders - 1; index >= 0; index -= 1) {
    const entries = await fs.readdir(path.join(projectRoot, ...onDisk.slice(0, index + 1))).catch(() => [])
    below = below && entries.length === 1
    sole[index] = below
  }
  for (let index = 0; index < folders; index += 1) {
    if (!sole[index] || onDisk[index] === wanted[index]) continue
    const parent = path.join(projectRoot, ...onDisk.slice(0, index))
    const renamed = await fs.rename(path.join(parent, onDisk[index]), path.join(parent, wanted[index])).then(() => true, () => false)
    if (renamed) onDisk[index] = wanted[index]
  }
  return onDisk.join('/')
}

function describeStagedAuthor(stagedMeta = {}) {
  const role = String(stagedMeta?.role || '').trim()
  return role ? `the ${role} agent` : 'the agent'
}

function staleRevisionError(revisionId, targetPath, stagedMeta, detail) {
  const error = new Error(
    `Not applied: ${targetPath} changed after ${describeStagedAuthor(stagedMeta)} staged revision ${revisionId}, `
    + `and ${detail} Nothing was written. Read the current file and make the remaining change yourself, `
    + 'or leave this revision unapplied.',
  )
  error.code = 'artifact_revision_stale'
  return error
}

/**
 * A staged agent revision holds the agent's whole file. When the file changed on disk after the agent
 * started (another accepted revision, or an edit), writing it as-is would silently undo that change.
 */
function resolveStagedContent({ revision, revisionId, targetPath, stagedMeta, currentContent, nextContent }) {
  if (revision.staged_base_content === null || revision.staged_base_content === undefined) {
    return { content: matchLineEndings(currentContent, nextContent), merged: false }
  }
  const base = String(revision.staged_base_content)
  const current = currentContent ?? ''
  if (current === base || current === nextContent) {
    return { content: matchLineEndings(current, nextContent), merged: false }
  }
  const merge = mergeThreeWayLines({ base, ours: current, theirs: nextContent })
  if (merge.ok) return { content: merge.content, merged: true }
  if (merge.reason === 'too_large') {
    throw staleRevisionError(revisionId, targetPath, stagedMeta, 'the file is too large to combine the two versions automatically.')
  }
  const ranges = merge.conflicts.slice(0, 5)
    .map(({ startLine, endLine }) => (startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`))
    .join(', ')
  throw staleRevisionError(
    revisionId,
    targetPath,
    stagedMeta,
    `both changed the same lines (current file lines ${ranges}).`,
  )
}

export function resolveArtifactRevisionApplyContext(projectRoot, { revision_id } = {}) {
  const revisionId = String(revision_id ?? '').trim()
  if (!revisionId) {
    throw new Error('Missing required field: revision_id')
  }

  const revision = getRevision(revisionId)
  if (!revision) {
    throw new Error(`Artifact revision not found: ${revisionId}`)
  }

  const revisionProject = String(revision.project || '')
  if (!sameProjectRoot(projectRoot, revisionProject)) {
    throw new Error('Artifact revision does not belong to the active project root.')
  }

  const revisionFilePath = String(revision.file_path || '').trim()
  if (!revisionFilePath) {
    throw new Error(`Artifact revision "${revisionId}" has no file path.`)
  }

  const stagedMeta = parseStagedArtifactNote(revision.note)
  const operationType = String(stagedMeta?.operationType || '').trim().toLowerCase()
  const targetPath = String(stagedMeta?.targetPath || revisionFilePath).trim() || revisionFilePath
  const sourcePath = String(stagedMeta?.originalPath || revisionFilePath).trim() || revisionFilePath
  const targetAbs = safePath(projectRoot, targetPath)
  const sourceAbs = safePath(projectRoot, sourcePath)

  return { revision, revisionId, stagedMeta, operationType, targetPath, sourcePath, targetAbs, sourceAbs }
}

export async function previewArtifactRevisionApply(projectRoot, input = {}) {
  const context = resolveArtifactRevisionApplyContext(projectRoot, input)
  const { revision, revisionId, stagedMeta, operationType, targetPath, sourcePath, targetAbs, sourceAbs } = context

  const nextContent = String(revision.content ?? '')
  const bytes = Buffer.byteLength(nextContent, 'utf8')
  if (bytes > MAX_WRITE_FILE_BYTES) {
    throw new Error(`Refusing oversized artifact apply payload (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${targetPath}`)
  }

  if (operationType === 'delete_file') {
    const { stat, content: prevContent } = await readTextIfSmall(targetAbs, targetPath, { forDelete: true })
    if (stat && revision.staged_base_content != null && prevContent !== String(revision.staged_base_content)) {
      throw staleRevisionError(revisionId, targetPath, stagedMeta, 'deleting it now would discard those changes.')
    }
    return { ...context, prevContent, content: '', merged: false, alreadyApplied: !stat }
  }

  if (operationType === 'move_file' && await isCaseOnlyRename(sourceAbs, targetAbs)) {
    const source = await readTextIfSmall(sourceAbs, sourcePath)
    if (!source.stat) throw staleRevisionError(revisionId, sourcePath, stagedMeta, 'the source no longer exists.')
    const content = matchLineEndings(source.content, nextContent)
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_FILE_BYTES) {
      throw new Error(`Refusing oversized artifact apply payload (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${targetPath}`)
    }
    // Where case is ignored both names open the same file; the name on disk says which one it has.
    const renamed = sameRelPath((await namesOnDisk(projectRoot, targetPath)).join('/'), targetPath)
    if (renamed && source.content === content) return { ...context, prevContent: source.content, content, merged: false, alreadyApplied: true, caseOnly: true }
    if (revision.staged_base_content != null && source.content !== String(revision.staged_base_content)) {
      throw staleRevisionError(revisionId, sourcePath, stagedMeta, 'moving it now would discard those changes.')
    }
    return { ...context, prevContent: source.content, content, merged: false, alreadyApplied: false, caseOnly: true }
  }

  if (operationType === 'move_file' && sourcePath !== targetPath) {
    const source = await readTextIfSmall(sourceAbs, sourcePath)
    const target = await readTextIfSmall(targetAbs, targetPath)
    const content = matchLineEndings(source.content ?? target.content, nextContent)
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_FILE_BYTES) {
      throw new Error(`Refusing oversized artifact apply payload (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${targetPath}`)
    }
    if (!source.stat) {
      if (target.content === content) return { ...context, prevContent: target.content, content, merged: false, alreadyApplied: true }
      throw staleRevisionError(revisionId, sourcePath, stagedMeta, 'the source no longer exists.')
    }
    const sourceMatchesBase = revision.staged_base_content == null || source.content === String(revision.staged_base_content)
    if (target.stat) {
      // An earlier attempt created the destination and stopped before removing the source: finish that move.
      if (target.content === content && sourceMatchesBase) {
        return { ...context, prevContent: source.content, content, merged: false, alreadyApplied: false, resumeMove: true }
      }
      throw staleRevisionError(revisionId, targetPath, stagedMeta, 'the move destination already exists.')
    }
    if (!sourceMatchesBase) {
      throw staleRevisionError(revisionId, sourcePath, stagedMeta, 'moving it now would discard those changes.')
    }
    return { ...context, prevContent: source.content, content, merged: false, alreadyApplied: false }
  }

  const { stat: targetStat, content: prevContent } = await readTextIfSmall(targetAbs, targetPath)
  if (targetStat && prevContent === null && revision.staged_base_content != null) {
    throw staleRevisionError(revisionId, targetPath, stagedMeta, 'the file is too large to combine the two versions automatically.')
  }
  const expectsCreation = operationType === 'create_file' || stagedMeta?.baseFileExists === false
  if (expectsCreation && targetStat && prevContent !== matchLineEndings(prevContent, nextContent)) {
    throw staleRevisionError(revisionId, targetPath, stagedMeta, 'creating it now would overwrite a file created since then.')
  }
  const expectsExisting = stagedMeta?.baseFileExists === true || operationType === 'update_file'
    || (revision.staged_base_content != null && String(revision.staged_base_content) !== '')
  if (!targetStat && expectsExisting && !expectsCreation) {
    throw staleRevisionError(revisionId, targetPath, stagedMeta, 'the file no longer exists.')
  }
  const resolved = resolveStagedContent({ revision, revisionId, targetPath, stagedMeta, currentContent: prevContent, nextContent })
  const writtenBytes = Buffer.byteLength(resolved.content, 'utf8')
  if (writtenBytes > MAX_WRITE_FILE_BYTES) {
    throw new Error(`Refusing oversized artifact apply payload (> ${Math.round(MAX_WRITE_FILE_BYTES / 1024)} KB): ${targetPath}`)
  }
  return { ...context, prevContent, fileExistsBeforeApply: Boolean(targetStat), content: resolved.content,
    merged: resolved.merged, alreadyApplied: prevContent === resolved.content }
}

// Counted from what is actually on disk before and after, not from the agent's own base.
function lineCounts(before, after) {
  const delta = countLineDelta(before ?? '', after ?? '')
  return { addedLines: Number(delta?.addedLines || 0), removedLines: Number(delta?.removedLines || 0) }
}

export async function applyArtifactRevision(projectRoot, input = {}, options = {}) {
  // Applying revisions may arrive from different threads. Serialize the read/merge/write
  // in a project so concurrent accepted changes (including moves) use the latest disk state.
  const realRoot = classifyPathAccess(projectRoot, '.').realProjectRoot
  const key = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot
  const previous = applyQueues.get(key) || Promise.resolve()
  const origin = { threadId: String(options?.threadId || '').trim(), turnId: String(options?.turnId || '').trim() }
  const pending = previous.catch(() => undefined).then(() => applyQueuedArtifactRevision(projectRoot, input, origin))
  applyQueues.set(key, pending)
  try {
    return await pending
  } finally {
    if (applyQueues.get(key) === pending) applyQueues.delete(key)
  }
}

async function applyQueuedArtifactRevision(projectRoot, { revision_id, reason = '' } = {}, origin = {}) {
  const prepared = await previewArtifactRevisionApply(projectRoot, { revision_id })
  const { revision, revisionId, operationType, targetPath, sourcePath, targetAbs, sourceAbs, prevContent } = prepared
  const nextContent = prepared.content
  const bytes = Buffer.byteLength(nextContent, 'utf8')
  const noteReason = String(reason ?? '').trim()

  if (operationType === 'delete_file') {
    if (!prepared.alreadyApplied) await fs.unlink(safePath(projectRoot, targetPath))
    const record = recordWrite({
      ...origin,
      project: projectRoot,
      filePath: targetPath,
      newContent: '',
      prevContent,
      source: 'ai_write',
      note: noteReason
        ? `Applied staged delete ${revisionId}: ${noteReason.slice(0, 200)}`
        : `Applied staged delete ${revisionId}.`,
    })
    return {
      message: `Artifact revision applied to disk: deleted ${targetPath}`,
      prevContent,
      filePath: targetPath,
      appliedRevisionId: revisionId,
      appliedFromRev: Number(revision.rev || 0) || 0,
      newRevId: String(record?.newRevId || ''),
      prevRevId: String(record?.prevRevId || ''),
      newRev: Number(record?.rev || 0) || 0,
      contentBytes: 0,
      ...lineCounts(prevContent, ''),
      changeType: 'deleted',
      renamedFrom: '',
      auxiliaryPaths: [],
    }
  }

  if (operationType === 'move_file' && sourcePath !== targetPath) {
    if (!prepared.alreadyApplied) {
      await fs.mkdir(path.dirname(targetAbs), { recursive: true })
      safePath(projectRoot, targetPath)
      safePath(projectRoot, sourcePath)
      if (prepared.caseOnly) {
        // One file under both names where case is ignored: rename it, never write then remove.
        await renameWithRetryAsync(fs, sourceAbs, targetAbs)
        await fs.writeFile(targetAbs, nextContent, 'utf8')
      } else {
        if (!prepared.resumeMove) await fs.writeFile(targetAbs, nextContent, { encoding: 'utf8', flag: 'wx' })
        try {
          await fs.unlink(sourceAbs)
        } catch (error) {
          // Do not leave both copies behind: take back the destination this attempt created.
          if (!prepared.resumeMove) await fs.unlink(targetAbs).catch(() => {})
          throw error
        }
      }
    }
    const pathOnDisk = await alignFolderCase(projectRoot, targetPath)
    // History follows the file to where it is; a move that left it at its old spelling removes nothing.
    const stayed = sameRelPath(pathOnDisk, sourcePath)
    const createdRecord = recordWrite({
      ...origin,
      project: projectRoot,
      filePath: pathOnDisk,
      newContent: nextContent,
      // A file that stayed where it was existed before: its record is a change, not a creation.
      prevContent: prepared.alreadyApplied ? nextContent : (stayed ? prevContent : ''),
      source: 'ai_write',
      note: noteReason
        ? `Applied staged move ${revisionId}: ${noteReason.slice(0, 200)}`
        : `Applied staged move ${revisionId}.`,
    })
    if (!stayed) recordWrite({
      ...origin,
      project: projectRoot,
      filePath: sourcePath,
      newContent: '',
      prevContent: prepared.alreadyApplied ? '' : prevContent,
      source: 'ai_write',
      note: `Moved to ${pathOnDisk} via staged revision ${revisionId}.`,
    })
    return {
      message: sameRelPath(pathOnDisk, targetPath)
        ? `Artifact revision applied to disk: moved ${sourcePath} -> ${targetPath}`
        : `Artifact revision applied to disk, but its folder kept its letter case because it holds other files or is in use: the file is at ${pathOnDisk}, not ${targetPath}`,
      prevContent,
      filePath: pathOnDisk,
      appliedRevisionId: revisionId,
      appliedFromRev: Number(revision.rev || 0) || 0,
      newRevId: String(createdRecord?.newRevId || ''),
      prevRevId: String(createdRecord?.prevRevId || ''),
      newRev: Number(createdRecord?.rev || 0) || 0,
      contentBytes: bytes,
      ...lineCounts(prevContent, nextContent),
      changeType: 'renamed',
      renamedFrom: sourcePath,
      auxiliaryPaths: [sourcePath],
    }
  }

  if (!prepared.alreadyApplied) {
    await fs.mkdir(path.dirname(targetAbs), { recursive: true })
    safePath(projectRoot, targetPath)
    // Replacing an existing file goes through a sibling temp file, so an interrupted write keeps the old bytes.
    if (prevContent === null) await fs.writeFile(targetAbs, nextContent, { encoding: 'utf8', flag: 'wx' })
    else await writeFileAtomic(fs, targetAbs, nextContent)
  }

  const record = recordWrite({
    ...origin,
    project: projectRoot,
    filePath: targetPath,
    newContent: nextContent,
    prevContent: prepared.fileExistsBeforeApply === false ? '' : prevContent,
    prevExists: prepared.fileExistsBeforeApply,
    source: 'ai_write',
    note: noteReason
      ? `Applied staged revision ${revisionId}: ${noteReason.slice(0, 200)}`
      : `Applied staged revision ${revisionId}.`,
  })

  return {
    message: prepared.merged
      ? `Artifact revision applied to disk: ${targetPath} (combined with changes made to it after the agent started)`
      : `Artifact revision applied to disk: ${targetPath}`,
    prevContent,
    filePath: targetPath,
    appliedRevisionId: revisionId,
    appliedFromRev: Number(revision.rev || 0) || 0,
    newRevId: String(record?.newRevId || ''),
    prevRevId: String(record?.prevRevId || ''),
    newRev: Number(record?.rev || 0) || 0,
    contentBytes: bytes,
    ...lineCounts(prevContent, nextContent),
    mergedWithCurrent: prepared.merged,
    changeType: operationType === 'create_file'
      ? 'created'
      : operationType === 'update_file' || operationType === 'write_file'
        ? 'modified'
        : 'applied',
    renamedFrom: '',
    auxiliaryPaths: [],
  }
}
