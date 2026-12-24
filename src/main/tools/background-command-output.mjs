import { createEscapeState, removeOverwrittenFrames, stripEscapes } from '../../common/terminal/terminal-escape-text.mjs'

// The last part of what a background command printed. It can hold secrets. It is shown in the
// jobs panel and, on request, to the model; a running job's output stays in memory, and a finished
// job's tail is saved to the private job history.

export const MAX_BACKGROUND_OUTPUT_CHARS = 32_000

// Other C0 controls (tab and newline stay) and bidirectional overrides, which could disguise text.
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const UNSAFE_CHARACTERS = /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g
const CR_BEFORE_TEXT = /\r[^\n]/

/**
 * Kept text is a list of { start, text } pieces. `start` is a cursor: it only grows. When a
 * carriage return rewrites the unfinished last line, that line is removed and the new frame
 * gets fresh cursors, so a reader of what is new since its last read receives the new frame.
 */
export function createBackgroundOutput({ unavailable = false } = {}) {
  return {
    chunks: [],
    length: 0,
    nextCursor: 0,
    droppedChars: 0,
    // Per stream: the escape sequence being read, which may continue in the next chunk, and a
    // held carriage return, which the next chunk turns into a rewrite or (CR LF) a newline.
    escape: { stdout: createEscapeState(), stderr: createEscapeState() },
    // The unfinished last line, which a carriage return in the same stream may rewrite.
    openLine: { stream: '', length: 0 },
    updatedAt: null,
    closed: false,
    unavailable,
  }
}

function cleanChunk(output, stream, text, flush) {
  const state = output.escape[stream]
  let value = (state.cr ? '\r' : '') + stripEscapes(state, String(text ?? ''))
  state.cr = false
  if (flush) {
    // An escape the stream never finished is dropped, not shown as text.
    output.escape[stream] = createEscapeState()
  } else if (value.endsWith('\r')) {
    // Hold back a CR that the next chunk completes (CR LF is a plain newline).
    state.cr = true
    value = value.slice(0, -1)
  }
  return value.replace(/\r\n/g, '\n')
}

// A CR in the first line of new text (before its first newline), followed by more text,
// rewrites the line the stream left unfinished.
function rewritesOpenLine(value) {
  return CR_BEFORE_TEXT.test(value.split('\n', 1)[0])
}

function removeTail(output, count) {
  let left = Math.min(count, output.length)
  output.length -= left
  while (left > 0 && output.chunks.length) {
    const last = output.chunks[output.chunks.length - 1]
    if (last.text.length <= left) {
      left -= last.text.length
      output.chunks.pop()
    } else {
      last.text = last.text.slice(0, last.text.length - left)
      left = 0
    }
  }
}

/** Adds decoded text from one stream; flush releases what was held back (at the end of the stream). */
export function appendBackgroundOutput(output, stream, text, { flush = false, now = Date.now() } = {}) {
  if (!output || output.unavailable) return
  const key = stream === 'stderr' ? 'stderr' : 'stdout'
  const value = cleanChunk(output, key, text, flush)
  if (!value) return
  if (output.openLine.stream === key && output.openLine.length > 0 && rewritesOpenLine(value)) {
    removeTail(output, output.openLine.length)
    output.openLine.length = 0
  }
  const chunk = removeOverwrittenFrames(value)
    .replace(/\r/g, '\n')
    .replace(UNSAFE_CHARACTERS, '')
  if (!chunk) return
  output.chunks.push({ start: output.nextCursor, text: chunk })
  output.nextCursor += chunk.length
  output.length += chunk.length
  const newline = chunk.lastIndexOf('\n')
  output.openLine = newline >= 0
    ? { stream: key, length: chunk.length - newline - 1 }
    : { stream: key, length: (output.openLine.stream === key ? output.openLine.length : 0) + chunk.length }
  // Drop whole chunks from the front; only the first kept chunk is ever sliced.
  while (output.length > MAX_BACKGROUND_OUTPUT_CHARS) {
    const excess = output.length - MAX_BACKGROUND_OUTPUT_CHARS
    const first = output.chunks[0]
    if (first.text.length <= excess) {
      output.chunks.shift()
      output.length -= first.text.length
      output.droppedChars += first.text.length
    } else {
      output.chunks[0] = { start: first.start + excess, text: first.text.slice(excess) }
      output.length -= excess
      output.droppedChars += excess
    }
  }
  output.openLine.length = Math.min(output.openLine.length, output.length)
  output.updatedAt = now
}

/** A cursor that only grows, for reading what is new since a call. */
export function backgroundOutputCursor(output) {
  return output?.nextCursor || 0
}

/**
 * Output after `since` (a cursor from an earlier read), or the whole kept tail, limited to the last
 * maxChars. omittedChars counts what the caller asked for but does not get: text dropped from the
 * front of the tail, and text cut by maxChars. A rewritten progress line is not counted.
 */
export function readBackgroundOutput(output, { since, maxChars = MAX_BACKGROUND_OUTPUT_CHARS } = {}) {
  const cursor = backgroundOutputCursor(output)
  const chunks = Array.isArray(output?.chunks) ? output.chunks : []
  const from = Number.isSafeInteger(since) && since >= 0 ? Math.min(since, cursor) : 0
  const front = chunks.length ? chunks[0].start : cursor
  const wanted = chunks
    .filter((chunk) => chunk.start + chunk.text.length > from)
    .map((chunk) => chunk.text.slice(Math.max(0, from - chunk.start)))
    .join('')
  const limit = Math.max(0, Math.min(Number(maxChars) || 0, MAX_BACKGROUND_OUTPUT_CHARS))
  const shown = wanted.length > limit ? wanted.slice(wanted.length - limit) : wanted
  return {
    output: shown,
    cursor,
    omittedChars: Math.max(0, Math.min(output?.droppedChars || 0, front - from)) + (wanted.length - shown.length),
    unavailable: output?.unavailable === true,
    closed: output?.closed === true,
  }
}
