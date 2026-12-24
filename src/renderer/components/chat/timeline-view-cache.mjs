// What a thread's timeline looked like when it was last left: measured row heights and the
// reading position. Reopening it lays rows out at their real heights at once, and a thread left
// scrolled back opens where it was. Only the most recently left threads are kept.
export const TIMELINE_VIEW_CACHE_LIMIT = 8

const views = new Map()

export function readTimelineView(threadId) {
  const id = String(threadId || '').trim()
  const view = id ? views.get(id) : null
  if (!view) return null
  views.delete(id)
  views.set(id, view)
  return view
}

// Reads without counting as a visit (the timeline itself reads it on opening).
export function peekTimelineView(threadId) {
  return views.get(String(threadId || '').trim()) || null
}

export function saveTimelineView(threadId, { heights = {}, scrollTop = 0, atBottom = true } = {}) {
  const id = String(threadId || '').trim()
  if (!id) return
  views.delete(id)
  views.set(id, { heights, scrollTop: Math.max(0, Number(scrollTop) || 0), atBottom: atBottom !== false })
  while (views.size > TIMELINE_VIEW_CACHE_LIMIT) views.delete(views.keys().next().value)
}

export function forgetTimelineView(threadId) {
  views.delete(String(threadId || '').trim())
}

export function cachedTimelineViewIds() {
  return [...views.keys()]
}

// The scroll position the window is built from: "the end" while the timeline follows its end, so
// rows that arrive later (a thread hydrating after it opened, a reply growing) are laid out from
// the bottom and the top rows are never mounted on the way there, even while the DOM still
// reads 0 before the follow scroll lands. A reader who stopped following keeps the real offset,
// even at the end. Without a follow flag the geometry decides.
export const TIMELINE_SCROLL_AT_END = Number.POSITIVE_INFINITY

export function resolveTimelineScrollAnchor({ following = null, scrollTop = 0, scrollHeight = 0, clientHeight = 0 } = {}) {
  const top = Math.max(0, Number(scrollTop) || 0)
  if (following === true) return TIMELINE_SCROLL_AT_END
  if (following === false) return top
  return Number(scrollHeight) - Number(clientHeight) - top <= 1 ? TIMELINE_SCROLL_AT_END : top
}
