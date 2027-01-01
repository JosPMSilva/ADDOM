/**
 * IPC handlers for human-initiated file operations in the Editor panel.
 *
 * These are not subject to the AI tool approval gate because the human is the actor.
 */

import * as electron from 'electron'
import fs from 'fs'
import { createHash } from 'node:crypto'
import path from 'path'
import { handleVersioned, sendVersioned } from '../ipc/ipc-versioning.mjs'
import { recordManualEditSave } from '../memory/artifact-store.mjs'
import { listProjectPaths } from '../workspace/workspace-store.mjs'
import { isRegisteredProjectPath } from '../workspace/registered-project.mjs'
import { listProjectTree } from './file-tree-listing.mjs'
import { isPlainTextAttachment } from '../../common/attachments/plain-text-attachment-policy.mjs'
import { findProjectFiles, searchProjectText, mutateProjectEntry } from './file-project-browser.mjs'
import { suggestProjectReferences } from './project-reference-suggestions.mjs'
import { suggestProjectSymbols } from './project-symbol-suggestions.mjs'
import { readFileLines } from './file-line-excerpt.mjs'
import {
  classifyTextFileBuffer,
  decodeTextFileBuffer,
  encodeTextFileContent,
} from './file-text-codec.mjs'
import { embedMockupFiles } from '../chat/mockup-images.mjs'
import { MAX_MOCKUP_DOCUMENT_CHARS } from '../../common/chat/mockup-spec.mjs'
import { NOT_TEXT_FILE_CODE } from '../utils/text-file-bytes.mjs'
import { saveFileBytesAtomically } from './file-atomic-save.mjs'
import { resolveFileMutationTarget, withFileMutationLocks } from '../tools/file-revision-context.mjs'

const { ipcMain } = electron

const EXTERNAL_DOCUMENT_EXTENSIONS = new Set([
  '.txt', '.log', '.csv', '.tsv', '.json', '.jsonl', '.md', '.markdown', '.yaml', '.yml', '.toml',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.pdf',
  '.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.mp3', '.m4a', '.wav', '.ogg', '.flac',
])

function safePath(projectRoot, filePath) {
  const abs = path.resolve(projectRoot, filePath)
  const rel = path.relative(projectRoot, abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw Object.assign(new Error(`Path "${filePath}" escapes the project root.`), { code: 'file_outside_project' })
  }

  const realProjectRoot = fs.realpathSync(projectRoot)
  let existingAncestor = abs
  const missingSegments = []
  while (!fs.existsSync(existingAncestor)) {
    const parent = path.dirname(existingAncestor)
    if (parent === existingAncestor) break
    missingSegments.unshift(path.basename(existingAncestor))
    existingAncestor = parent
  }
  const resolvedThroughLinks = path.resolve(fs.realpathSync(existingAncestor), ...missingSegments)
  const realRel = path.relative(realProjectRoot, resolvedThroughLinks)
  if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
    throw Object.assign(new Error(`Path "${filePath}" escapes the project root through a symbolic link.`), { code: 'file_link_outside_project' })
  }
  return abs
}

function normalizeProjectFilePath(filePath = '') {
  return String(filePath || '').trim().replace(/\\/g, '/')
}

function diskRevision(raw) {
  return raw === null ? 'missing' : 'sha256:' + createHash('sha256').update(raw).digest('hex')
}

function readDiskBytes(absPath) {
  try { return fs.readFileSync(absPath) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

function emitEditorSaveEvents(sender, project, filePath) {
  if (!sender || sender.isDestroyed?.()) return
  const normalizedFilePath = normalizeProjectFilePath(filePath)
  sendVersioned(sender, 'artifacts:updated', {
    filePath: normalizedFilePath || null,
    projectPath: path.resolve(project),
  })
  sendVersioned(sender, 'file:tree-changed', {
    projectPath: path.resolve(project),
    filePath: normalizedFilePath,
    eventType: 'change',
    changedAt: Date.now(),
    source: 'editor-save',
  })
}

export function registerFileHandlers({
  ipcMain: ipcMainImpl = ipcMain,
  listProjectsImpl = listProjectPaths,
  openPathImpl = (filePath) => electron.shell.openPath(filePath),
  showItemInFolderImpl = (filePath) => electron.shell.showItemInFolder(filePath),
} = {}) {
  handleVersioned(ipcMainImpl, 'file:readAttachment', async (_event, { project, filePath, lines }) => {
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
    try {
      const absolute = safePath(project, filePath)
      const stat = await fs.promises.stat(absolute)
      if (!stat.isFile()) return { ok: false, error: 'not_a_file' }
      if (stat.size > 20 * 1024 * 1024) return { ok: false, error: 'attachment_too_large' }
      const bytes = await fs.promises.readFile(absolute)
      if (bytes.length > 20 * 1024 * 1024) return { ok: false, error: 'attachment_too_large' }
      if (lines) return readFileLines(bytes, filePath, lines)
      const extension = path.extname(absolute).toLowerCase()
      const mediaType = ({ '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.js': 'text/javascript', '.mjs': 'text/javascript' })[extension]
        || (isPlainTextAttachment({ fileName: absolute }) ? 'text/plain' : 'application/octet-stream')
      return { ok: true, base64: bytes.toString('base64'), mediaType }
    } catch (error) { return { ok: false, error: error.message } }
  })
  handleVersioned(ipcMainImpl, 'file:openExternal', async (_event, { project, filePath }) => {
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
    try {
      const absolute = safePath(project, filePath)
      if (!fs.statSync(absolute).isFile()) return { ok: false, error: 'not_a_file' }
      const target = fs.realpathSync(absolute)
      if (![absolute, target].every((file) => EXTERNAL_DOCUMENT_EXTENSIONS.has(path.extname(file).toLowerCase()))) {
        return { ok: false, error: 'document_type_required' }
      }
      const error = await openPathImpl(target)
      return error ? { ok: false, error: String(error) } : { ok: true }
    } catch (error) { return { ok: false, error: error.message } }
  })
  // Shows a project file or folder selected in the system file manager.
  handleVersioned(ipcMainImpl, 'file:revealEntry', (_event, { project, filePath } = {}) => {
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
    try {
      if (!normalizeProjectFilePath(filePath)) return { ok: false, error: 'path_required' }
      const absolute = safePath(project, filePath)
      if (!fs.existsSync(absolute)) return { ok: false, error: 'file_not_found' }
      showItemInFolderImpl(absolute)
      return { ok: true }
    } catch (error) { return { ok: false, error: error.message } }
  })
  for (const [channel, search] of [['file:findProjectFiles', findProjectFiles], ['file:searchProjectText', searchProjectText], ['file:suggestReferences', suggestProjectReferences],
    ['file:suggestSymbols', suggestProjectSymbols]]) {
    handleVersioned(ipcMainImpl, channel, async (_event, { project, query = '', filesOnly = false } = {}) => {
      if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
      try {
        return await search(project, query, safePath, { filesOnly: filesOnly === true })
      } catch (error) {
        return { ok: false, error: error.message }
      }
    })
  }

  handleVersioned(ipcMainImpl, 'file:mutateEntry', (event, { project, action, filePath, newPath } = {}) => {
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
    try {
      const change = mutateProjectEntry(project, { action, filePath, newPath }, safePath)
      if (event?.sender && !event.sender.isDestroyed?.()) {
        sendVersioned(event.sender, 'file:tree-changed', {
          projectPath: path.resolve(project), ...change, changedAt: Date.now(), source: 'editor-mutation',
        })
      }
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error.message }
    }
  })

  handleVersioned(ipcMainImpl, 'file:listTree', async (_event, { project }) => {
    if (!project) return []
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return []
    if (!fs.existsSync(project)) return []
    return listProjectTree(project)
  })

  // Loads one level of a folder the tree left collapsed (dependency/build output or past the node budget).
  handleVersioned(ipcMainImpl, 'file:listDirectory', async (_event, { project, dirPath }) => {
    if (!project || !dirPath) return []
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return []
    if (normalizeProjectFilePath(dirPath).split('/').includes('.git')) return []
    let absDir
    try {
      absDir = safePath(project, dirPath)
    } catch {
      return []
    }
    if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return []
    return listProjectTree(project, { relDir: normalizeProjectFilePath(dirPath), levels: 1 })
  })

  // A chat mockup names images of its project; it gets them inside its own text.
  handleVersioned(ipcMainImpl, 'file:embedMockupFiles', async (_event, { project, html, threadId }) => {
    if (typeof html !== 'string' || html.length > MAX_MOCKUP_DOCUMENT_CHARS) return { ok: false, error: 'mockup_too_large' }
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }
    return { ok: true, html: await embedMockupFiles(html, project, { threadId: String(threadId || '') }) }
  })

  handleVersioned(ipcMainImpl, 'file:readFile', (_event, { project, filePath }) => {
    if (!project || !filePath) return { ok: false, error: 'Missing fields.' }
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }

    let abs
    try {
      abs = safePath(project, filePath)
    } catch (error) {
      return { ok: false, reason: error.code || '', error: error.message }
    }

    if (!fs.existsSync(abs)) return { ok: false, reason: 'file_not_found', error: 'File not found.' }
    const stat = fs.statSync(abs)
    if (stat.isDirectory()) return { ok: false, error: 'Path is a directory.' }
    if (stat.size > 2_097_152) return { ok: false, reason: 'file_too_large', sizeBytes: stat.size, error: 'File too large to open (> 2 MB).' }

    try {
      const raw = fs.readFileSync(abs)
      const decoded = classifyTextFileBuffer(raw)
      // Lossy text would replace bytes on the next save; the renderer shows a read-only notice instead.
      if (!decoded.ok) return { ok: false, reason: NOT_TEXT_FILE_CODE, sizeBytes: raw.length, error: 'File is binary or not valid UTF-8 text.' }
      return {
        ok: true,
        content: decoded.content,
        encoding: decoded.encoding,
        diskRevision: diskRevision(raw),
      }
    } catch (error) {
      return { ok: false, error: error.message }
    }
  })

  handleVersioned(ipcMainImpl, 'file:saveFile', async (event, { project, filePath, content, encoding, expectedDiskRevision }) => {
    if (!project || !filePath || content == null) return { ok: false, error: 'Missing fields.' }
    if (!isRegisteredProjectPath(project, listProjectsImpl)) return { ok: false, error: 'project_not_registered' }

    let abs
    try {
      abs = safePath(project, filePath)
    } catch (error) {
      return { ok: false, reason: error.code || '', error: error.message }
    }

    try {
      // Use the same canonical target lock as model file tools, including symlink aliases.
      const lockTarget = resolveFileMutationTarget(abs)
      return await withFileMutationLocks([lockTarget], async () => {
        safePath(project, filePath)
        const checkTarget = () => {
          if (resolveFileMutationTarget(abs) !== lockTarget) throw Object.assign(
            new Error('The file changed on disk. Your edits were preserved.'),
            { code: 'external_file_changed', diskRevision: diskRevision(readDiskBytes(abs)) },
          )
        }
        checkTarget()
        const previousBytes = readDiskBytes(abs)
        const currentRevision = diskRevision(previousBytes)
        if (typeof expectedDiskRevision !== 'string' || !expectedDiskRevision) return { ok: false, reason: 'missing_disk_revision', error: 'Reload the file before saving.' }
        if (expectedDiskRevision !== currentRevision) return { ok: false, reason: 'external_file_changed', error: 'The file changed on disk. Your edits were preserved.', diskRevision: currentRevision }
        if (previousBytes !== null && !classifyTextFileBuffer(previousBytes).ok) {
          return { ok: false, reason: NOT_TEXT_FILE_CODE, error: 'The file on disk is binary or not valid UTF-8 text, so it was not overwritten. Your edits were preserved.' }
        }
        const prevContent = previousBytes === null ? null : decodeTextFileBuffer(previousBytes).content
        const nextContent = String(content ?? '')
        const encodedBytes = encodeTextFileContent(nextContent, encoding)
        // Same text in a newly chosen encoding still has to reach the disk.
        const unchanged = prevContent !== null && prevContent === nextContent && (!encoding || encodedBytes.equals(previousBytes))
        const nextBytes = unchanged ? previousBytes : encodedBytes
        if (!unchanged) await saveFileBytesAtomically(abs, nextBytes, { beforeCommit() {
          safePath(project, filePath)
          checkTarget()
          const latestRevision = diskRevision(readDiskBytes(abs))
          if (latestRevision !== expectedDiskRevision) throw Object.assign(
            new Error('The file changed on disk. Your edits were preserved.'),
            { code: 'external_file_changed', diskRevision: latestRevision },
          )
        } })
        const artifactRecord = recordManualEditSave({
          project,
          filePath,
          newContent: nextContent,
          prevContent,
        })
        if (artifactRecord.recorded) {
          emitEditorSaveEvents(event?.sender, project, filePath)
        }
        return {
          ok: true,
          source: 'manual_edit',
          diskRevision: diskRevision(nextBytes),
          prevRevId: String(artifactRecord?.prevRevId || ''),
          newRevId: String(artifactRecord?.newRevId || ''),
          rev: Number(artifactRecord?.rev || 0) || 0,
          unchanged: unchanged && artifactRecord?.skippedReason === 'unchanged',
          artifactRecorded: artifactRecord?.recorded === true,
        }
      })
    } catch (error) {
      let latestRevision = error.diskRevision
      if (error.code === 'external_file_changed' && !latestRevision) {
        try {
          safePath(project, filePath)
          latestRevision = diskRevision(readDiskBytes(abs))
        } catch { /* a removed or inaccessible target can still be reloaded from the conflict dialog */ }
      }
      return { ok: false, error: error.message, ...(error.code === 'external_file_changed'
        ? { reason: error.code, diskRevision: latestRevision } : {}) }
    }
  })
}
