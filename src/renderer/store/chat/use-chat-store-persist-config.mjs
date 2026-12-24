import { createCoalescedPersistStorage } from '../coalesced-persist-storage.mjs'
import { normalizeChatMode, sanitizeChatModeMap } from './chat-mode-store.mjs'
import { normalizeExplicitRoute } from './new-thread-route.mjs'

// A changed persisted shape bumps the version; a stored state of another version is not read.
export const CHAT_STORE_SCHEMA_VERSION = 6

function sanitizeProcessingModeMap(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value)
      .map(([threadId, mode]) => [
        String(threadId || '').trim(),
        String(mode || '').trim().toLowerCase() === 'fast' ? 'fast' : 'standard',
      ])
      .filter(([threadId]) => Boolean(threadId)),
  )
}

export function createChatStorePersistConfig({
  chatStorageKey,
  canonicalizeSelectedModel,
} = {}) {
  return {
    name: chatStorageKey,
    storage: createCoalescedPersistStorage(),
    version: CHAT_STORE_SCHEMA_VERSION,
    partialize: (state) => ({
      selectedProvider: state.selectedProvider,
      selectedModel: state.selectedModel,
      lastExplicitRoute: normalizeExplicitRoute(state.lastExplicitRoute),
      chatModeByThreadId: sanitizeChatModeMap(state.chatModeByThreadId),
      processingModeByThreadId: sanitizeProcessingModeMap(state.processingModeByThreadId),
    }),
    merge: (persistedState, currentState) => {
      const p = persistedState && typeof persistedState === 'object' ? persistedState : {}
      const selectedProvider = typeof p.selectedProvider === 'string'
        ? p.selectedProvider
        : currentState.selectedProvider
      const rawSelectedModel = typeof p.selectedModel === 'string'
        ? p.selectedModel
        : currentState.selectedModel
      const migratedSelection = canonicalizeSelectedModel(selectedProvider, rawSelectedModel)
      const processingModeByThreadId = sanitizeProcessingModeMap(p.processingModeByThreadId)
      const chatModeByThreadId = sanitizeChatModeMap(p.chatModeByThreadId)
      const activeThreadId = String(currentState.activeThreadId || '').trim()
      return {
        ...currentState,
        selectedProvider: migratedSelection.providerId || selectedProvider,
        selectedModel: migratedSelection.modelId || rawSelectedModel,
        lastExplicitRoute: normalizeExplicitRoute(p.lastExplicitRoute),
        chatModeByThreadId,
        chatMode: normalizeChatMode(chatModeByThreadId[activeThreadId]),
        processingModeByThreadId,
        processingMode: processingModeByThreadId[activeThreadId] || 'standard',
        streamingId: null,
        streamingMessageIndex: null,
        streamingTimelineIndex: null,
      }
    },
  }
}
