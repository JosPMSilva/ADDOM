import useBackgroundHelperWakeStore from '../../store/useBackgroundHelperWakeStore.js'
import useTurnMessageQueueStore from '../../store/useTurnMessageQueueStore.js'
import { getThreadSessionSnapshot } from '../../store/chat/thread-session-store-utils.mjs'

function normalizeId(value) {
  return String(value ?? '').trim()
}

function resolveStoreState(store) {
  return typeof store?.getState === 'function' ? store.getState() : null
}

// How a root turn ended, as far as the message queue is concerned.
export function resolveTurnEndOutcome(payload = {}, { activeThreadId = '' } = {}) {
  const state = normalizeId(payload?.state).toLowerCase()
  if (!['completed', 'cancelled', 'interrupted'].includes(state)) return ''
  const status = normalizeId(payload?.status).toLowerCase()
  if (state === 'cancelled' || state === 'interrupted' || status === 'cancelled' || status === 'interrupted') return 'stopped'
  if (status === 'error' || status === 'failed') return 'failed'
  if (normalizeId(payload?.stopReason) === 'question_user') return 'question'
  if (normalizeId(activeThreadId) !== normalizeId(payload?.threadId)) return 'away'
  return 'completed'
}

export function registerTurnMessageEventBridgeHandlers({
  safeSub = () => () => {},
  chatApi = {},
  useChatStore,
  queueStore = useTurnMessageQueueStore,
  helperWakeStore = useBackgroundHelperWakeStore,
} = {}) {
  const unTurnUserMessage = safeSub(chatApi.onTurnUserMessage, (payload = {}) => {
    resolveStoreState(useChatStore)?.recordTurnUserMessage?.(payload)
    resolveStoreState(queueStore)?.markConsumed?.(payload?.threadId, payload?.clientMessageId)
  }, 'onTurnUserMessage')

  const unTurnState = safeSub(chatApi.onTurnState, (payload = {}) => {
    const threadId = normalizeId(payload?.threadId)
    if (!threadId) return
    const chatState = resolveStoreState(useChatStore)
    const wake = resolveStoreState(helperWakeStore)
    if (normalizeId(payload?.state).toLowerCase() === 'started') wake?.turnStarted?.(threadId, payload?.turnId)
    const endOutcome = resolveTurnEndOutcome(payload, { activeThreadId: chatState?.activeThreadId })
    if (endOutcome) wake?.turnEnded?.(threadId, endOutcome, payload?.turnId)
    const thread = getThreadSessionSnapshot(chatState, threadId)
    const latestMessage = thread.messages?.findLast((message) => normalizeId(message?.streamMeta?.turnId)
      || (message?.role === 'user' && normalizeId(message?.id)))
    const latestTurnId = normalizeId(latestMessage?.streamMeta?.turnId || latestMessage?.id)
    const eventTurnId = normalizeId(payload?.turnId)
    if (eventTurnId && latestTurnId && eventTurnId !== latestTurnId) return
    if (endOutcome) resolveStoreState(queueStore)?.turnEnded?.(threadId, { outcome: endOutcome })
  }, 'onTurnState:turnMessages')

  return () => {
    unTurnUserMessage()
    unTurnState()
  }
}
