import { isAwaitingReattach } from './chat/live-turn-reattach.mjs'
import { isThreadHistoryUnchanged } from './chat/thread-history-cursor.mjs'

// Which timeline load of each thread is the newest, so an older answer never lands, and how the
// stored history is read: whole, or only past where the held history ends.
const EMPTY_TIMELINE_REQUEST_KEY = '__empty__'
const TIMELINE_PAGE_SIZE = 1000

let timelineRequestSequence = 0
let timelineRequestsInFlight = 0
export const latestTimelineRequestByThread = new Map()

function normalizeId(value) {
  const id = String(value ?? '').trim()
  return id || null
}

export function beginTimelineRequest(threadId) {
  const key = normalizeId(threadId) || EMPTY_TIMELINE_REQUEST_KEY
  const token = ++timelineRequestSequence
  latestTimelineRequestByThread.set(key, token)
  timelineRequestsInFlight += 1
  return { key, token }
}

export function isCurrentTimelineRequest(request) {
  return latestTimelineRequestByThread.get(request?.key) === request?.token
}

export function finishTimelineRequest() {
  timelineRequestsInFlight = Math.max(0, timelineRequestsInFlight - 1)
  return timelineRequestsInFlight > 0
}

export async function loadWholeTimeline(threadId, request = null) {
  const tid = normalizeId(threadId)
  if (!tid) return []
  const workspaceApi = window?.addom?.workspace
  if (!workspaceApi || typeof workspaceApi.listTimeline !== 'function') return []

  // Every stored event is loaded: a turn rebuilt from part of its events loses its prompt and
  // undercounts its steps. Display limits apply to the rows built from them, not to the events.
  const allEvents = []
  let afterEventId = 0
  for (;;) {
    if (request && !isCurrentTimelineRequest(request)) return allEvents
    const page = await workspaceApi.listTimeline(tid, {
      limit: TIMELINE_PAGE_SIZE,
      ...(afterEventId > 0 ? { afterEventId } : {}),
    })
    const safePage = Array.isArray(page) ? page : []
    if (safePage.length === 0) break
    for (const event of safePage) allEvents.push(event)
    const lastEventId = Number(safePage[safePage.length - 1]?.eventId || 0)
    if (safePage.length < TIMELINE_PAGE_SIZE || lastEventId <= afterEventId) break
    afterEventId = lastEventId
  }
  return allEvents
}

// A thread still holding the history it loaded last asks only for rows after it; when nothing
// came or changed, the thread is shown as held, without loading or rebuilding it. Returns null
// when there is nothing to check, so a first load asks for the history without waiting a tick.
export function checkHeldHistory(threadId, chat, request) {
  const cursor = chat.getThreadHistoryCursor(threadId)
  const workspaceApi = window?.addom?.workspace
  if (!cursor || isAwaitingReattach(threadId) || typeof workspaceApi?.listTimeline !== 'function') return null
  // A single probe page cannot cover a tail that is already at least one page long; skip straight
  // to the full load instead of paying for a doomed probe first.
  if (Number(cursor.tailEventCount || 0) >= TIMELINE_PAGE_SIZE) return null
  return Promise.resolve(workspaceApi.listTimeline(threadId, { limit: TIMELINE_PAGE_SIZE, afterEventId: cursor.resumeAfter }))
    .then((rows) => isCurrentTimelineRequest(request) && isThreadHistoryUnchanged(cursor, Array.isArray(rows) ? rows : null))
}
