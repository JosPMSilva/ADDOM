import useChatStore from '../../store/useChatStore.js'
import { stopCurrentTurnOptimistically } from './chat-panel-stop-turn.mjs'

/** Stops the turn of the open chat. Reads the store when called, so streaming renders nothing again. */
export function stopActiveChatTurn(threadId = '') {
  const state = useChatStore.getState()
  if (threadId && threadId !== state.activeThreadId) return
  stopCurrentTurnOptimistically({
    activeThreadId: state.activeThreadId,
    streamingMessage: (Array.isArray(state.messages) ? state.messages : [])
      .find((message) => message.id === state.streamingId && message.role === 'assistant') || null,
    liveExecutionTurns: state.liveExecution?.turnsById || {},
    finalizeMessage: state.finalizeMessage,
    pushToolActivity: state.pushToolActivity,
    cancel: (...args) => window.addom.chat.cancel(...args),
  })
}
