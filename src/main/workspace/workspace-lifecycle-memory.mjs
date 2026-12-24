export function markThreadRecoveryProvenanceDeleted(db, {
  threadId = '',
  threadTitle = '',
  deletedAt = Date.now(),
} = {}) {
  const normalizedThreadId = String(threadId || '').trim()
  if (!normalizedThreadId) throw new Error('threadId is required.')
  const normalizedTitle = String(threadTitle || '').trim()
  const timestamp = Math.max(1, Number(deletedAt) || Date.now())

  const artifactResult = db.prepare(`
    UPDATE artifacts
    SET origin_thread_title = ?,
        origin_thread_state = 'deleted',
        origin_thread_deleted_at = ?
    WHERE origin_thread_id = ?
  `).run(normalizedTitle, timestamp, normalizedThreadId)

  return {
    deletedAt: timestamp,
    preservedArtifacts: Number(artifactResult.changes || 0),
    threadId: normalizedThreadId,
    threadTitle: normalizedTitle,
  }
}
