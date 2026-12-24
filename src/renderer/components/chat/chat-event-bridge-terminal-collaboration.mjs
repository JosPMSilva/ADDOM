export function handleTerminalCollaborationEvent({
  payload = {},
  normalizeMessageId = (value = '') => String(value || '').trim(),
  normalizeLower = (value = '') => String(value || '').trim().toLowerCase(),
  useTerminalStore,
  useChatStore,
  useAppStore,
} = {}) {
  const terminalSession = payload?.terminalSession && typeof payload.terminalSession === 'object'
  ? payload.terminalSession
  : null
  const sessionId = normalizeMessageId(terminalSession?.sessionId)
  if (!terminalSession || !sessionId) return
  
  const panelIntent = normalizeLower(terminalSession?.panelIntent)
  const threadId = String(payload?.threadId || '').trim()
  const terminalState = useTerminalStore.getState?.()
  terminalState?.noteModelSessionActivity?.({
  sessionId,
  action: String(terminalSession?.action || '').trim(),
  displayName: String(terminalSession?.displayName || sessionId).trim(),
  attentionMessage: String(terminalSession?.attentionMessage || '').trim(),
  panelIntent,
  liveSurface: String(terminalSession?.liveSurface || 'chat_dock').trim(),
  userTakeoverAvailable: terminalSession?.userTakeoverAvailable === true,
  threadId,
  status: String(terminalSession?.status || terminalSession?.lifecycleState || '').trim(),
  })
  // Close results must not reopen a terminal that the session lifecycle just closed.
  if (normalizeLower(terminalSession?.action) === 'close') return
  terminalState?.setActiveSessionId?.(sessionId)
  if (threadId) {
  useChatStore.getState().setTerminalDockState?.({ selectedTabId: sessionId }, { threadId })
  // Opening a shell or writing to it shows the terminal; reading it leaves the panel as it is.
  if (panelIntent === 'open' || panelIntent === 'attention') useAppStore?.getState?.().openChatCompanionTerminal?.(threadId)
  }
  
  if (panelIntent !== 'open') return
  void terminalState?.ensureSessionConnected?.(sessionId)
  void terminalState?.requestSessionSurfaceFocus?.(sessionId, 'chat_dock')
}
