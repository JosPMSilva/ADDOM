import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { getDb } from '../memory/db.mjs'
import { getAttachmentCacheRoot } from '../attachments/attachment-cache.mjs'
import { listCachedAttachmentsForThread } from '../attachments/attachment-cache-records.mjs'
import { classifyPathAccess, safePath, sameProjectRoot } from './path-guards.mjs'
import { ensureNoSymlinkSegments, validatePathShape, validateWritablePath } from './file-tools-path-utils.mjs'
import { isGitMetadataPath } from './git-metadata-paths.mjs'
import { SHOWABLE_FILE_MAX_BYTES } from './show-file-tool.mjs'
import { isUtf8TextBytes } from '../utils/text-file-bytes.mjs'
import { saveFileBytesAtomically } from '../ipc-handlers/file-atomic-save.mjs'
import { imageHasAlpha } from '../attachments/image-alpha.mjs'

// A replacement keeps the old bytes until the new ones are fully written; a new file is created exclusively.
export async function writeAttachmentBytes(destination, bytes, overwrite, options = {}) {
  try {
    if (overwrite) await saveFileBytesAtomically(destination, bytes, options)
    else await fs.writeFile(destination, bytes, { flag: 'wx' })
  } catch (error) {
    if (error.code === 'EEXIST') error.message = 'Destination already exists (EEXIST). Choose another path or pass overwrite=true.'
    throw error
  }
}

const MAX_LISTED_ATTACHMENTS = 8

// On the OpenAI account route the runtime owns the turn's history, so an image made in
// this turn reaches the model with its file name (exec-<id>.png) but no attachment ID.
// A unique file name, with or without its extension, names the attachment too.
function findAttachment(attachments, reference) {
  const wanted = String(reference || '').trim()
  if (!wanted) return null
  const byId = attachments.find((item) => item.attachmentId === wanted)
  if (byId) return byId
  const named = attachments.filter((item) => item.fileName === wanted
    || (path.extname(item.fileName) && path.basename(item.fileName, path.extname(item.fileName)) === wanted))
  return named.length === 1 ? named[0] : null
}

// A miss lists the newest savable attachments, so the model can retry without guessing.
function describeSavable(attachments) {
  const savable = attachments.filter((item) => path.extname(item.fileName)).slice(-MAX_LISTED_ATTACHMENTS).reverse()
  return savable.length > 0
    ? ` Newest attachments: ${savable.map((item) => `${item.fileName} (attachment_id=${item.attachmentId})`).join('; ')}.`
    : ''
}

// Export only a cached attachment owned by the active thread. The caller never chooses a
// source host path; replacing a project file requires an explicit overwrite argument.
export async function saveAttachment(projectRoot, input, options = {}) {
  const threadId = String(options.threadId || '').trim()
  if (!threadId) throw new Error('save_attachment requires the current thread.')
  const scope = getDb().prepare(`SELECT t.project_id, p.path FROM chat_threads t
    JOIN workspace_projects p ON p.id = t.project_id WHERE t.id = ? AND t.archived = 0`).get(threadId)
  if (!scope || !sameProjectRoot(scope.path, projectRoot)) throw new Error('Attachment is not available in this thread project.')
  const target = String(input.path || '').trim()
  validatePathShape(target)
  validateWritablePath(target)
  const destination = safePath(projectRoot, target)
  if (isGitMetadataPath(projectRoot, classifyPathAccess(projectRoot, target))) throw new Error('save_attachment cannot write Git metadata.')
  const relativePath = path.relative(path.resolve(projectRoot), destination)
  await ensureNoSymlinkSegments(fs, projectRoot, relativePath, 'save attachment')
  const listed = await listCachedAttachmentsForThread({ projectId: scope.project_id, threadId })
  const attachment = findAttachment(listed.attachments, input.attachment_id)
  if (!attachment) {
    // The listing drops a file whose bytes no longer match its record; say so instead of "not available".
    const failed = listed.errors.find((item) => item.attachmentId === input.attachment_id)
    if (failed?.error === 'attachment_integrity_mismatch') throw new Error('The cached attachment failed its integrity check; nothing was saved.')
    throw new Error(`Attachment is not available in this thread.${describeSavable(listed.attachments)}`)
  }
  const extension = (value) => path.extname(value).toLowerCase().replace('.jpeg', '.jpg')
  if (!extension(target) || extension(target) !== extension(attachment.fileName)) {
    throw new Error('Keep the attachment file extension when choosing the destination.')
  }
  if (attachment.sizeBytes > SHOWABLE_FILE_MAX_BYTES) throw new Error('Attachment exceeds the 20 MB export limit.')
  const cacheRoot = getAttachmentCacheRoot()
  const sourcePath = safePath(cacheRoot, attachment.absolutePath)
  await ensureNoSymlinkSegments(fs, cacheRoot, path.relative(cacheRoot, sourcePath), 'read attachment')
  const stat = await fs.stat(sourcePath)
  if (!stat.isFile() || stat.size !== attachment.sizeBytes) throw new Error('The cached attachment failed its integrity check; nothing was saved.')
  const bytes = await fs.readFile(sourcePath)
  if (bytes.length !== attachment.sizeBytes || crypto.createHash('sha256').update(bytes).digest('hex') !== attachment.sha256) {
    throw new Error('The cached attachment failed its integrity check; nothing was saved.')
  }
  const generated = getDb().prepare(`SELECT a.value FROM continuity_event_sources s,
    json_each(s.source_json,'$.meta.generatedArtifacts') a
    WHERE s.thread_id=? AND json_extract(a.value,'$.attachmentId')=? ORDER BY s.event_id DESC LIMIT 1`).get(threadId, attachment.attachmentId)
  const prompt = generated ? JSON.parse(generated.value).prompt : null
  // Said here because the account runtime's own image result reaches the model before any ADDOM note.
  const opaqueNote = imageHasAlpha(bytes, attachment.mediaType) === false
    ? ' The image is opaque (no alpha channel), so it has no transparent background.' : ''
  options.signal?.throwIfAborted()
  await fs.mkdir(path.dirname(destination), { recursive: true })
  await ensureNoSymlinkSegments(fs, projectRoot, relativePath, 'save attachment')
  const existing = input.overwrite === true ? await fs.stat(destination).catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  }) : null
  const existed = !!existing
  // Keep a replaced text file for rollback, as delete_file does. Binary files
  // have no text revision, which the result states.
  const prevBytes = existing?.isFile() && existing.size <= 1_048_576 ? await fs.readFile(destination) : null
  const prevContent = prevBytes && isUtf8TextBytes(prevBytes) ? prevBytes.toString('utf8') : null
  await writeAttachmentBytes(destination, bytes, input.overwrite === true)

  return {
    message: `Attachment saved: ${relativePath.replaceAll('\\', '/')} (${bytes.length} bytes). Source attachment: ${attachment.attachmentId} (${attachment.fileName}).${prompt ? ` Prompt used: ${JSON.stringify(prompt)}.` : ''}${opaqueNote} The cached original is unchanged.${existed && prevContent == null ? ' The replaced file was binary or over 1 MB, so no rollback copy was kept.' : ''}`,
    prevContent,
    attachmentSave: { filePath: relativePath.replaceAll('\\', '/'), contentBytes: bytes.length,
      changeType: existed ? 'modified' : 'created', source: 'save_attachment', addedLines: null, removedLines: null,
      sourceAttachmentId: attachment.attachmentId, sourceFileName: attachment.fileName, ...(prompt ? { prompt } : {}) },
  }
}
