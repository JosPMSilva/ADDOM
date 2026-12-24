export function isTurnQuestionPending(state, { turnId = '', threadId = '', requestId = '' } = {}) {
  const pending = state.getThreadState(threadId)?.pendingQuestionUser
  if (!pending || !turnId) return false
  if (pending.turnId) return pending.turnId === turnId
  return Boolean(requestId && pending.requestId === requestId)
}
