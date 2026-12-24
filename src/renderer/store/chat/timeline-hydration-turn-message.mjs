import { mapPersistedTimelineRecordToExecutionEvents } from './timeline-execution-event-adapter.mjs'
import { reduceCanonicalExecutionEvent } from './live-execution-canonical-reducer.mjs'

// Returns the next live execution state when the record is a mid-turn user message, or null.
// Model history replays midturn_user_message chronologically from SQLite in persisted-tool-history.mjs.
export function hydrateTurnUserMessage({ event = {}, kind = '', liveExecution }) {
  if (kind !== 'midturn_user_message') return null
  let next = liveExecution
  for (const executionEvent of mapPersistedTimelineRecordToExecutionEvents(event)) {
    next = reduceCanonicalExecutionEvent(next, executionEvent)
  }
  return next
}
