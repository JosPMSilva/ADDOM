import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { getDb } from '../../memory/db.mjs'
import { stageAttachmentFromBytes, readCachedAttachmentBase64 } from '../../attachments/attachment-cache.mjs'
import { getContextRecord, loadContextSource } from './context-records.mjs'
import { sourceArchivePointers } from './archived-source-pointers.mjs'
import { ensureNoSymlinkSegments } from '../../tools/file-tools-path-utils.mjs'
import { MAX_TEXT_INSPECTION_BYTES } from '../../tools/file-revision-context.mjs'
import { attachmentArchiveGap } from './archived-source-availability.mjs'
import { contextOwner } from './context-owner-store.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const gap = (sourceId, reason) => ({ status: 'gap', code: 'source_archive_bytes_unavailable', sourceId, reason,
  message: 'The recorded source bytes are unavailable. Do not rerun the historical action to recreate them.' })
export async function archiveToolCapture({ projectRoot, threadId, turnId, raw } = {}) {
  const media = raw?.toolResultMedia
  if (!threadId || media?.type !== 'image' || !media.data) return []
  const scope = getDb().prepare('SELECT t.project_id,p.path FROM chat_threads t JOIN workspace_projects p ON p.id=t.project_id WHERE t.id=?').get(threadId)
  const normalize = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)
  if (!scope || normalize(scope.path) !== normalize(projectRoot)) return []
  const staged = await stageAttachmentFromBytes({ projectId: scope.project_id, threadId, turnId,
    kind: 'image', mediaType: media.mediaType, fileName: raw.fileName || 'tool-capture', bytes: Buffer.from(media.data, 'base64') })
  if (!staged.ok) return [{ version: 1, type: 'evidence_gap', payload: { code: 'source_archive_bytes_unavailable', reason: staged.error } }]
  const d = staged.descriptor
  return [{ version: 1, type: 'source_archive', payload: { kind: 'image', sourceId: `attachment:${d.attachmentId}`,
    attachmentId: d.attachmentId, mediaType: d.mediaType, description: raw.fileName || 'Recorded tool capture', originTurn: turnId || '',
    sizeBytes: d.sizeBytes, contentHash: d.contentHash } }]
}

// Identity/range only: never execute a tool or fetch a current page while reopening.
export async function reopenContextSource({ threadId, sourceId, resultId = '', start = 0, end = start + 12000, metadataOnly = false, db = getDb() } = {}) {
  if (typeof sourceId !== 'string' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
    || start < 0 || end < start || end - start > 64000) throw new TypeError('Invalid archived source identity/range')
  const scope = contextOwner(threadId, db)
  if (!scope) return gap(sourceId, 'source_not_in_thread')
  if (sourceId.startsWith('attachment:')) {
    const id = sourceId.slice('attachment:'.length)
    const row = db.prepare('SELECT thread_id,sha256,turn_id,kind,file_name,size_bytes,media_type FROM chat_attachments WHERE id=?').get(id)
    if (!row) return gap(sourceId, 'attachment_not_found')
    if (row.thread_id !== threadId) return gap(sourceId, 'source_not_in_thread')
    if (metadataOnly) {
      const reason = attachmentArchiveGap({ attachmentId: id, contentHash: row.sha256 }, threadId, db)
      return reason ? gap(sourceId, reason) : { status: 'ready', kind: row.kind === 'image' ? 'image' : 'document', sourceId,
        originTurn: row.turn_id, description: row.file_name, sizeBytes: row.size_bytes, mediaType: row.media_type,
        contentHash: row.sha256, provenance: 'archived_attachment_metadata', verification: 'metadata_and_file_stat' }
    }
    const bytes = await readCachedAttachmentBase64(id, { threadId, projectId: scope.project_id })
    if (!bytes.ok) return gap(sourceId, bytes.error === 'attachment_integrity_mismatch' ? 'attachment_checksum_mismatch' : bytes.error)
    if (hash(Buffer.from(bytes.base64, 'base64')) !== row.sha256) return gap(sourceId, 'attachment_checksum_mismatch')
    return { status: 'ready', kind: bytes.kind === 'image' ? 'image' : 'document', sourceId, originTurn: row.turn_id,
      description: bytes.fileName, contentHash: row.sha256, sizeBytes: bytes.sizeBytes, mediaType: bytes.mediaType,
      data: bytes.base64, attachmentId: id, provenance: 'archived_attachment_bytes' }
  }
  let source, record
  try {
    source = loadContextSource({ threadId, sourceId, db })
    record = getContextRecord({ threadId, sourceId, resultId, start, end, representation: 'tool_output', db })
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) throw error
    if (error.code === 'result_id_required') return { status: 'result_id_required', sourceId, message: error.message }
    if (error.code === 'context_record_not_found') return { status: 'not_found', sourceId,
      message: 'No recorded source has this id in this conversation. To find a source_id, call search_conversation with words from what you need.' }
    return gap(sourceId, error.code === 'original_tool_output_unavailable' ? 'original_tool_output_unavailable' : 'source_not_available')
  }
  const pointer = sourceArchivePointers(source).find(p => p.sourceId === record.sourceId)
  const result = { ...record, status: 'ready', kind: pointer?.kind || (source.kind === 'tool_result' ? 'tool_result' : 'recorded_event'),
    contentHash: pointer?.contentHash || source.meta?.originalToolResult?.hash || null }
  if (pointer?.kind === 'web_page' || source.meta?.toolName === 'fetch_page') Object.assign(result, {
    untrusted: true, url: pointer?.url || source.meta?.toolInput?.url || '', fetchedAt: pointer?.fetchedAt ?? source.createdAt,
  })
  if (pointer?.kind === 'project_file') {
    result.path = pointer.path
    try {
      // A current hash is only a drift check. Never return the current file body.
      const absolute = path.resolve(scope.path, pointer.path), relative = path.relative(scope.path, absolute)
      if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('File is outside the recorded project')
      await ensureNoSymlinkSegments(fs, scope.path, relative, 'read')
      result.changedSinceRead = await fileChangedSinceRead(absolute, pointer)
      result.currentState = result.changedSinceRead ? 'changed_since_read' : 'unchanged'
    } catch { result.changedSinceRead = null; result.currentState = 'unavailable_or_path_changed' }
  }
  return result
}

// Recorded reads are bounded (full read_file <= 1 MiB; ranged read_file <= MAX_TEXT_INSPECTION_BYTES).
// A file can grow after stat, so never hand readFile an unbounded current file.
async function fileChangedSinceRead(absolute, pointer) {
  const size = pointer.sizeBytes
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_TEXT_INSPECTION_BYTES) throw new Error('Recorded file size unavailable')
  const handle = await fs.open(absolute, 'r')
  try {
    const before = await handle.stat()
    if (!before.isFile() || before.size !== size) return true
    const digest = createHash('sha256'), buffer = Buffer.alloc(Math.min(64 * 1024, size))
    let position = 0
    while (position < size) {
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - position), position)
      if (!bytesRead) return true
      digest.update(buffer.subarray(0, bytesRead)); position += bytesRead
    }
    const after = await handle.stat()
    return after.size !== size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs
      || digest.digest('hex') !== pointer.contentHash
  } finally { await handle.close() }
}
