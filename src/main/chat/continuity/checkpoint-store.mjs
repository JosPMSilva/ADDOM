// One row per compaction; a thread's newest checkpoint row is its head. The row holds the checkpoint as JSON:
// summary sections, their rendering, the event it covers through and the last event of the kept tail.
export const CHECKPOINT_FORMAT = 4

export function checkpointStoreError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

export function headCheckpointId(db, threadId) {
  return db.prepare('SELECT id FROM continuity_checkpoints WHERE thread_id=? ORDER BY rowid DESC LIMIT 1').get(threadId)?.id || null
}

// The through-event of the thread's head, or 0 before its first compaction.
export const SQL_HEAD_THROUGH_EVENT = `COALESCE((SELECT through_event_id FROM continuity_checkpoints
  WHERE thread_id=? ORDER BY rowid DESC LIMIT 1),0)`

export function readStoredCheckpoint(db, threadId, id) {
  const row = db.prepare('SELECT checkpoint_json FROM continuity_checkpoints WHERE id=? AND thread_id=?').get(id, threadId)
  if (!row) throw checkpointStoreError('context_checkpoint_missing', 'Context checkpoint not found in this thread')
  let checkpoint = null
  try { checkpoint = JSON.parse(row.checkpoint_json) } catch { checkpoint = null }
  if (!checkpoint || checkpoint.id !== id || checkpoint.threadId !== threadId) {
    throw checkpointStoreError('continuity_storage_corrupt', 'Context checkpoint row cannot be read')
  }
  if (checkpoint.checkpointFormat !== CHECKPOINT_FORMAT) throw checkpointStoreError('context_checkpoint_format_unknown', 'Context checkpoint format is unknown')
  return checkpoint
}

export function writeStoredCheckpoint(db, checkpoint) {
  db.prepare('INSERT INTO continuity_checkpoints (id, thread_id, through_event_id, checkpoint_json, created_at) VALUES (?,?,?,?,?)')
    .run(checkpoint.id, checkpoint.threadId, checkpoint.throughEventId, JSON.stringify(checkpoint), checkpoint.createdAt)
}
