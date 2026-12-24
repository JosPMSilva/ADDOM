import { useEffect } from 'react'
import useAppStore from '../../store/useAppStore.js'
import useBrowserPreviewStore from '../../store/useBrowserPreviewStore.js'
import { browserPreviewShapeChanged, normalizeBrowserPreviewState } from './browser-preview-view-model.mjs'

/** Stores a state from the main process; a new page shape on screen resets the divider. */
export function receiveBrowserPreviewState(value) {
  const next = normalizeBrowserPreviewState(value)
  const previews = useBrowserPreviewStore.getState()
  const changed = browserPreviewShapeChanged(previews.statesByThreadId[next.threadId], next)
  previews.receivePreviewState(next)
  const app = useAppStore.getState()
  if (changed && next.threadId === app.activeThreadId && app.chatCompanionSplitRatio !== null) {
    app.setChatCompanionSplitRatio(null)
  }
}

/**
 * Keeps the preview's page state current and opens the preview when the agent shows its
 * browser for the thread on screen. Mounted once by the app.
 */
export default function useBrowserPreviewBridge() {
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.addom?.browserPreview : null
    if (!api) return undefined
    const offState = api.onState(receiveBrowserPreviewState)
    const offShow = api.onShow((payload) => {
      const threadId = String(payload?.threadId || '').trim()
      if (threadId) useAppStore.getState().openChatCompanionPreview(threadId)
    })
    return () => {
      offState()
      offShow()
    }
  }, [])

  // The panel's page tabs follow the shown thread's browser pages.
  useEffect(() => {
    const lastActive = new Map()
    const sync = () => {
      const app = useAppStore.getState()
      const threadId = app.activeThreadId
      const state = threadId ? useBrowserPreviewStore.getState().statesByThreadId[threadId] : null
      if (!state) return
      const active = (state.tabs || []).find((tab) => tab.active)?.id || 0
      const previous = lastActive.has(threadId) ? lastActive.get(threadId) : active
      lastActive.set(threadId, active)
      app.reconcileBrowserPageViews(threadId, state, previous)
    }
    const offPreviews = useBrowserPreviewStore.subscribe(sync)
    const offApp = useAppStore.subscribe((next, prev) => {
      if (next.chatCompanionViews !== prev.chatCompanionViews || next.activeThreadId !== prev.activeThreadId) sync()
    })
    sync()
    return () => {
      offPreviews()
      offApp()
    }
  }, [])
}
