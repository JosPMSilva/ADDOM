function cleanPromotedAgentRuntime(rawRuntime = {}) {
  const raw = rawRuntime && typeof rawRuntime === 'object' ? rawRuntime : {}
  return {
    ...(raw.policy ? { policy: raw.policy } : {}),
    ...(raw.policySettings ? { policySettings: raw.policySettings } : {}),
    ...(raw.providerRuntimeSettings ? { providerRuntimeSettings: raw.providerRuntimeSettings } : {}),
    ...(raw.getApiKey ? { getApiKey: raw.getApiKey } : {}),
    ...(raw.childRouteResolver ? { childRouteResolver: raw.childRouteResolver } : {}),
    ...(raw.openAIExecutionAuthSnapshot ? { openAIExecutionAuthSnapshot: raw.openAIExecutionAuthSnapshot } : {}),
  }
}

/**
 * Authoritative main-process state for mid-turn user messages sent to a running
 * agent conversation: pending inbox steers, unread-on-completion promotion to
 * queued follow-ups, and unread-on-stop/failure paused queue retention.
 */
export function createManagedTurnMessageController({
  sessionsByAttempt,
  conversationRepository,
  conversationMailbox,
  repository,
  now = Date.now,
  getEnqueueUnconsumedFollowup,
  getDiscardQueuedSpec,
} = {}) {
  const pausedUserTurnMessages = new Map()

  function activeSessionForConversation(conversationId = '') {
    const id = String(conversationId || '').trim()
    if (!id) return null
    for (const active of sessionsByAttempt.values()) {
      if (active?.conversationId === id && active?.inbox) return active
    }
    return null
  }

  function sendUserTurnMessage({ conversationId = '', clientMessageId = '', text = '' } = {}) {
    const active = activeSessionForConversation(conversationId)
    if (!active) return { status: 'not_accepted', reason: 'turn_ending' }
    const result = active.inbox.submitUserTurnMessage({ clientMessageId, text })
    return { ...result, attemptId: active.attemptId, turnId: active.turnId }
  }

  function withdrawUserTurnMessage({ conversationId = '', clientMessageId = '' } = {}) {
    const id = String(clientMessageId || '').trim()
    if (!id) return { withdrawn: false, reason: 'invalid' }
    const active = activeSessionForConversation(conversationId)
    if (active) return active.inbox.withdrawUserTurnMessage(id)
    const projection = conversationRepository.getConversationProjection(String(conversationId || '').trim())
    const latestRunId = [...(projection?.turns || [])].reverse().find((turn) => turn?.executionRunId)?.executionRunId || ''
    if (latestRunId) {
      const consumed = (repository.getRunGraph(latestRunId)?.transcript || [])
        .some((segment) => segment.kind === 'agent_user_turn_message' && segment.payload?.clientMessageId === id)
      if (consumed) return { withdrawn: false, reason: 'already_consumed' }
    }
    return { withdrawn: false, reason: 'turn_ending' }
  }

  function getConversationTurnMessageState(conversationId = '') {
    const id = String(conversationId || '').trim()
    if (!id) return { inTurn: [], paused: { reason: '', items: [] } }
    const active = activeSessionForConversation(id)
    const inTurn = active?.inbox?.listPendingUserTurnMessages?.() || []
    const pausedEntry = pausedUserTurnMessages.get(id)
    const paused = pausedEntry && pausedEntry.items.length > 0
      ? { reason: pausedEntry.reason, items: pausedEntry.items.map((item) => ({ ...item })) }
      : { reason: '', items: [] }
    return { inTurn, paused }
  }

  function removePausedUserTurnMessage({ conversationId = '', clientMessageId = '' } = {}) {
    const convId = String(conversationId || '').trim()
    const msgId = String(clientMessageId || '').trim()
    const entry = pausedUserTurnMessages.get(convId)
    if (!entry || !msgId) return { removed: false, reason: 'not_found' }
    const index = entry.items.findIndex((item) => item.id === msgId)
    if (index < 0) return { removed: false, reason: 'not_found' }
    const [removed] = entry.items.splice(index, 1)
    if (entry.items.length === 0) pausedUserTurnMessages.delete(convId)
    return { removed: true, id: removed.id, text: removed.text }
  }

  function cancelQueuedFollowup({ conversationId = '', turnId = '' } = {}) {
    const convId = String(conversationId || '').trim()
    const targetId = String(turnId || '').trim()
    const result = conversationMailbox.cancelQueuedTurn({
      conversationId: convId,
      turnId: targetId,
    })
    if (result?.cancelled) {
      getDiscardQueuedSpec?.()?.(targetId)
      return result
    }
    const paused = removePausedUserTurnMessage({ conversationId: convId, clientMessageId: targetId })
    if (paused.removed) return { cancelled: true, turnId: targetId, text: paused.text, source: 'paused' }
    return result
  }

  function settleUnconsumedMessages({ conversationId = '', latestAttempt = null, latestGraph = null, input = null, unconsumedUserMessages = [] } = {}) {
    const convId = String(conversationId || '').trim()
    if (!convId || !Array.isArray(unconsumedUserMessages) || unconsumedUserMessages.length === 0) return
    const enqueueUnconsumedFollowup = getEnqueueUnconsumedFollowup?.()
    if (latestAttempt?.status === 'completed' && typeof enqueueUnconsumedFollowup === 'function') {
      const rootNode = latestGraph?.nodes?.find((candidate) => candidate.id === latestGraph?.run?.rootNodeId) || null
      const rootRoute = rootNode?.providerId && rootNode?.modelId
        ? { providerId: rootNode.providerId, modelId: rootNode.modelId }
        : null
      const promotedAgentRuntime = cleanPromotedAgentRuntime(input?.agentRuntime)
      for (const msg of unconsumedUserMessages) {
        try {
          enqueueUnconsumedFollowup({
            conversationId: convId,
            text: msg.text,
            role: input?.role,
            apiKey: input?.apiKey,
            projectFolder: input?.sourceProjectFolder || input?.projectFolder,
            agentRuntime: promotedAgentRuntime,
            policyProfileId: latestGraph?.run?.policyProfileId || 'balanced',
            ...(rootRoute ? { rootRoute } : {}),
          })
        } catch (err) {
          console.warn('[agent-conversation] could not promote unread mid-turn message', err?.message || err)
        }
      }
      return
    }
    if (latestAttempt?.status === 'cancelled' || latestAttempt?.status === 'failed') {
      const existing = pausedUserTurnMessages.get(convId)?.items || []
      const reason = latestAttempt.status === 'cancelled' ? 'stopped' : 'failed'
      pausedUserTurnMessages.set(convId, {
        reason,
        items: [
          ...existing,
          ...unconsumedUserMessages.map((msg) => ({
            id: msg.clientMessageId,
            text: msg.text,
            createdAt: Number(msg.receivedAt || now()),
          })),
        ],
      })
    }
  }

  return {
    sendUserTurnMessage,
    withdrawUserTurnMessage,
    getConversationTurnMessageState,
    cancelQueuedFollowup,
    settleUnconsumedMessages,
  }
}
