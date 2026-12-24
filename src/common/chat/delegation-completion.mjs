import { isAgentCutOffStopReason } from '../agents/agent-cut-off.mjs'
// A preflight error describes a rejected plan, not an agent execution. Require both recorded facts;
// a missing/zero count by itself must not hide an agent that did fail.
function rejectedBeforeExecution(delegation) {
  return delegation?.status === 'preflight_failed' && delegation.executedTaskCount === 0
}

export function collectDelegationCompletionFailures(results = []) {
  let failed = 0
  let completed = 0
  let cutOff = 0
  for (const result of results) {
    const delegation = result?.moa || result?.activity?.moa
    if (!delegation || rejectedBeforeExecution(delegation)) continue
    if (delegation.status === 'running') continue
    const counts = countDelegationAgents(delegation)
    // Older summaries sometimes omit total. Preserve those facts without treating an
    // allAgentsFailed flag (which also covers budget stops) as proof of a real failure.
    const summary = delegation.summary || {}
    const hasRows = Array.isArray(delegation.agents) && delegation.agents.length > 0
    const summaryOnly = !hasRows && !(Number(summary.total) > 0)
    const stoppedAtBudget = Number(summary.budgetExceeded) || 0
    failed += summaryOnly ? Number(summary.failed ?? (delegation.allAgentsFailed
      ? Math.max(0, Number(delegation.taskCount || 1) - stoppedAtBudget) : 0)) : counts?.failed || 0
    completed += summaryOnly ? Number(summary.completed || 0) : counts?.ran || 0
    cutOff += summaryOnly ? stoppedAtBudget : counts?.cutOff || 0
  }
  return { failed, completed, allFailed: failed > 0 && completed === 0 && cutOff === 0, ...(cutOff > 0 ? { cutOff } : {}) }
}

const STOPPED_AGENT_STATUSES = new Set(['cancelled', 'aborted'])
const ACTIVE_AGENT_STATUSES = new Set(['running', 'queued', 'starting', 'waiting'])

// How many helpers of one delegation finished, were stopped, were cut off at their budget or
// failed, for the turn header: a stopped run never reads as "Ran 3 agents" and a cut-off one never
// as failed. The per-agent rows are capped, so a longer run falls back to the summary. cutOff is
// present only when some were.
export function countDelegationAgents(delegation) {
  if (!delegation || typeof delegation !== 'object') return null
  if (rejectedBeforeExecution(delegation)) return { ran: 0, stopped: 0, failed: 0 }
  // Agents started asynchronously have not finished yet when delegate_tasks returns; results follow later.
  if (delegation.status === 'running') {
    return { ran: 0, stopped: 0, failed: 0, started: Math.max(0, Number(delegation.executedTaskCount ?? delegation.taskCount) || 0) }
  }
  const agents = Array.isArray(delegation.agents) ? delegation.agents : []
  const summary = delegation.summary && typeof delegation.summary === 'object' ? delegation.summary : null
  const total = Number(summary?.total)
  if (agents.length > 0 && !(Number.isFinite(total) && total > agents.length)) {
    const counts = { ran: 0, stopped: 0, failed: 0 }
    for (const agent of agents) {
      const status = String(agent?.status || '')
      if (status === 'completed') counts.ran += 1
      else if (ACTIVE_AGENT_STATUSES.has(status)) counts.started = (counts.started || 0) + 1
      else if (STOPPED_AGENT_STATUSES.has(status)) counts.stopped += 1
      else if (status === 'budget_exceeded' || (status === 'failed'
        && isAgentCutOffStopReason(agent.stopReason))) counts.cutOff = (counts.cutOff || 0) + 1
      else if (status !== 'skipped') counts.failed += 1
    }
    return counts
  }
  if (Number.isFinite(total) && total > 0) {
    const ran = Math.max(0, Number(summary.completed) || 0)
    const stopped = Math.max(0, Number(summary.aborted) || 0)
    const cutOff = Math.max(0, Number(summary.budgetExceeded) || 0)
    return { ran, stopped, failed: Math.max(0, total - ran - stopped - cutOff), ...(cutOff > 0 ? { cutOff } : {}) }
  }
  const executed = Number(delegation.executedTaskCount)
  return Number.isFinite(executed) ? { ran: Math.max(0, executed), stopped: 0, failed: 0 } : null
}

// The same counts as fields on an execution item; stopped and failed only when present.
export function delegationAgentCountFields(delegation) {
  const counts = countDelegationAgents(delegation)
  if (!counts) return {}
  return {
    agentCount: counts.ran,
    ...(counts.started > 0 ? { agentStarted: counts.started } : {}),
    ...(counts.stopped > 0 ? { agentStopped: counts.stopped } : {}),
    ...(counts.cutOff > 0 ? { agentCutOff: counts.cutOff } : {}),
    ...(counts.failed > 0 ? { agentFailed: counts.failed } : {}),
  }
}
