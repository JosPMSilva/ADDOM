// Files a turn has read only in part, and where each read stopped. A compaction can fall between two chunk reads of one file;
// afterwards the model may treat the file as read in full. ADDOM runs the read tools, so it knows
// the position and states it again from here: in the Turn State block. Positions come from ADDOM's own result formats, never from text
// the user wrote.
import path from 'node:path'
import { parseRangeViewHeader } from '../tools/file-tools-history-and-find.mjs'
import { parseStoredResultRange } from '../tools/tool-result-retrieval-tool.mjs'

export const READ_PROGRESS_MAX_LISTED = 5
const MAX_TRACKED_TURNS = 64
const turns = new Map()

const turnKey = (threadId, turnId) => `${threadId}\u0000${turnId}`
// One key per file however the model spelled its path.
const fileKey = (projectRoot, filePath) => {
  const resolved = path.resolve(String(projectRoot || ''), String(filePath || ''))
  return `file:${process.platform === 'win32' ? resolved.toLowerCase() : resolved}`
}

function turnState(threadId, turnId, create) {
  if (!threadId || !turnId) return null
  const key = turnKey(threadId, turnId)
  let state = turns.get(key)
  if (!state && create) {
    state = { reads: new Map(), handles: new Map(), sequence: 0 }
    turns.set(key, state)
    while (turns.size > MAX_TRACKED_TURNS) turns.delete(turns.keys().next().value)
  }
  return state || null
}

// Covered ranges are half-open [start, end), merged.
function addRange(ranges, start, end) {
  if (!(end > start)) return ranges
  const merged = []
  let next = [start, end]
  for (const range of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (range[1] < next[0] || range[0] > next[1]) merged.push(range)
    else next = [Math.min(range[0], next[0]), Math.max(range[1], next[1])]
  }
  merged.push(next)
  return merged.sort((a, b) => a[0] - b[0])
}

const firstGap = (ranges, total) => {
  let cursor = 0
  for (const [start, end] of ranges) {
    if (start > cursor) return cursor
    cursor = Math.max(cursor, end)
  }
  return cursor < total ? cursor : null
}

function record(state, key, { label, unit, total, start, end, handle = '' }) {
  if (!state) return
  const previous = state.reads.get(key)
  const sameScale = previous && previous.unit === unit && previous.total === total
  const ranges = addRange(sameScale ? previous.ranges : [], start, end)
  if (firstGap(ranges, total) === null) {
    state.reads.delete(key)
    return
  }
  state.reads.set(key, { label, unit, total, ranges, handle: handle || (sameScale ? previous.handle : ''), sequence: ++state.sequence })
}

function recordBudgetHeadTruncation({ threadId, turnId, projectRoot, filePath, result, truncation, continueOffset }) {
  const handle = String(truncation?.persistedOutputHandle || '')
  if (!(truncation?.truncated === true && truncation.previewDirection === 'head' && handle && Number.isSafeInteger(continueOffset))) {
    return false
  }
  const total = Array.from(result).length
  const shown = Math.min(total, Math.max(0, continueOffset))
  const state = turnState(threadId, turnId, true)
  if (!state) return false
  const key = fileKey(projectRoot, filePath)
  state.handles.set(handle, { key, label: filePath })
  record(state, key, { label: filePath, unit: 'char', total, start: 0, end: shown, handle })
  return true
}

// Called for every recorded tool result. `result` is the tool's own output; `truncation` is the
// result budget's metadata when the model got only the head of it.
export function noteToolReadProgress({ threadId = '', turnId = '', projectRoot = '', toolName = '', input = {}, result = '',
  truncation = null, continueOffset = null, changedFilePaths = [], isError = false } = {}) {
  // A file ADDOM's own tools changed is no longer covered by what was shown of it before.
  const changed = (Array.isArray(changedFilePaths) ? changedFilePaths : []).filter(Boolean)
  if (changed.length > 0) {
    const state = turnState(threadId, turnId, false)
    for (const filePath of changed) state?.reads.delete(fileKey(projectRoot, filePath))
  }
  if (isError || typeof result !== 'string') return
  const name = String(toolName || '')
  if (name === 'read_file') {
    const filePath = String(input?.path || '').trim()
    if (!filePath) return
    const targeted = input?.start_line != null || input?.end_line != null || input?.start_column != null
      || (typeof input?.symbol === 'string' && input.symbol.trim().length > 0) || input?.anchor_line != null
    if (targeted) {
      if (recordBudgetHeadTruncation({ threadId, turnId, projectRoot, filePath, result, truncation, continueOffset })) {
        return
      }
      // Deliberate symbol, anchor_line, or explicit bounded reads are complete targeted
      // inspections, not accidentally cut reads. Track read progress only when the output
      // stopped short of the file/requested end (via trailing footer) OR when updating an
      // already-tracked partial read so completing it clears it from Turn State.
      const range = parseRangeViewHeader(result)
      if (!range) return
      const key = fileKey(projectRoot, range.path)
      const alreadyTracked = Boolean(turnState(threadId, turnId, false)?.reads.has(key))
      if (range.cutShort || alreadyTracked) {
        record(turnState(threadId, turnId, true), key, { label: range.path, unit: 'line',
          total: range.totalLines, start: range.startLine - 1, end: range.endLine })
      }
      return
    }
    if (recordBudgetHeadTruncation({ threadId, turnId, projectRoot, filePath, result, truncation, continueOffset })) {
      return
    }
    // A whole file read finishes any earlier partial read of it.
    const state = turnState(threadId, turnId, false)
    if (state) state.reads.delete(fileKey(projectRoot, filePath))
    return
  }
  if (name === 'read_tool_result' && input?.handle && !input?.query) {
    const range = parseStoredResultRange(result)
    if (!range) return
    const handle = String(input.handle)
    const state = turnState(threadId, turnId, true)
    const owner = state.handles.get(handle) || { key: `handle:${handle}`, label: `stored result ${handle}` }
    record(state, owner.key, { label: owner.label, unit: 'char', total: range.totalChars, start: range.start, end: range.end, handle })
  }
}

export function listUnfinishedReads({ threadId = '', turnId = '' } = {}) {
  const state = turnState(threadId, turnId, false)
  if (!state) return []
  return [...state.reads.values()].sort((a, b) => b.sequence - a.sequence).map(entry => {
    const next = firstGap(entry.ranges, entry.total)
    const covered = entry.ranges.map(([start, end]) => entry.unit === 'line' ? `${start + 1}-${end}` : `${start}-${end}`).join(', ')
    return { label: entry.label, unit: entry.unit, total: entry.total, covered, next, handle: entry.handle }
  })
}

// A status, not an instruction: it says what was shown, so the model does not take it as an order
// to read whole logs it opened only for their start. Each tool result already says where the next
// unread line or character is; the block names the files only.
function describe(entry) {
  return `${entry.label}: shown in part.`
}

export const READ_STATUS_HEADER = 'Read status (from ADDOM): files shown only in part in this turn.'

// The Turn State lines. Empty when every read this turn is complete. File names only, sorted, so
// the lines change only when a file starts or finishes being read in part: every route keeps
// earlier Turn State copies in its request or chain, and a position that moved each round would
// need a new copy each round.
export function renderUnfinishedReads({ threadId = '', turnId = '' } = {}) {
  const entries = listUnfinishedReads({ threadId, turnId })
  if (entries.length === 0) return ''
  const shown = entries.slice(0, READ_PROGRESS_MAX_LISTED)
  return [
    READ_STATUS_HEADER,
    ...[...shown].sort((a, b) => a.label.localeCompare(b.label)).map(entry => `- ${describe(entry)}`),
    ...(entries.length > shown.length ? [`- and ${entries.length - shown.length} more.`] : []),
  ].join('\n')
}

export function resetTurnReadProgressForTests() {
  turns.clear()
}
