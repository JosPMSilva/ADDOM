import { executionNoteAnchors, isToolResultRow } from '../../api-clients/openai-turn-instructions.mjs'
import { isHistoryExecutionContext } from '../../../common/chat/history-execution-context.mjs'

// Notes keep the place of their event on every route, as they do before a checkpoint: a note moved
// to the front changes the start of the request, so the whole history is read again without the
// cache. Most routes send the row in place; the Anthropic adapter sends it as a user row in place
// and the Gemini adapter joins it to the user row that follows it. OpenAI has its own placement.

const isInstruction = row => ['system', 'developer'].includes(row?.role)
const closesBatch = row => isToolResultRow(row) || row?.addomContext?.kind === 'tool_recovery_note'
const eventId = row => Number(row?.addomHistory?.sourceEventId) || 0
// After a checkpoint each new note joins the history at a place fixed by its
// own source event and the rows recorded before it, never by a later row, the
// active turn or the end of a turn, so a request only appends to the one
// before it. A note follows the replayed row of its event (or the last earlier
// one), stepping past the results that close that batch. Notes at one place
// keep their event order. A note with no such place follows the checkpoint
// (`after`). Notes recorded without a source event (a turn that ended on its
// request) keep the end of their turn.
export function placeChronologicalContext(rows, { after = null, coveredThroughEventId = 0 } = {}) {
  const catalog = rows.indexOf(after), first = rows.findIndex(row => !isInstruction(row))
  const start = catalog >= 0 ? catalog : (first >= 0 ? first : rows.length) - 1
  const replayed = (row, index) => index > start && !isInstruction(row) && eventId(row) > coveredThroughEventId
  const following = (origin, inclusive) => {
    let at = rows.findLastIndex((row, index) => replayed(row, index) && (inclusive ? eventId(row) <= origin : eventId(row) < origin))
    if (at >= 0) while (closesBatch(rows[at + 1])) at++
    return at
  }
  const slots = new Map()
  const put = (at, row, key) => slots.set(at, [...(slots.get(at) || []), { row, key }])
  const legacy = new Map([...executionNoteAnchors(rows, { keep: row => !eventId(row), closes: closesBatch })]
    .flatMap(([at, notes]) => notes.map(row => [row, at])))
  let notes = 0
  for (const row of rows) {
    if (!isHistoryExecutionContext(row) || !eventId(row) && !legacy.has(row)) continue
    const at = eventId(row) ? following(eventId(row), true) : legacy.get(row)
    put(at >= 0 ? at : start, row, eventId(row) || eventId(rows[at]))
    notes++
  }
  const moved = new Set([...slots.values()].flat().map(entry => entry.row))
  const placed = at => (slots.get(at) || []).sort((a, b) => a.key - b.key).map(entry => entry.row)
  const out = [...placed(-1), ...rows.flatMap((row, index) => [...(moved.has(row) ? [] : [row]), ...placed(index)])]
  return { rows: out, notes }
}
