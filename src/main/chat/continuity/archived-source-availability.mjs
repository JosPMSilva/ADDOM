import fs from 'node:fs'
import path from 'node:path'
import { getDb } from '../../memory/db.mjs'
import { getAttachmentCacheRoot } from '../../attachments/attachment-cache.mjs'
import { sourceArchivePointers } from './archived-source-pointers.mjs'

export function attachmentArchiveGap(pointer, threadId, db = getDb()) {
  const row = db.prepare('SELECT thread_id,relative_path,size_bytes,sha256 FROM chat_attachments WHERE id=?').get(pointer.attachmentId)
  if (!row) return 'attachment_not_found'
  if (row.thread_id !== threadId) return 'source_not_in_thread'
  try {
    const root = fs.realpathSync(getAttachmentCacheRoot())
    const absolute = fs.realpathSync(path.resolve(root, row.relative_path))
    const relative = path.relative(root, absolute)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return 'attachment_path_changed'
    const stat = fs.statSync(absolute)
    if (!stat.isFile() || stat.size !== row.size_bytes) return 'attachment_changed'
    if (pointer.contentHash && pointer.contentHash !== row.sha256) return 'attachment_checksum_mismatch'
  } catch { return 'attachment_missing' }
  return null
}
export function archiveAvailabilityGaps(source, db = getDb()) {
  return sourceArchivePointers(source).filter(p => p.attachmentId).flatMap(pointer => {
    const reason = attachmentArchiveGap(pointer, source.threadId, db)
    return reason ? [{ eventId: source.eventId, code: 'source_archive_bytes_unavailable', sourceId: pointer.sourceId, reason }] : []
  })
}
