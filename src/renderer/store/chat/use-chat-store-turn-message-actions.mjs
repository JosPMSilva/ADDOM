import { reduceCanonicalExecutionEvent } from './live-execution-canonical-reducer.mjs'

function normalizeId(value) {
  return String(value ?? '').trim()
}

export function createTurnMessageActions({
  set,
  createEmptyLiveExecutionState,
  updateThreadSessionState,
}) {
  return {
    // The running turn took a message the user sent during it: show it in the turn's
    // activity. Later turns replay midturn_user_message chronologically from SQLite.
    recordTurnUserMessage: (payload = {}) => {
      const threadId = normalizeId(payload?.threadId)
      const turnId = normalizeId(payload?.turnId)
      const clientMessageId = normalizeId(payload?.clientMessageId)
      const text = String(payload?.text ?? '').trim()
      const attachments = Array.isArray(payload?.attachments)
        ? payload.attachments.filter(Boolean)
        : (Array.isArray(payload?.userContentParts) ? payload.userContentParts.filter(Boolean) : [])
      if (!threadId || !turnId || !clientMessageId || (!text && attachments.length === 0)) return
      set((s) => updateThreadSessionState(s, threadId, (thread) => {
        const current = thread.liveExecution || createEmptyLiveExecutionState()
        if (current?.turnsById?.[turnId]?.userMessagesById?.[clientMessageId]) return {}
        const liveExecution = reduceCanonicalExecutionEvent(current, {
          kind: 'user_message',
          threadId,
          turnId,
          eventId: `turn_message:${clientMessageId}`,
          messageId: clientMessageId,
          detail: text,
          ...(attachments.length > 0 ? { attachments } : {}),
          emittedAt: Number(payload?.emittedAt || 0) || Date.now(),
        })
        return { liveExecution }
      }))
    },
  }
}
