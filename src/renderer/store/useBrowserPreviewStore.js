import { create } from 'zustand'
import { normalizeBrowserPreviewState } from '../components/chat/browser-preview-view-model.mjs'
import { boundThreadMap } from './thread-map-bounds.mjs'

// Page state is kept for the threads whose preview reported most recently.
export const BROWSER_PREVIEW_STATE_LIMIT = 16

/** The website preview's page state per thread, as the main process reports it. */
const useBrowserPreviewStore = create((set) => ({
  statesByThreadId: {},
  receivePreviewState: (value) => {
    const state = normalizeBrowserPreviewState(value)
    if (!state.threadId) return
    set((current) => ({
      statesByThreadId: boundThreadMap({ ...current.statesByThreadId, [state.threadId]: state }, state.threadId, BROWSER_PREVIEW_STATE_LIMIT),
    }))
  },
}))

export default useBrowserPreviewStore
