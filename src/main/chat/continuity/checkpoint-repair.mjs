import { getDb } from '../../memory/db.mjs'
import { assembleOriginalContext } from './source-context-reassembly.mjs'
import { contextCompactionFailure, assertCompactionSucceeded } from './compaction-failure.mjs'
import { INVALID_CHECKPOINT_REASONS } from './checkpoint-integrity-reasons.mjs'
import { headCheckpointId } from './checkpoint-store.mjs'

// A head checkpoint that cannot be read is never sent. ADDOM re-summarizes the
// saved conversation at once and replaces that head. Any other failure, or a
// failed rebuild, is the turn's error.
export async function recoverInvalidCheckpoint(history, error, options, rebuild) {
  if (!INVALID_CHECKPOINT_REASONS.has(error?.contextCompaction?.reason)) throw error
  const { threadId, activeTurnId, contextBudget, activeToolDefinitions = {} } = options
  const db = options.db || getDb()
  const checkpointId = headCheckpointId(db, threadId)
  if (!checkpointId) throw error
  let original
  try {
    original = assembleOriginalContext({ threadId, db, assembly: { budget: contextBudget, tools: activeToolDefinitions,
      sentToolMediaHistory: history.filter(row => row.role === 'tool'
        && Array.isArray(row.content) && row.content.some(part => part.output?.type === 'content')),
      systemMessages: history.filter(row => ['system', 'developer'].includes(row.role) && !row.addomContext),
      currentMessages: history.filter(row => row.role === 'user' && row.addomHistory?.turnId === activeTurnId) } })
  } catch (readError) {
    if (readError?.contextCompaction) throw readError
    throw contextCompactionFailure({ status: 'blocked', reason: 'saved_sources_unverified' })
  }
  const rows = original?.messages || original?.candidateMessages
  if (!['ready', 'needs_compaction'].includes(original?.status) || !rows) {
    throw contextCompactionFailure({ status: 'blocked', reason: original?.reason || 'saved_sources_unverified', gaps: original?.gaps || [] })
  }
  const result = await rebuild(rows, { rebuildCheckpointId: checkpointId, force: true })
  assertCompactionSucceeded(result)
  if (!result.checkpointCommitted) throw contextCompactionFailure({ status: 'blocked', reason: 'checkpoint_rebuild_no_progress' })
  return result
}
