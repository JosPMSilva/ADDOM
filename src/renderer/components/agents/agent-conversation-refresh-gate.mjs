// The opened agent's transcript is read again from the store when its agent streams. Events of other
// agents in the thread do not touch it, so they never trigger a read. Streamed text and reasoning
// arrive many times a second; they refresh at a slower pace, while any other event refreshes soon.
export const AGENT_CONVERSATION_REFRESH_MS = 60
export const AGENT_CONVERSATION_STREAM_REFRESH_MS = 750

const STREAMED_KINDS = new Set([
  'agent_assistant_delta', 'agent_reasoning_delta', 'agent_commentary_delta',
  'assistant_delta', 'reasoning', 'commentary',
])

// Returns the delay before a refresh, or null when the event is not about this conversation.
export function conversationRefreshDelay(event, conversationNodeIds) {
  const nodeId = String(event?.nodeId || '').trim()
  if (!nodeId || !conversationNodeIds?.has?.(nodeId)) return null
  return STREAMED_KINDS.has(String(event?.kind || '')) ? AGENT_CONVERSATION_STREAM_REFRESH_MS : AGENT_CONVERSATION_REFRESH_MS
}

// One pending refresh at a time; a sooner request moves a slower pending one forward.
export function createConversationRefreshScheduler(refresh, {
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timer) => clearTimeout(timer),
  now = () => Date.now(),
} = {}) {
  let timer = null
  let dueAt = 0
  const run = () => {
    timer = null
    dueAt = 0
    refresh()
  }
  return {
    request(delayMs) {
      const due = now() + delayMs
      if (timer !== null && dueAt <= due) return
      if (timer !== null) clearTimer(timer)
      dueAt = due
      timer = setTimer(run, delayMs)
    },
    cancel() {
      if (timer !== null) clearTimer(timer)
      timer = null
      dueAt = 0
    },
  }
}
