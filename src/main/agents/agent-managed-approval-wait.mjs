import { randomUUID } from 'node:crypto'

// A local decision is not model execution. Concurrent tool requests from one
// attempt share its suspension and reacquire exactly one normal execution lease.
export function createManagedApprovalWait({ repository, scheduler, eventStore, statusDraft, draft,
  suspendedContinuations, pumpUntil, wake }) {
  const waits = new Map()
  function active(owner, signal) {
    const graph = repository.getRunGraph(owner.runId)
    return !signal?.aborted && ['running', 'waiting'].includes(graph?.run.status)
      && graph.nodes.some(node => node.id === owner.nodeId && ['running', 'waiting'].includes(node.status))
      && graph.attempts.some(attempt => attempt.id === owner.attemptId && attempt.nodeId === owner.nodeId
        && ['running', 'waiting'].includes(attempt.status))
  }
  return async function waitForApproval({ owner, signal, work }) {
    let wait = waits.get(owner.attemptId)
    if (wait?.resuming) {
      await wait.resumed
      return active(owner, signal) ? waitForApproval({ owner, signal, work }) : false
    }
    if (!active(owner, signal)) return false
    if (!wait) {
      const graph = repository.getRunGraph(owner.runId)
      const node = graph.nodes.find(row => row.id === owner.nodeId)
      const attempt = graph.attempts.find(row => row.id === owner.attemptId)
      // Another tool in this batch may already own a child wait. Do not replace
      // its continuation or silently decline: let it reacquire the lease first.
      if (attempt.status === 'waiting' && suspendedContinuations.has(owner.attemptId)) {
        const onStop = () => wake()
        signal?.addEventListener('abort', onStop, { once: true })
        try { await pumpUntil(() => !active(owner, signal) || scheduler.get(owner.attemptId)?.status === 'leased') }
        finally { signal?.removeEventListener('abort', onStop) }
        return active(owner, signal) ? waitForApproval({ owner, signal, work }) : false
      }
      if (node.status !== 'running' || attempt.status !== 'running') return false
      const key = `spawn_approval:${randomUUID()}`
      eventStore.withTransaction(() => {
        if (!scheduler.suspendAttempt(owner.attemptId)) throw new TypeError('Approval wait could not release its execution lease')
        eventStore.appendMany([
          statusDraft('node', node.status, 'waiting', { ...node, status: 'waiting' }, attempt, key),
          statusDraft('attempt', attempt.status, 'waiting', { ...attempt, status: 'waiting' }, attempt, key),
          draft('agent_waiting', { ...owner, payload: { reason: 'spawn_approval' }, suffix: key }),
        ])
      })
      let resolve
      const resumed = new Promise(done => { resolve = done })
      wait = { pending: 0, resuming: false, resumed, resolve, key }
      waits.set(owner.attemptId, wait)
      suspendedContinuations.set(owner.attemptId, { resolve: () => resolve(true), reason: 'spawn_approval_answered', key })
      wake()
    }
    wait.pending++
    let result = false
    let onAbort
    try {
      result = await Promise.race([
        Promise.resolve().then(() => signal?.aborted ? false : work()),
        new Promise(resolve => {
          onAbort = () => { wake(); resolve(false) }
          signal?.addEventListener('abort', onAbort, { once: true })
          if (signal?.aborted) onAbort()
        }),
      ])
    } catch { /* Approval failures are refusals, never an implicit grant. */ }
    finally {
      signal?.removeEventListener('abort', onAbort)
      if (--wait.pending === 0) {
        wait.resuming = true
        void (async () => {
          try {
            if (active(owner, signal) && scheduler.resumeWaiting(owner.attemptId)) {
              wake()
              const onStop = () => wake()
              signal?.addEventListener('abort', onStop, { once: true })
              try { await pumpUntil(() => !suspendedContinuations.has(owner.attemptId) || !active(owner, signal)) }
              finally { signal?.removeEventListener('abort', onStop) }
            }
          } finally {
            if (suspendedContinuations.get(owner.attemptId)?.key === wait.key) suspendedContinuations.delete(owner.attemptId)
            waits.delete(owner.attemptId)
            wait.resolve(false)
            wake()
          }
        })().catch(() => {})
      }
    }
    const resumed = await wait.resumed
    return resumed && active(owner, signal) ? result : false
  }
}
