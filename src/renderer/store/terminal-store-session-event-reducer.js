import {
  appendOutputState, asTrimmedString, DEFAULT_OUTPUT_STATE, getSessionUnreadContext, lastRequestedResizeBySessionId,
  normalizeTerminalSession, removeSession, selectNextActiveSessionId, shouldMarkSessionUnread, upsertSession,
} from './terminal-store-shared.js'

// One terminal event applied to the store state; returns the changed fields. Events that arrive
// together are folded through this in one store update.
export function reduceSessionEvent(state, event = {}) {
  const sessionId = asTrimmedString(event.sessionId || event?.session?.id)
  if (!sessionId) return {}
  const normalizedSession = normalizeTerminalSession(event.session)
  if (event.type === 'closed') {
    const nextSessions = removeSession(state.sessions, sessionId)
    const nextOutput = { ...state.rawOutputBySessionId }
    delete nextOutput[sessionId]
    lastRequestedResizeBySessionId.delete(sessionId)
    return {
      sessions: nextSessions,
      activeSessionId: selectNextActiveSessionId(nextSessions, state.activeSessionId === sessionId ? '' : state.activeSessionId),
      rawOutputBySessionId: nextOutput,
      modelSessionActivity: state.modelSessionActivity?.sessionId === sessionId
        ? {
            ...state.modelSessionActivity,
            action: 'close',
            panelIntent: 'none',
            updatedAt: Date.now(),
          }
        : state.modelSessionActivity,
      actionError: '',
    }
  }

  // An output frame without a session leaves the stored one as it is, apart from its unread mark.
  const stored = !normalizedSession.id && event.type === 'data' ? state.sessions.find((entry) => entry.id === sessionId) : null
  const markStored = stored && stored.hasUnreadOutput !== true
    && shouldMarkSessionUnread(stored, getSessionUnreadContext(stored, state.activeSessionId))
  const nextSessions = normalizedSession.id
    ? upsertSession(state.sessions, {
        ...normalizedSession,
        hasUnreadOutput: event.type === 'data'
          ? shouldMarkSessionUnread(normalizedSession, getSessionUnreadContext(normalizedSession, state.activeSessionId))
          : (state.sessions.find((entry) => entry.id === normalizedSession.id)?.hasUnreadOutput === true),
      })
    : (markStored ? upsertSession(state.sessions, { ...stored, hasUnreadOutput: true }) : state.sessions)
  const nextOutputBySessionId = { ...state.rawOutputBySessionId }

  if (event.type === 'data') {
    const previous = nextOutputBySessionId[sessionId]
    nextOutputBySessionId[sessionId] = appendOutputState(
      previous,
      event?.chunk?.data || '',
      event?.chunk?.sequence,
    )
  } else if (!nextOutputBySessionId[sessionId] && normalizedSession.id) {
    nextOutputBySessionId[normalizedSession.id] = {
      ...DEFAULT_OUTPUT_STATE,
      lastSequence: Number(normalizedSession.outputSequence || 0) || 0,
    }
  }

  if (normalizedSession.id) {
    lastRequestedResizeBySessionId.set(normalizedSession.id, {
      cols: normalizedSession.cols,
      rows: normalizedSession.rows,
    })
  }

  return {
    sessions: nextSessions,
    activeSessionId: selectNextActiveSessionId(
      nextSessions,
      state.activeArchivedSessionId ? state.activeSessionId : (state.activeSessionId || sessionId),
    ),
    rawOutputBySessionId: nextOutputBySessionId,
    actionError: event.type === 'error'
      ? asTrimmedString(event.error || 'Terminal session error.')
      : state.actionError,
  }
}
