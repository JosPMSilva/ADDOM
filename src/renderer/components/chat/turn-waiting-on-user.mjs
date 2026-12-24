// A live turn whose work is held on a decision from the user: a tool or agent
// approval for its thread, or an agent launch waiting in that thread.
export function threadHasPendingApproval(pendingByThreadId, threadId = '') {
  const tid = String(threadId || '').trim()
  const approvals = tid ? pendingByThreadId?.[tid] : null
  return Array.isArray(approvals) && approvals.length > 0
}

// "Launch N agents?" waits in its thread's session until the user answers; the active thread's
// copy is the projected one.
export function threadHasFanoutDecision(chatState, threadId = '') {
  const tid = String(threadId || '').trim()
  if (!tid) return false
  if (tid === String(chatState?.activeThreadId || '').trim()) return Boolean(chatState?.agentFanoutConfirmRequest)
  return Boolean(chatState?.threadStateById?.[tid]?.agentFanoutConfirmRequest)
}

// Every thread held on one of the decisions above ("Needs approval" in the sidebar).
export function threadIdsWaitingOnDecision({ pendingByThreadId = null, chatState = null } = {}) {
  const ids = new Set()
  for (const [threadId, approvals] of Object.entries(pendingByThreadId || {})) {
    if (Array.isArray(approvals) && approvals.length > 0) ids.add(String(threadId || '').trim())
  }
  const sessionIds = [chatState?.activeThreadId, ...Object.keys(chatState?.threadStateById || {})]
  for (const threadId of sessionIds) {
    if (threadHasFanoutDecision(chatState, threadId)) ids.add(String(threadId).trim())
  }
  ids.delete('')
  return ids
}
