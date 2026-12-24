import { createAgentResourceGovernor } from './agent-resource-governor.mjs'
import { recordAgentRuntimeDiagnostic } from './agent-runtime-diagnostics.mjs'
import { getSettings } from '../settings.mjs'
import { createLocalModelSchedulerGate } from './local-model-scheduler-gate.mjs'
import { AGENT_POLICY_HARD_CEILINGS } from '../../common/agents/agent-policy-profile.mjs'
import { delegationLevelsDepth } from './agent-managed-run-lifecycle.mjs'
import { readTurnHelperSpendUsd } from './agent-turn-spend.mjs'

const LIVE_STATUSES = Object.freeze(['leased'])

function parseJson(value, fallback) {
  try {
    return JSON.parse(String(value || ''))
  } catch {
    return fallback
  }
}

function mapEntry(row) {
  if (!row) return null
  return {
    attemptId: row.attempt_id,
    runId: row.run_id,
    nodeId: row.node_id,
    parentNodeId: row.parent_node_id,
    projectId: row.project_id,
    threadId: row.thread_id,
    providerId: row.provider_id,
    status: row.status,
    depth: Number(row.depth),
    enqueueOrder: Number(row.enqueue_order),
    eligibleAt: Number(row.eligible_at),
    leaseExpiresAt: row.lease_expires_at === null ? null : Number(row.lease_expires_at),
    heartbeatAt: row.heartbeat_at === null ? null : Number(row.heartbeat_at),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function rotateAfter(values, previous) {
  if (values.length < 2 || !previous) return values
  const index = values.indexOf(previous)
  if (index < 0) return values
  return [...values.slice(index + 1), ...values.slice(0, index + 1)]
}

function fairCandidateOrder(rows, state) {
  const projects = [...new Set(rows.map((row) => row.project_id))]
  const projectOrder = rotateAfter(projects, state.last_project_id)
  const lastRunByProject = parseJson(state.last_run_by_project_json, {})
  const ordered = []
  for (const projectId of projectOrder) {
    const projectRows = rows.filter((row) => row.project_id === projectId)
    const runs = [...new Set(projectRows.map((row) => row.run_id))]
    const runOrder = rotateAfter(runs, lastRunByProject[projectId])
    for (const runId of runOrder) {
      ordered.push(...projectRows.filter((row) => row.run_id === runId))
    }
  }
  return ordered
}

function placeholders(values) {
  return values.map(() => '?').join(', ')
}

export function createAgentScheduler(
  db,
  {
    governor = createAgentResourceGovernor(),
    diagnostics = null,
    now = Date.now,
    leaseDurationMs = 30_000,
    warn = console.warn,
    getLocalModelLimits = () => getSettings().agentSettings.localModels,
  } = {},
) {
  const localGate = createLocalModelSchedulerGate({ db, getLimits: getLocalModelLimits, now })
  const insertEntry = db.prepare(`
    INSERT INTO agent_scheduler_entries (
      attempt_id, run_id, node_id, parent_node_id, project_id, thread_id,
      provider_id, status, depth, enqueue_order, eligible_at, lease_expires_at,
      heartbeat_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, NULL, NULL, ?, ?)
  `)

  function list() {
    return db.prepare(`
      SELECT * FROM agent_scheduler_entries ORDER BY enqueue_order ASC
    `).all().map(mapEntry)
  }

  function get(attemptId) {
    return mapEntry(db.prepare(`
      SELECT * FROM agent_scheduler_entries WHERE attempt_id = ?
    `).get(attemptId))
  }

  function runContract(runId) {
    return parseJson(db.prepare(`SELECT contract_json FROM agent_runs WHERE id = ?`).get(runId)?.contract_json, {})
  }

  // The snapshot is taken when the run starts. A step the user approves later
  // lives on the authority owner's grant, so its extra levels raise the depth
  // cap here, for the owner and for a continuation, but only for a ledger
  // admission and never past a provider's depth hint or the hard ceiling.
  function limitsForRun(runId, ledgerAdmission = false) {
    const contract = runContract(runId)
    if (!contract?.budgetSnapshot) throw new TypeError(`Agent run ${runId} has no budget snapshot`)
    const owner = contract.authorityOwnerRunId && contract.authorityOwnerRunId !== runId ? runContract(contract.authorityOwnerRunId) : contract
    const delegation = owner?.delegationPolicy || contract.delegationPolicy
    if (!delegation || !ledgerAdmission) return contract.budgetSnapshot
    const hints = (contract.providerCapabilitySnapshots || []).map(row => row.nodeCapabilities?.maxDepthHint)
      .filter(value => Number.isSafeInteger(value) && value >= 0)
    const maxDepth = Math.min(AGENT_POLICY_HARD_CEILINGS.maxDepth, ...hints,
      Math.max(Number(contract.budgetSnapshot.maxDepth) || 0, delegationLevelsDepth(delegation)))
    return maxDepth === contract.budgetSnapshot.maxDepth ? contract.budgetSnapshot : { ...contract.budgetSnapshot, maxDepth }
  }

  function nextEnqueueOrder() {
    return Number(db.prepare(`
      SELECT COALESCE(MAX(enqueue_order), 0) + 1 AS next_order
      FROM agent_scheduler_entries
    `).get().next_order)
  }

  function admissionSnapshot(entry, currentTime) {
    const run = db.prepare(`
      SELECT root_node_id, created_at FROM agent_runs WHERE id = ?
    `).get(entry.runId)
    const graph = db.prepare(`
      SELECT
        SUM(CASE WHEN id != ? AND id != ? THEN 1 ELSE 0 END) AS descendant_count,
        SUM(CASE WHEN parent_node_id IS ? AND id != ? THEN 1 ELSE 0 END) AS parent_child_count
      FROM agent_nodes
      WHERE run_id = ?
    `).get(
      run?.root_node_id,
      entry.nodeId,
      entry.parentNodeId,
      entry.nodeId,
      entry.runId,
    )
    const row = db.prepare(`
      SELECT
        SUM(CASE WHEN status IN ('queued', 'paused') THEN 1 ELSE 0 END) AS queued_count,
        SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent_spawn_count
      FROM agent_scheduler_entries
      WHERE run_id = ?
    `).get(
      currentTime - 60_000,
      entry.runId,
    )
    const attempts = db.prepare(`
      SELECT COUNT(*) AS attempt_count FROM agent_attempts WHERE node_id = ?
    `).get(entry.nodeId)
    return {
      descendantCount: Number(graph.descendant_count || 0),
      parentChildCount: Number(graph.parent_child_count || 0),
      parentIsRoot: String(entry.parentNodeId || '') === String(run?.root_node_id || ''),
      queuedCount: Number(row.queued_count || 0),
      recentSpawnCount: Number(row.recent_spawn_count || 0),
      nodeAttemptCount: Number(attempts.attempt_count || 0),
      // The turn's measured helper spend: the same sum a running helper checks.
      spentCostUsd: readTurnHelperSpendUsd(db, entry.runId),
      runCreatedAt: Number(run?.created_at || currentTime) + localGate.waitedMs(entry.runId),
    }
  }

  function evaluateAdmission(entry, currentTime = now(), ledgerAdmission = false) {
    const limits = limitsForRun(entry.runId, ledgerAdmission)
    return governor.evaluateAdmission({
      entry,
      // Only the server's successful participant admission may replace the profile's
      // lifetime fan-out. Execution concurrency and absolute ceilings still apply.
      limits: ledgerAdmission ? { ...limits, maxFanOut: AGENT_POLICY_HARD_CEILINGS.maxFanOut } : limits,
      snapshot: admissionSnapshot(entry, currentTime),
      now: currentTime,
    })
  }

  function insertAdmitted(entry, currentTime) {
    insertEntry.run(
      entry.attemptId,
      entry.runId,
      entry.nodeId,
      entry.parentNodeId,
      entry.projectId,
      entry.threadId,
      entry.providerId,
      entry.depth,
      nextEnqueueOrder(),
      Math.max(currentTime, entry.createdAt),
      entry.createdAt,
      currentTime,
    )
  }

  function enqueue(entry) {
    const currentTime = now()
    const admission = evaluateAdmission(entry, currentTime)
    if (!admission.admitted) {
      recordAgentRuntimeDiagnostic(diagnostics, {
        kind: 'admission_rejection',
        runId: entry.runId,
        nodeId: entry.nodeId,
        attemptId: entry.attemptId,
        providerClass: 'managed_hierarchy',
        outcome: 'rejected',
        attributes: { reason_code: String(admission.reason || 'unknown').toLowerCase() },
      }, warn)
      return admission
    }
    insertAdmitted(entry, currentTime)
    return { admitted: true, reason: null }
  }

  const enqueueWithOwnershipTransaction = db.transaction((entry, createOwnership, ledgerAdmission) => {
    const currentTime = now()
    const admission = evaluateAdmission(entry, currentTime, ledgerAdmission)
    if (!admission.admitted) return admission
    createOwnership()
    insertAdmitted(entry, currentTime)
    return { admitted: true, reason: null }
  })

  function enqueueWithOwnership(entry, createOwnership, ledgerAdmission = false) {
    if (typeof createOwnership !== 'function') {
      throw new TypeError('enqueueWithOwnership requires an ownership callback')
    }
    const result = enqueueWithOwnershipTransaction(entry, createOwnership, ledgerAdmission)
    if (!result.admitted) {
      recordAgentRuntimeDiagnostic(diagnostics, {
        kind: 'admission_rejection',
        runId: entry.runId,
        nodeId: entry.nodeId,
        attemptId: entry.attemptId,
        providerClass: 'managed_hierarchy',
        outcome: 'rejected',
        attributes: { reason_code: String(result.reason || 'unknown').toLowerCase() },
      }, warn)
    }
    return result
  }

  function executionSnapshot(entry) {
    const row = db.prepare(`
      SELECT
        SUM(CASE WHEN status IN (${placeholders(LIVE_STATUSES)}) THEN 1 ELSE 0 END) AS global_live,
        SUM(CASE WHEN status IN (${placeholders(LIVE_STATUSES)}) AND provider_id = ? THEN 1 ELSE 0 END) AS provider_live,
        SUM(CASE WHEN status IN (${placeholders(LIVE_STATUSES)}) AND project_id = ? THEN 1 ELSE 0 END) AS project_live,
        SUM(CASE WHEN status IN (${placeholders(LIVE_STATUSES)}) AND thread_id = ? THEN 1 ELSE 0 END) AS thread_live,
        SUM(CASE WHEN status IN (${placeholders(LIVE_STATUSES)}) AND run_id = ? THEN 1 ELSE 0 END) AS run_live,
        SUM(CASE WHEN status IN (${placeholders(LIVE_STATUSES)}) AND run_id = ? AND parent_node_id IS ? THEN 1 ELSE 0 END) AS parent_live
      FROM agent_scheduler_entries
    `).get(
      ...LIVE_STATUSES,
      ...LIVE_STATUSES,
      entry.providerId,
      ...LIVE_STATUSES,
      entry.projectId,
      ...LIVE_STATUSES,
      entry.threadId,
      ...LIVE_STATUSES,
      entry.runId,
      ...LIVE_STATUSES,
      entry.runId,
      entry.parentNodeId,
    )
    return {
      globalLiveCount: Number(row.global_live || 0),
      providerLiveCount: Number(row.provider_live || 0),
      projectLiveCount: Number(row.project_live || 0),
      threadLiveCount: Number(row.thread_live || 0),
      runLiveCount: Number(row.run_live || 0),
      parentLiveCount: Number(row.parent_live || 0),
    }
  }

  const claim = db.transaction(() => {
    const currentTime = now()
    const state = db.prepare(`SELECT * FROM agent_scheduler_state WHERE id = 1`).get()
    if (Number(state.paused) === 1) return null
    const rows = db.prepare(`
      SELECT * FROM agent_scheduler_entries
      WHERE status = 'queued' AND eligible_at <= ?
      ORDER BY enqueue_order ASC
    `).all(currentTime)
    const evaluateLocal = localGate.createPass()
    for (const row of fairCandidateOrder(rows, state)) {
      const entry = mapEntry(row)
      const grant = governor.evaluateExecution({
        entry,
        limits: limitsForRun(entry.runId),
        snapshot: executionSnapshot(entry),
      })
      if (!grant.granted) continue
      if (!evaluateLocal(entry).granted) continue

      db.prepare(`
        UPDATE agent_scheduler_entries
        SET status = 'leased', lease_expires_at = ?, heartbeat_at = ?, updated_at = ?
        WHERE attempt_id = ? AND status = 'queued'
      `).run(currentTime + leaseDurationMs, currentTime, currentTime, entry.attemptId)
      localGate.syncClocks()
      const lastRunByProject = parseJson(state.last_run_by_project_json, {})
      lastRunByProject[entry.projectId] = entry.runId
      db.prepare(`
        UPDATE agent_scheduler_state
        SET last_project_id = ?, last_run_by_project_json = ?, updated_at = ?
        WHERE id = 1
      `).run(entry.projectId, JSON.stringify(lastRunByProject), currentTime)
      return mapEntry(db.prepare(`
        SELECT * FROM agent_scheduler_entries WHERE attempt_id = ?
      `).get(entry.attemptId))
    }
    localGate.syncClocks()
    return null
  })

  function claimNext() {
    const entry = claim()
    if (entry) {
      recordAgentRuntimeDiagnostic(diagnostics, {
        kind: 'queue_latency',
        runId: entry.runId,
        nodeId: entry.nodeId,
        attemptId: entry.attemptId,
        providerClass: 'managed_hierarchy',
        durationMs: Math.max(0, Number(entry.updatedAt || 0) - Number(entry.createdAt || 0)),
        outcome: 'leased',
      }, warn)
    }
    return entry
  }

  function complete(attemptId) {
    const removed = db.prepare(`DELETE FROM agent_scheduler_entries WHERE attempt_id = ?`).run(attemptId).changes > 0
    localGate.remove(attemptId)
    return removed
  }

  function removeAttempts(attemptIds) {
    if (!Array.isArray(attemptIds) || attemptIds.length === 0) return 0
    const removed = db.prepare(`
      DELETE FROM agent_scheduler_entries
      WHERE attempt_id IN (${placeholders(attemptIds)})
    `).run(...attemptIds).changes
    for (const attemptId of attemptIds) localGate.remove(attemptId)
    return removed
  }

  function heartbeat(attemptId) {
    const currentTime = now()
    return db.prepare(`
      UPDATE agent_scheduler_entries
      SET lease_expires_at = ?, heartbeat_at = ?, updated_at = ?
      WHERE attempt_id = ? AND status = 'leased'
    `).run(currentTime + leaseDurationMs, currentTime, currentTime, attemptId).changes > 0
  }

  function listExpiredLeases() {
    return db.prepare(`
      SELECT * FROM agent_scheduler_entries
      WHERE status = 'leased' AND lease_expires_at <= ?
      ORDER BY lease_expires_at ASC, enqueue_order ASC
    `).all(now()).map(mapEntry)
  }

  function isPaused() {
    return Number(db.prepare(`
      SELECT paused FROM agent_scheduler_state WHERE id = 1
    `).get()?.paused || 0) === 1
  }

  function setPaused(paused) {
    const currentTime = now()
    db.prepare(`
      UPDATE agent_scheduler_state SET paused = ?, updated_at = ? WHERE id = 1
    `).run(paused ? 1 : 0, currentTime)
    return paused
  }

  function pauseQueue() {
    return setPaused(true)
  }

  function resumeQueue() {
    return setPaused(false)
  }

  const suspend = db.transaction((parentAttemptId, childEntry) => {
    const parent = db.prepare(`
      SELECT * FROM agent_scheduler_entries WHERE attempt_id = ?
    `).get(parentAttemptId)
    if (!parent || parent.status !== 'leased') {
      throw new TypeError(`Parent attempt ${parentAttemptId} does not hold an execution lease`)
    }
    const currentTime = now()
    const admission = evaluateAdmission(childEntry, currentTime)
    if (!admission.admitted) return admission
    insertAdmitted(childEntry, currentTime)
    db.prepare(`
      UPDATE agent_scheduler_entries
      SET status = 'waiting', lease_expires_at = NULL, heartbeat_at = NULL, updated_at = ?
      WHERE attempt_id = ?
    `).run(currentTime, parentAttemptId)
    return { admitted: true, reason: null }
  })

  function suspendForDescendant(parentAttemptId, childEntry) {
    return suspend(parentAttemptId, childEntry)
  }

  function suspendAttempt(attemptId) {
    const currentTime = now()
    return db.prepare(`
      UPDATE agent_scheduler_entries
      SET status = 'waiting', lease_expires_at = NULL, heartbeat_at = NULL, updated_at = ?
      WHERE attempt_id = ? AND status = 'leased'
    `).run(currentTime, attemptId).changes > 0
  }

  function resumeWaiting(attemptId) {
    const currentTime = now()
    return db.prepare(`
      UPDATE agent_scheduler_entries
      SET status = 'queued', enqueue_order = ?, eligible_at = ?,
          lease_expires_at = NULL, heartbeat_at = NULL, updated_at = ?
      WHERE attempt_id = ? AND status = 'waiting'
    `).run(nextEnqueueOrder(), currentTime, currentTime, attemptId).changes > 0
  }

  return Object.freeze({
    hasLocalWait: localGate.hasWait,
    takeLocalWaitChanges: localGate.takeChanges,
    claimNext,
    complete,
    enqueue,
    enqueueWithOwnership,
    get,
    heartbeat,
    isPaused,
    list,
    listExpiredLeases,
    pauseQueue,
    removeAttempts,
    resumeQueue,
    resumeWaiting,
    suspendAttempt,
    suspendForDescendant,
  })
}
