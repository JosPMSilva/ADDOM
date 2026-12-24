import { createHash } from 'node:crypto'

const DEFAULT_MAX_CONSECUTIVE_IDENTICAL_TOOL_ROUNDS = 3

function normalizePathLike(value) {
  const normalized = String(value || '').trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase()
  if (!normalized || normalized === '/') return normalized
  return normalized.replace(/\/+$/g, '')
}

function normalizeCompactText(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function normalizePositiveInt(value, fallback = 0) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return Math.max(0, Math.round(Number(fallback || 0) || 0))
  return Math.max(0, Math.round(numeric))
}

function normalizeViewRangeFamily(input = {}, { defaultSpan = 0 } = {}) {
  const startLine = Math.max(1, normalizePositiveInt(input.start_line ?? input.startLine, 1))
  const hasEnd = input.end_line != null || input.endLine != null
  const endLine = hasEnd
    ? Math.max(startLine, normalizePositiveInt(input.end_line ?? input.endLine, startLine))
    : startLine + Math.max(0, defaultSpan)
  const span = Math.max(1, endLine - startLine + 1)
  const bucketSize = Math.max(1, Math.min(500, span))
  const midpoint = Math.floor((startLine + endLine) / 2)
  const midpointBucket = Math.floor(Math.max(0, midpoint - 1) / bucketSize)
  const spanBucket = Math.max(1, Math.round(span / 100) || 1)
  // Paging along one long line moves the column only, so each column is its own read.
  const startColumn = normalizePositiveInt(input.start_column ?? input.startColumn, 1)
  return {
    midpointBucket,
    spanBucket,
    ...(startColumn > 1 ? { startColumn } : {}),
  }
}

function stableSerialize(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .map(([key, item]) => [String(key || '').trim(), item])
      .filter(([key]) => key)
      .sort((a, b) => a[0].localeCompare(b[0]))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export function buildRepeatedToolCallBatchSignature(toolCalls = []) {
  const rows = Array.isArray(toolCalls) ? toolCalls : []
  return stableSerialize(rows.map((row) => {
    const source = row && typeof row === 'object' ? row : {}
    const input = source.input ?? source.args ?? {}
    return {
      toolName: String(source.name || source.toolName || '').trim().toLowerCase(),
      input,
    }
  }))
}

export function buildExplorationToolCallBatchSignature(toolCalls = []) {
  const rows = Array.isArray(toolCalls) ? toolCalls : []
  const normalized = rows.map((row) => {
    const source = row && typeof row === 'object' ? row : {}
    const input = source.input ?? source.args ?? {}
    const toolName = String(source.name || source.toolName || '').trim().toLowerCase()
    if (toolName === 'read_file') {
      const symbol = normalizeCompactText(input.symbol)
      const anchorLine = input.anchor_line != null ? normalizePositiveInt(input.anchor_line, 0) : 0
      const hasRange = input.start_line != null || input.end_line != null || input.start_column != null
      return {
        toolName,
        path: normalizePathLike(input.path),
        ...(symbol ? { symbol } : {}),
        ...(anchorLine > 0 ? { anchorLine } : {}),
        ...(hasRange ? normalizeViewRangeFamily(input, { defaultSpan: 249 }) : {}),
      }
    }
    if (toolName === 'file_outline') {
      return {
        toolName,
        path: normalizePathLike(input.path),
        ...(input.exported_only === true ? { exportedOnly: true } : {}),
        ...(input.symbol ? { symbol: normalizeCompactText(input.symbol) } : {}),
      }
    }
    if (toolName === 'search_code') {
      const fileExtensions = Array.isArray(input.file_extensions ?? input.fileExtensions)
        ? (input.file_extensions ?? input.fileExtensions)
          .map((item) => normalizeCompactText(item))
          .filter(Boolean)
          .sort()
        : []
      // Paging through one query's matches moves the offset, so each page is its own search.
      const offset = normalizePositiveInt(input.offset, 0)
      const glob = normalizeCompactText(input.glob)
      const outputMode = normalizeCompactText(input.output_mode)
      const contextLines = normalizePositiveInt(input.context_lines, 0)
      return {
        toolName,
        path: normalizePathLike(input.path || '.'),
        query: normalizeCompactText(input.query),
        fileExtensions,
        ...(input.literal === true ? { literal: true } : {}),
        ...(glob ? { glob } : {}),
        ...(outputMode && outputMode !== 'content' ? { outputMode } : {}),
        ...(contextLines > 0 ? { contextLines } : {}),
        ...(offset > 0 ? { offset } : {}),
      }
    }
    if (toolName === 'grep_file') {
      const contextLines = normalizePositiveInt(input.context_lines, 0)
      return {
        toolName,
        path: normalizePathLike(input.path),
        pattern: normalizeCompactText(input.pattern),
        ...(input.literal === true ? { literal: true } : {}),
        ...(contextLines > 0 ? { contextLines } : {}),
      }
    }
    return null
  }).filter(Boolean)
  return stableSerialize(normalized)
}

export function resetRepeatedToolCallState(state = null) {
  if (!state || typeof state !== 'object') return
  state.lastSignature = ''
  state.repeatedCount = 0
  state.recent = []
}

/** A page can move on with every one of these while the action's own result reads the same, as with a Next button. */
const PAGE_MOVING_ACTIONS = new Set(['click', 'double_click', 'press', 'scroll', 'drag'])
const PAGE_MOVING_ROUNDS = 10

function movesPage(toolCalls) {
  return toolCalls.some((row) => {
    const outer = row?.input ?? row?.args ?? {}
    const wrapped = row?.name === 'call_tool'
    const name = wrapped ? outer.name : row?.name
    return name === 'browser_action' && PAGE_MOVING_ACTIONS.has((wrapped ? outer.arguments : outer)?.action)
  })
}

// What differs between two runs of a command that did the same: durations, clock times, dates and process ids.
// Every other number, such as a percentage or a count of failed tests, can be progress.
const COMMAND_TIMINGS = new RegExp([
  String.raw`(?:duration|elapsed|took)\w*[^\d\n\\]{0,4}[\d.,]+`,
  String.raw`\bpid\W{0,3}\d+`,
  String.raw`\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?)?`,
  String.raw`\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?`,
  String.raw`\d+m ?\d+(?:[.,]\d+)?s\b`,
  String.raw`\d+(?:[.,]\d+)?\s?(?:ms|[µu]s|ns|s|secs?|seconds?|mins?|minutes?)\b`,
  String.raw`\d{10,}`,
].join('|'), 'gi')

/**
 * What a batch's calls returned, as the model read it, or undefined when that is unknown. File names made from the
 * clock differ on every run and say nothing; neither do a command's timings.
 */
function batchResult(history, { ids = [], command = false } = {}) {
  const outputs = new Map()
  for (let index = history.length - 1; index >= 0 && outputs.size < ids.length; index--) {
    for (const part of Array.isArray(history[index]?.content) ? history[index].content : []) {
      if (part?.type === 'tool-result' && ids.includes(part.toolCallId)) outputs.set(part.toolCallId, part.output)
    }
  }
  if (ids.length === 0 || outputs.size < ids.length) return undefined
  const text = JSON.stringify(ids.map((id) => outputs.get(id)))
  return createHash('sha256').update(text.replace(command ? COMMAND_TIMINGS : /\d{10,}/g, '#')).digest('hex')
}

/** The same calls, and nothing known to differ in what they returned. */
function isSameRound(a, b) {
  return a.signature === b.signature && (a.result === undefined || b.result === undefined || a.result === b.result)
}

/**
 * Counts how often the model made the same batch, or the same short cycle of batches, at the end of the turn. With the
 * turn's history, rounds whose results changed are progress and start the count again.
 */
export function recordRepeatedToolCallBatch({
  state = null,
  toolCalls = [],
  history = null,
  maxConsecutiveIdenticalRounds = DEFAULT_MAX_CONSECUTIVE_IDENTICAL_TOOL_ROUNDS,
  signatureBuilder = buildRepeatedToolCallBatchSignature,
} = {}) {
  const target = state && typeof state === 'object' ? state : {}
  const signature = typeof signatureBuilder === 'function'
    ? signatureBuilder(toolCalls)
    : buildRepeatedToolCallBatchSignature(toolCalls)
  const threshold = Math.max(2, Number(maxConsecutiveIdenticalRounds || 0) || DEFAULT_MAX_CONSECUTIVE_IDENTICAL_TOOL_ROUNDS)

  if (!signature || signature === '[]') {
    resetRepeatedToolCallState(target)
    return { signature: '', repeatedCount: 0, blocked: false, threshold }
  }

  const recent = Array.isArray(target.recent) ? target.recent : []
  const last = recent.at(-1)
  if (last?.calls && Array.isArray(history)) last.result = batchResult(history, last.calls)
  if (last) delete last.calls
  // The round before last and the last one ran the same calls: only now is it known whether they returned the same.
  if (target.repeatedCount > 1 && recent.length > 1 && !isSameRound(recent.at(-2), last)) target.repeatedCount = 1

  target.repeatedCount = target.lastSignature === signature ? (Number(target.repeatedCount) || 0) + 1 : 1
  target.lastSignature = signature
  const current = { signature, movesPage: movesPage(toolCalls), calls: {
    ids: toolCalls.map((row) => row?.id).filter(Boolean),
    command: toolCalls.some((row) => row?.name === 'run_command'),
  } }
  const pageThreshold = Math.max(threshold, PAGE_MOVING_ROUNDS)
  target.recent = [...recent, current].slice(-MAX_CYCLE_LENGTH * (pageThreshold + 1))

  const limitFor = (rounds) => rounds.some((round) => round.movesPage) ? pageThreshold : threshold
  const limit = limitFor([current])
  const cycle = target.repeatedCount >= limit ? null : repeatedCycle(target.recent, limitFor)
  const outcome = cycle
    ? { signature, repeatedCount: cycle.repeats, cycleLength: cycle.length, blocked: true, threshold: cycle.limit }
    : { signature, repeatedCount: target.repeatedCount, blocked: target.repeatedCount >= limit, threshold: limit }
  // At the limit the batch is answered with a note instead of running, and a note is not a result.
  if (outcome.blocked && outcome.repeatedCount === outcome.threshold) delete current.calls
  return outcome
}

// The same batches in the same order, again and again (A-B-A-B, A-B-C-A-B-C): Gemini CLI's loop check
// (loopDetectionService.ts, read 2026-11-14) looks for a cycle of 1 to 5 calls repeating at the tail.
// One batch repeating is the consecutive count above; this finds cycles of 2 to 5 at the same threshold.
const MAX_CYCLE_LENGTH = 5
function repeatedCycle(recent, limitFor) {
  for (let length = 2; length <= MAX_CYCLE_LENGTH; length++) {
    const pattern = recent.slice(-length)
    if (pattern.length < length || new Set(pattern.map((round) => round.signature)).size < 2) continue
    let matched = 0
    for (let index = recent.length - 1 - length; index >= 0 && isSameRound(recent[index], recent[index + length]); index--) matched++
    const repeats = Math.floor(matched / length) + 1
    const limit = limitFor(pattern)
    if (repeats >= limit) return { length, repeats, limit }
  }
  return null
}
