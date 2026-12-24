import { isLocalModelProvider, localModelSlotAvailable } from '../../common/agents/agent-local-models.mjs'
import { localChatSlotCount, boundLocalQueueClock, createLocalQueueClock } from './local-model-activity.mjs'

export function createLocalModelSchedulerGate({ db, getLimits, now }) {
  const waits = new Map(), changes = new Map(), trackedRuns = new Set()
  const clocks = new Map()
  function clock(runId) {
    if (boundLocalQueueClock(runId)) return boundLocalQueueClock(runId)
    if (!clocks.has(runId)) clocks.set(runId, createLocalQueueClock(now))
    return clocks.get(runId)
  }
  function setWait(entry, reason) {
    const previous = waits.get(entry.attemptId)
    if (previous?.reason === reason || (!previous && !reason)) return
    if (reason) waits.set(entry.attemptId, { ...entry, reason })
    else waits.delete(entry.attemptId)
    changes.set(entry.attemptId, { ...entry, reason })
    trackedRuns.add(entry.runId)
  }
  function createPass() {
    let limits
    return function evaluate(entry) {
      if (!isLocalModelProvider(entry.providerId)) return { granted: true }
      limits ??= getLimits()
      const live = { agents: 0, subagents: 0, chat: localChatSlotCount() }
      for (const row of db.prepare("SELECT provider_id, depth FROM agent_scheduler_entries WHERE status = 'leased'").all()) {
        if (isLocalModelProvider(row.provider_id)) live[Number(row.depth) > 1 ? 'subagents' : 'agents'] += 1
      }
      const result = localModelSlotAvailable({ limits, live, kind: entry.depth > 1 ? 'subagent' : 'agent' })
      setWait(entry, result.reason)
      return { granted: result.available, reason: result.reason }
    }
  }
  function syncClocks() {
    for (const runId of trackedRuns) {
      const leased = db.prepare("SELECT 1 FROM agent_scheduler_entries WHERE run_id = ? AND status = 'leased' LIMIT 1").get(runId)
      const waiting = [...waits.values()].some(entry => entry.runId === runId)
      clock(runId).setWaiting(waiting && !leased)
      if (!waiting && !leased) trackedRuns.delete(runId)
    }
  }
  function remove(attemptId) {
    const entry = waits.get(attemptId)
    if (entry) setWait(entry, null)
    syncClocks()
  }
  return { createPass, remove, syncClocks,
    waitedMs: runId => clock(runId).waitedMs(),
    hasWait: () => waits.size > 0,
    takeChanges() { const result = [...changes.values()]; changes.clear(); return result },
  }
}
