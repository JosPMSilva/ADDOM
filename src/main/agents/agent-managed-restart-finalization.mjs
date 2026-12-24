import { createAgentRunRepository } from './agent-run-repository.mjs'
import { CAPTURE_INTERRUPTED_WARNING, completeManagedAttemptWithFinalMessage } from './agent-managed-final-message.mjs'

const TERMINAL = new Set(['completed', 'failed', 'cancelled'])

function isLocalManagedSnapshot(snapshot) {
  return snapshot?.providerCapabilities?.evidence?.sourceClass === 'addom_managed_runtime'
    && snapshot.providerCapabilities.evidence.confidence === 'verified'
    && snapshot.nodeCapabilities.mode === 'managed_hierarchy'
    && snapshot.nodeCapabilities.resumableChildren === false
    && snapshot.runCapabilities.resume === false
}

// The provider finished but the process died before its final message: the recorded result
// completes the attempt, never a provider rerun. Its workspace stays for a later capture.
function completeFromRecordedResults({ db, graph, attemptIds, runService, eventStore, draft, conversationRepository }) {
  if (!eventStore || !draft) return attemptIds
  const rows = db.prepare(`SELECT attempt_id, kind, payload_json FROM agent_events WHERE run_id = ?
    AND kind IN ('agent_provider_result_recorded', 'agent_final_message')`).all(graph.run.id)
  const finished = new Set(rows.filter(row => row.kind === 'agent_final_message').map(row => row.attempt_id))
  const recorded = new Map(rows.filter(row => row.kind === 'agent_provider_result_recorded' && !finished.has(row.attempt_id))
    .map(row => [row.attempt_id, JSON.parse(row.payload_json)]))
  return attemptIds.filter((attemptId) => {
    const payload = recorded.get(attemptId)
    const attempt = graph.attempts.find(row => row.id === attemptId)
    const node = graph.nodes.find(row => row.id === attempt?.nodeId)
    if (!payload || !node) return true
    const workspaceId = db.prepare('SELECT id FROM agent_workspaces WHERE attempt_id = ?').get(attemptId)?.id || null
    completeManagedAttemptWithFinalMessage({
      correlation: attempt.providerCorrelationKey, conversationRepository, draft, entry: { runId: graph.run.id, attemptId },
      eventStore, messageBroker: { returnChildFinal: () => null }, node, runService, syncRunCounts: () => {},
      result: { ...payload, status: 'completed', artifacts: [], artifactWarning: CAPTURE_INTERRUPTED_WARNING,
        artifactCaptureFailed: true, artifactWorkspaceId: workspaceId,
        summary: `${payload.summary || ''}\n\n${CAPTURE_INTERRUPTED_WARNING}`.trim() },
    })
    return false
  })
}

// Only ADDOM's non-resumable executions are ours to close without provider reconciliation.
export function finalizeInterruptedManagedRuns({ db, registry, runService, conversationLifecycle, eventStore, draft, conversationRepository }) {
  const repository = createAgentRunRepository(db)
  const rows = db.prepare(`SELECT id FROM agent_runs
    WHERE status NOT IN ('completed', 'failed', 'cancelled') ORDER BY created_at, id`).all()
  return db.transaction(() => rows.flatMap(({ id }) => {
    const graph = repository.getRunGraph(id)
    if (registry.list({ runId: id }).length > 0
      || graph.run.reconciliationStatus !== 'matched'
      || graph.nodes.length === 0
      || !graph.nodes.every(node => isLocalManagedSnapshot(node.providerCapabilitySnapshot))
      || !graph.attempts.every(attempt => attempt.reconciliationState === 'matched'
        && isLocalManagedSnapshot(attempt.providerCapabilitySnapshot))) return []
    const open = graph.attempts.filter(attempt => !TERMINAL.has(attempt.status)).map(attempt => attempt.id)
    const attemptIds = completeFromRecordedResults({ db, graph, attemptIds: open, runService, eventStore, draft, conversationRepository })
    runService.cancelAttempts(attemptIds, { scope: 'run', runId: id, reason: 'application_restart' })
    conversationLifecycle.cancelMany(attemptIds)
    return [{ runId: id, attemptIds }]
  }))()
}
