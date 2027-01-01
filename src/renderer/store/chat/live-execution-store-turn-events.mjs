import { normalizeLiveExecutionId as normalizeId, normalizeLiveExecutionNumber as normalizeNumber } from './live-execution-store-normalizers.mjs'

const EVENT_KIND_PRIORITY = Object.freeze({
  transport: 1,
  tool_start: 2,
  tool_progress: 3,
  reasoning: 4,
  compaction: 5,
  file_change: 6,
  usage: 7,
  tool_output: 8,
  tool_result: 9,
  warning: 10,
  error: 11,
})

// Time, then sequence, then kind. Equal events keep their current order.
const turnEventSortKey = (event) => [normalizeNumber(event?.createdAt, 0), Number(event?.sequence || event?.activity?.sequence || 0) || 0,
  EVENT_KIND_PRIORITY[String(event?.kind || '').trim().toLowerCase()] || 99]
function compareTurnEvents(left, right) {
  const [a, b] = [turnEventSortKey(left), turnEventSortKey(right)]
  return (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2])
}

export function upsertTurnEvent(turn, event) {
  const eventId = normalizeId(event?.id)
  if (!eventId) return
  const existing = turn.eventsById[eventId]
  const previousLastId = turn.eventOrder[turn.eventOrder.length - 1]
  if (!existing && !turn.eventOrder.includes(eventId)) turn.eventOrder.push(eventId)
  turn.eventsById[eventId] = existing
    ? {
        ...existing,
        ...event,
        id: eventId,
        createdAt: normalizeNumber(existing.createdAt, Date.now()),
        updatedAt: normalizeNumber(event.updatedAt, Date.now()),
      }
    : {
        ...event,
        id: eventId,
        createdAt: normalizeNumber(event.createdAt, Date.now()),
        updatedAt: normalizeNumber(event.updatedAt, Date.now()),
      }
  // A new event that sorts at or after the last one is already in place: skip the full sort. So is an update
  // (a streamed delta) that keeps the three keys the order is sorted by.
  const stored = turn.eventsById[eventId]
  if (existing && compareTurnEvents(existing, stored) === 0) return
  if (!existing && previousLastId && compareTurnEvents(turn.eventsById[previousLastId], stored) <= 0) return
  if (!existing && !previousLastId) return
  // Array.prototype.sort is stable, so equal events keep their current order.
  turn.eventOrder.sort((leftId, rightId) => compareTurnEvents(turn.eventsById[leftId], turn.eventsById[rightId]))
}
