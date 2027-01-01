import useTurnMessageQueueStore, { turnMessageQueueReady } from '../useTurnMessageQueueStore.js'

// Live turns of this window found again after a reload, whose thread history has not loaded yet.
const threadsAwaitingReattach = new Set()
const loadedStarts = new Set()

/** The main process started this turn, so its first message is only in the stored history: that loads once, then the live turn is shown again. */
export function loadStartOfTurnFromMain(threadId = '') {
  if (loadedStarts.has(threadId)) return
  loadedStarts.add(threadId)
  threadsAwaitingReattach.add(threadId)
}

function chatApiOf(chatApi) {
  return chatApi || (typeof window !== 'undefined' ? window.addom?.chat : null) || {}
}

// Whether a thread's history must load even though the thread already shows live state: after a
// reload, its live turn is shown again only once the history is there (threadHistoryLoaded).
export function isAwaitingReattach(threadId = '') {
  return threadsAwaitingReattach.has(String(threadId || '').trim())
}

// Whether loading a thread's history keeps the live events it already shows. After a reload, a live
// turn's state comes back only once its history is here, so that history loads anyway.
export function keepsLiveThreadSession(threadId = '', chat = null) {
  return !isAwaitingReattach(threadId) && chat?.hasLiveThreadSession?.(threadId) === true
}

// Called once the window's event handlers listen. Main sends the waiting approvals again and lists
// the live turns: their unread messages go back to the card as sent to the turn, and each turn is
// shown again once its thread's history has loaded. reloadTimeline loads the open thread's history
// again, as the window may have loaded it before it knew the thread was live.
export async function reattachLiveTurnsAfterLoad({
  chatApi = null,
  queueStore = useTurnMessageQueueStore,
  queueReady = turnMessageQueueReady,
  // Read once the turns are known: the thread open then may not be the one open when this started.
  getActiveThreadId = () => '',
  reloadTimeline = null,
} = {}) {
  const api = chatApiOf(chatApi)
  if (typeof api.reattachLiveTurns !== 'function') return null
  let result = null
  try {
    result = await api.reattachLiveTurns({})
    await queueReady()
  } catch {
    return null
  }
  const store = queueStore?.getState?.()
  for (const turn of Array.isArray(result?.turns) ? result.turns : []) {
    const threadId = String(turn?.threadId || '').trim()
    if (!threadId) continue
    threadsAwaitingReattach.add(threadId)
    store?.reattachInTurn?.(threadId, turn?.unreadMessages)
  }
  const active = String(getActiveThreadId() || '').trim()
  if (active && threadsAwaitingReattach.has(active) && typeof reloadTimeline === 'function') await reloadTimeline(active)
  return result
}

// The window has just loaded this thread's history; a live turn waiting for it is shown again.
export function threadHistoryLoaded(threadId = '', chatApi = null) {
  const id = String(threadId || '').trim()
  if (!threadsAwaitingReattach.delete(id)) return false
  const api = chatApiOf(chatApi)
  void Promise.resolve(api.reattachLiveTurns?.({ threadId: id })).catch(() => {})
  return true
}
