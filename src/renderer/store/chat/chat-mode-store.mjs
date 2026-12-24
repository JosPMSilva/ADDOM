export const DEFAULT_CHAT_MODE = 'execute'

export function normalizeChatMode(mode) {
  return mode === 'plan' || mode === 'thinking' ? mode : DEFAULT_CHAT_MODE
}

// Each thread keeps its own mode: `chatMode` is the open thread's, read from this map. Only modes
// other than the default are stored. The home screen has no thread yet, so its pick waits in
// `homeChatMode` for the task started there.
export const INITIAL_CHAT_MODE_STATE = Object.freeze({
  chatMode: DEFAULT_CHAT_MODE,
  chatModeByThreadId: {},
  homeChatMode: DEFAULT_CHAT_MODE,
})

export function sanitizeChatModeMap(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value)
      .map(([threadId, mode]) => [String(threadId || '').trim(), normalizeChatMode(mode)])
      .filter(([threadId, mode]) => threadId && mode !== DEFAULT_CHAT_MODE),
  )
}

function withThreadMode(map = {}, threadId = '', mode = DEFAULT_CHAT_MODE) {
  const next = { ...map }
  if (mode === DEFAULT_CHAT_MODE) delete next[threadId]
  else next[threadId] = mode
  return next
}

export function applyChatModeThreadSelection(state = {}, nextState = {}) {
  const threadId = String(nextState.activeThreadId || '').trim()
  return { ...nextState, chatMode: normalizeChatMode(state.chatModeByThreadId?.[threadId]) }
}

export function applyChatModeThreadRemoval(state = {}, nextState = {}, removedThreadId = '') {
  const chatModeByThreadId = withThreadMode(state.chatModeByThreadId, String(removedThreadId || '').trim())
  const activeThreadId = String(nextState.activeThreadId || state.activeThreadId || '').trim()
  return { ...nextState, chatModeByThreadId, chatMode: normalizeChatMode(chatModeByThreadId[activeThreadId]) }
}

export function createChatModeStoreActions({ get, set }) {
  return {
    setChatMode(mode, options = {}) {
      const threadId = String(options?.threadId || get().activeThreadId || '').trim()
      if (!threadId) return
      const chatMode = normalizeChatMode(mode)
      set((state) => (
        normalizeChatMode(state.chatModeByThreadId?.[threadId]) === chatMode
        && (threadId !== state.activeThreadId || state.chatMode === chatMode)
          ? state
          : {
              chatModeByThreadId: withThreadMode(state.chatModeByThreadId, threadId, chatMode),
              ...(threadId === state.activeThreadId ? { chatMode } : {}),
            }
      ))
    },
    setHomeChatMode(mode) {
      set({ homeChatMode: normalizeChatMode(mode) })
    },
    // The task started from the home screen takes the mode picked there; the next one starts fresh.
    applyHomeChatMode(threadId) {
      get().setChatMode(get().homeChatMode, { threadId })
      set({ homeChatMode: DEFAULT_CHAT_MODE })
    },
  }
}
