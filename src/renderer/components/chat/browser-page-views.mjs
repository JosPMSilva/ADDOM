import {
  CHAT_COMPANION_PREVIEW,
  activateChatCompanionView,
  closeChatCompanionView,
  createPreviewCompanionView,
  openChatCompanionView,
} from './chat-companion-state.mjs'

const sameDock = (a, b) => a.activeKey === b.activeKey
  && a.views.length === b.views.length
  && a.views.every((view, index) => view.key === b.views[index].key && view.area === b.views[index].area)
  && Object.keys({ ...a.areaKeys, ...b.areaKeys }).every((area) => a.areaKeys?.[area] === b.areaKeys?.[area])

function reorderThreadBrowserSlots(dock, threadId, pages = []) {
  const byTabId = new Map()
  const slotIndices = []
  dock.views.forEach((view, index) => {
    if (view.type === CHAT_COMPANION_PREVIEW && view.threadId === threadId && view.tabId) {
      byTabId.set(view.tabId, view)
      slotIndices.push(index)
    }
  })
  if (slotIndices.length < 2) return dock
  const ordered = pages.map((page) => byTabId.get(page.id)).filter(Boolean)
  if (ordered.length !== slotIndices.length) return dock
  let changed = false
  const views = [...dock.views]
  for (let i = 0; i < slotIndices.length; i += 1) {
    const slot = slotIndices[i]
    if (views[slot].key !== ordered[i].key) changed = true
    views[slot] = ordered[i]
  }
  return changed ? { ...dock, views } : dock
}

/**
 * Reveals the browser page the backend currently has active when its dock view already exists,
 * falling back to the placeholder view before the browser's first state arrives.
 */
export function revealBrowserCompanionView(dock, threadId = '', previewState = null) {
  const view = createPreviewCompanionView({ threadId })
  if (!view) return null
  const tabs = Array.isArray(previewState?.tabs) ? previewState.tabs : []
  const activePage = tabs.find((tab) => tab.active) || tabs[0]
  const existing = activePage && (dock?.views || []).find((entry) => (
    entry.type === CHAT_COMPANION_PREVIEW
    && entry.threadId === view.threadId
    && entry.tabId === activePage.id
  ))
  return existing
    ? activateChatCompanionView(dock, existing.key)
    : openChatCompanionView(dock, view)
}

/**
 * Relative browser-tab move for a dock reorder; null when the moved tab is not a browser page
 * or its position relative to the thread's other browser pages did not change.
 */
export function resolveBrowserPageMove(before, after, viewKey = '') {
  const key = String(viewKey || '').trim()
  const moved = (after?.views || []).find((view) => view.key === key && view.type === CHAT_COMPANION_PREVIEW && view.tabId)
  if (!moved) return null
  const pagesOf = (dock) => (dock?.views || []).filter((view) => (
    view.type === CHAT_COMPANION_PREVIEW && view.threadId === moved.threadId && view.tabId
  ))
  const from = pagesOf(before).findIndex((view) => view.key === moved.key)
  const to = pagesOf(after).findIndex((view) => view.key === moved.key)
  if (from < 0 || to < 0 || from === to) return null
  return { threadId: moved.threadId, tabId: moved.tabId, from, to }
}

/**
 * Keeps outbound browser-tab reorders synchronized with the main process while preventing late
 * IPC replies from overwriting newer drags and restoring backend order on failure.
 */
export function createBrowserTabOrderSync() {
  const latestSeqByThread = new Map()
  const inFlightByThread = new Map()
  return {
    isPending(threadId = '') {
      return inFlightByThread.has(String(threadId || ''))
    },
    syncMove(move, { getBrowserApi, receivePreviewState, restoreOrder, onError } = {}) {
      if (!move) return Promise.resolve(null)
      const threadId = String(move.threadId || '')
      const seq = (latestSeqByThread.get(threadId) || 0) + 1
      latestSeqByThread.set(threadId, seq)
      const browser = typeof getBrowserApi === 'function' ? getBrowserApi() : null
      if (typeof browser?.tab !== 'function') return Promise.resolve(null)
      inFlightByThread.set(threadId, seq)
      let request
      try {
        request = Promise.resolve(browser.tab(threadId, 'move', move.tabId, move.to))
      } catch (error) {
        request = Promise.reject(error)
      }
      return request
        .then((result) => {
          if (latestSeqByThread.get(threadId) !== seq) return null
          inFlightByThread.delete(threadId)
          if (!result?.ok) {
            if (result?.state) receivePreviewState?.(result.state)
            restoreOrder?.(threadId, result?.state || null)
            onError?.(result?.error || 'browser_preview_failed')
            return null
          }
          if (result.state) {
            receivePreviewState?.(result.state)
            restoreOrder?.(threadId, result.state)
          }
          return result
        })
        .catch((error) => {
          if (latestSeqByThread.get(threadId) !== seq) return null
          inFlightByThread.delete(threadId)
          restoreOrder?.(threadId, null)
          onError?.(error?.message || String(error || 'browser_preview_failed'))
          return null
        })
    },
  }
}

/**
 * Each page of a thread's browser is its own panel tab. Once the Browser is in the panel, its
 * tabs follow the browser's pages: a new page adds a tab, a closed page drops it, order syncs
 * within the thread's browser slots, and the page that comes into use (the agent's or the user's)
 * takes the front. Returns the same dock when nothing changes.
 */
export function reconcileBrowserPageViews(dock, { threadId = '', state = null, previousActiveId = 0, syncOrder = true } = {}) {
  const own = (current) => current.views.filter((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === threadId)
  if (!threadId || !state || own(dock).length === 0) return dock
  const pages = state.open ? (Array.isArray(state.tabs) ? state.tabs : []) : []
  let next = dock

  if (pages.length === 0) {
    // The browser closed: its page tabs go; a Browser waiting for its first page stays.
    for (const view of own(next)) if (view.tabId) next = closeChatCompanionView(next, view.key)
    return sameDock(next, dock) ? dock : next
  }

  const active = pages.find((page) => page.active) || pages[0]
  // The Browser opened before it had a page becomes the page in use, where it was.
  const blank = own(next).find((view) => !view.tabId)
  if (blank) {
    const page = own(next).some((view) => view.tabId === active.id) ? null : createPreviewCompanionView({ threadId, tabId: active.id })
    next = page
      ? {
        views: next.views.map((view) => (view.key === blank.key ? { ...page, area: view.area } : view)),
        activeKey: next.activeKey === blank.key ? page.key : next.activeKey,
        areaKeys: Object.fromEntries(Object.entries(next.areaKeys || {}).map(([area, key]) => [area, key === blank.key ? page.key : key])),
      }
      : closeChatCompanionView(next, blank.key)
  }

  // New pages join in the browser's order; only the page in use comes to the front.
  const focus = { activeKey: next.activeKey, areaKeys: next.areaKeys }
  let added = false
  for (const page of pages) {
    if (own(next).some((view) => view.tabId === page.id)) continue
    next = openChatCompanionView(next, createPreviewCompanionView({ threadId, tabId: page.id }))
    added = true
  }
  if (added) next = { ...next, ...focus, areaKeys: { ...next.areaKeys, ...focus.areaKeys } }

  const open = new Set(pages.map((page) => page.id))
  for (const view of own(next)) if (view.tabId && !open.has(view.tabId)) next = closeChatCompanionView(next, view.key)

  if (syncOrder) next = reorderThreadBrowserSlots(next, threadId, pages)

  const activeView = own(next).find((view) => view.tabId === active.id)
  if (activeView && active.id !== previousActiveId) next = openChatCompanionView(next, activeView)
  return sameDock(next, dock) ? dock : next
}
