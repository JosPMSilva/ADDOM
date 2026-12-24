import { buildRaisedDelegationPolicy } from '../../common/agents/delegation-step-raise.mjs'

// Revisions where the user explicitly denied a raise. Bounded: a key only matters while
// its run is live, and the oldest go first.
const MAX_DECLINED_KEYS = 256

// One displayed step, one shared decision per owner run/revision. This map
// holds only pending decisions; the durable ledger remains the sole authority.
export function createManagedSpawnApproval({ repository, runAuthority, runSpawnApprovers, waitForApproval }) {
  const pending = new Map()
  const declined = new Set()
  function rememberDecline(key) {
    declined.add(key)
    if (declined.size > MAX_DECLINED_KEYS) declined.delete(declined.values().next().value)
  }
  function active(owner, signal) {
    const graph = repository.getRunGraph(owner.runId)
    return !signal?.aborted && ['running', 'waiting'].includes(graph?.run.status)
      && graph.nodes.some(row => row.id === owner.nodeId && ['running', 'waiting'].includes(row.status))
      && graph.attempts.some(row => row.id === owner.attemptId && row.nodeId === owner.nodeId
        && ['running', 'waiting'].includes(row.status))
  }
  const requestRaise = async function ({ owner, refusal, agentRole }) {
    const entry = runSpawnApprovers.get(owner.runId)
    if (refusal?.reason !== 'total_limit' || !entry) return false
    const signals = [entry.signal, owner.abortSignal].filter(Boolean)
    const signal = AbortSignal.any(signals)
    if (!active(owner, signal)) return false
    const current = runAuthority.getForRun({ runId: owner.runId })
    const nextPolicy = buildRaisedDelegationPolicy(current.delegationPolicy, refusal.reason)
    if (!nextPolicy) return false
    const key = `${current.ownerRunId}:${current.authorityRevision}`
    // The user already answered this step: the refusal stands without a second card.
    if (declined.has(key)) return false
    // A step within the user's own subagent setting needs no card (the setting is
    // the no-ask ceiling, as for the start of a delegation).
    if (entry.approve.withinSetting?.(nextPolicy) === true) {
      runAuthority.updateDelegationPolicy({ runId: owner.runId, delegationPolicy: nextPolicy })
      return true
    }
    let flight = pending.get(key)
    const leader = !flight
    if (leader) {
      let resolve
      const promise = new Promise(done => { resolve = done })
      flight = { promise, resolve }
      pending.set(key, flight)
    }
    try {
      return await waitForApproval({ owner, signal, work: async () => {
        if (!leader) return flight.promise
        let approved = false
        try {
          // No other authority may be substituted for the exact displayed step.
          const fresh = runAuthority.getForRun({ runId: owner.runId })
          if (fresh.authorityRevision !== current.authorityRevision) return true
          const answer = await entry.approve({ currentPolicy: current.delegationPolicy, nextPolicy, agentRole, signal })
          if (answer?.approved !== true && answer?.denyReason === 'user_denied' && !signal.aborted) rememberDecline(key)
          if (answer?.approved !== true || !active(owner, signal)) return false
          const latest = runAuthority.getForRun({ runId: owner.runId })
          if (latest.authorityRevision !== current.authorityRevision) return true
          runAuthority.updateDelegationPolicy({ runId: owner.runId, delegationPolicy: nextPolicy })
          approved = true
          return true
        } finally { flight.resolve(approved) }
      } })
    } finally {
      // The leader releases joiners on abort too, even if an approver ignores its signal.
      if (leader) { flight.resolve(false); if (pending.get(key) === flight) pending.delete(key) }
    }
  }
  requestRaise.wasDenied = (owner) => {
    const current = runAuthority.getForRun({ runId: owner.runId })
    return current.delegationPolicy.stepRaiseDenied === true
      || declined.has(`${current.ownerRunId}:${current.authorityRevision}`)
  }
  return requestRaise
}
