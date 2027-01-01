import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createCoalescedPersistStorage } from './coalesced-persist-storage.mjs'

import { nodeKey } from './agents/agent-run-normalizers.mjs'
import {
  applyAgentEventBatch,
  createAgentRunState,
  dropColdAgentRunScopes,
  hydrateAgentRunSnapshot,
  hydrateAgentRunSnapshots,
  selectAgentNavigatorNode,
  updateAgentRunPresentation,
} from './agents/agent-run-reducer.mjs'
import { AGENT_PLACEMENT_PANEL, normalizeAgentPlacement, writeConversationDraft } from './agents/agent-conversation-placement-state.mjs'

const STORAGE_KEY = 'addom-agent-run-presentation-v1'
const MAX_TRANSCRIPT_ITEMS_PER_NODE = 500
const storage = createCoalescedPersistStorage(() => (typeof window !== 'undefined' ? window.localStorage : null))

const useAgentRunStore = create(persist((set) => ({
  ...createAgentRunState(),

  hydrateRun: (snapshot) => set((state) => hydrateAgentRunSnapshot(state, snapshot)),

  // A thread's runs in one update; runs of threads outside keepScopes (scope keys) leave memory.
  hydrateRunsBatch: (snapshots = [], { keepScopes = null } = {}) => set((state) => {
    const next = hydrateAgentRunSnapshots(state, snapshots)
    return Array.isArray(keepScopes) ? dropColdAgentRunScopes(next, keepScopes) : next
  }),

  applyEvents: (events = []) => set((state) => applyAgentEventBatch(state, events)),

  applyTranscriptPage: ({ runId, nodeId, items = [], hasMore = false, nextCursor = null }) => {
    const key = nodeKey(runId, nodeId)
    set((state) => {
      const current = state.transcriptByNode[key] || {
        summaryHydrated: true,
        itemIds: [],
        itemsById: {},
      }
      const itemsById = { ...current.itemsById }
      for (const item of items) {
        if (item?.id) itemsById[item.id] = { ...item }
      }
      const itemIds = [...new Set([
        ...current.itemIds,
        ...items.map((item) => item?.id).filter(Boolean),
      ])].slice(-MAX_TRANSCRIPT_ITEMS_PER_NODE)
      const retainedIds = new Set(itemIds)
      const retainedItems = Object.fromEntries(
        Object.entries(itemsById).filter(([itemId]) => retainedIds.has(itemId)),
      )
      return {
        transcriptByNode: {
          ...state.transcriptByNode,
          [key]: {
            ...current,
            summaryHydrated: true,
            itemIds,
            itemsById: retainedItems,
            hasMore: hasMore === true,
            nextCursor,
          },
        },
      }
    })
  },

  setPresentation: (input = {}) => set((state) => updateAgentRunPresentation(state, input)),

  selectNavigatorNode: (input = {}) => set((state) => selectAgentNavigatorNode(state, input)),

  conversationPlacement: AGENT_PLACEMENT_PANEL,
  setConversationPlacement: (value) => set({ conversationPlacement: normalizeAgentPlacement(value) }),

  // Set only when the reader opens or moves an agent: one restored at launch must not take the focus.
  conversationFocus: '',
  requestConversationFocus: (target = '') => set({ conversationFocus: String(target || '') }),

  // Kept outside the view, so moving between the panel and the full view loses no unsent text.
  conversationDrafts: {},
  setConversationDraft: (key, next) => set((state) => ({
    conversationDrafts: writeConversationDraft(state.conversationDrafts, key, next),
  })),

  // Passages quoted from an agent's replies, waiting with that agent's unsent text.
  conversationQuotes: {},
  setConversationQuotes: (key, next) => set((state) => {
    const { [key]: current = [], ...rest } = state.conversationQuotes
    const quotes = typeof next === 'function' ? next(current) : next
    return { conversationQuotes: key && quotes.length ? { ...rest, [key]: quotes } : rest }
  }),

  reset: () => set({ ...createAgentRunState() }),
}), {
  name: STORAGE_KEY,
  storage,
  partialize: (state) => ({
    presentationByScope: state.presentationByScope,
    conversationPlacement: state.conversationPlacement,
  }),
  merge: (persisted, current) => ({
    ...current,
    presentationByScope: persisted?.presentationByScope || {},
    conversationPlacement: normalizeAgentPlacement(persisted?.conversationPlacement),
  }),
}))

export default useAgentRunStore
