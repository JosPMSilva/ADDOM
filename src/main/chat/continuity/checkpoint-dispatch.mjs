import { checkpointRestore } from './recorded-context-compaction.mjs'
import { contextCompactionFailure } from './compaction-failure.mjs'

// Selecting existing context is independent of permission to buy another summary.
export function selectCheckpointDispatch(history, options = {}) {
  const restored = checkpointRestore(history, options)
  if (['failed', 'blocked'].includes(restored.status)) throw contextCompactionFailure(restored)
  const compactionDue = restored.status === 'needs_compaction'
  // Oversized, verified context is input for reduction, never a dispatch approval.
  // Keep the checkpoint boundary instead of silently replaying covered originals.
  const messages = restored.messages || (compactionDue ? restored.candidateMessages : null)
  if (messages?.length && restored.selectionStatus === 'rebased') {
    const last = messages.at(-1)
    messages[messages.length - 1] = { ...last, addomHistory: { ...last.addomHistory,
      checkpointSelection: { status: 'rebased', checkpointId: restored.checkpointId, throughEventId: restored.throughEventId } } }
  }
  return { history: messages || history, compactionDue,
    selection: { status: compactionDue ? 'needs_reduction' : restored.selectionStatus || 'unavailable',
      ...(restored.reason ? { reason: restored.reason } : {}),
      ...(restored.checkpointId ? { checkpointId: restored.checkpointId, throughEventId: restored.throughEventId } : {}),
      ...(restored.executionContextDiagnostics?.droppedUnownedNotes > 0 ? { executionContextDiagnostics: restored.executionContextDiagnostics } : {}),
      ...(restored.contextPlacement ? { contextPlacement: restored.contextPlacement } : {}),
      ...(restored.envelopeHash ? { envelopeHash: restored.envelopeHash } : {}) } }
}
