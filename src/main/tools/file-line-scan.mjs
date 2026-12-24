// Line-level views of a streamed text file: a range collector for ranged read_file and a matcher
// for grep_file and search_code. Both take raw UTF-8 chunks that the caller has already checked.

// A line is matched whole, as ripgrep matches lines, so anchors and spans keep their meaning. A
// longer line is not held: it is reported as not searched instead of being matched in pieces.
export const MATCH_LINE_MAX_BYTES = 16 * 1_048_576

export const STOP_LINE_SCAN = Symbol('stop line scan')

// Length of the longest prefix that ends on a complete UTF-8 character.
export function utf8PrefixEnd(bytes) {
  let lead = bytes.length - 1
  while (lead >= 0 && (bytes[lead] & 0xC0) === 0x80) lead -= 1
  if (lead < 0) return 0
  const byte = bytes[lead]
  const size = byte < 0x80 ? 1 : byte >= 0xF0 ? 4 : byte >= 0xE0 ? 3 : 2
  return lead + size <= bytes.length ? bytes.length : lead
}

// Characters are code points: every byte that does not continue a UTF-8 sequence starts one.
function countUtf8Characters(bytes) {
  let count = 0
  for (let index = 0; index < bytes.length; index += 1) if ((bytes[index] & 0xC0) !== 0x80) count += 1
  return count
}

// Index of the byte that starts character number `skip` (0-based), or -1 when the bytes run out first.
function skipUtf8Characters(bytes, skip) {
  let left = skip
  for (let index = 0; index < bytes.length; index += 1) {
    if ((bytes[index] & 0xC0) === 0x80) continue
    if (left === 0) return index
    left -= 1
  }
  return -1
}

export function countCharacters(text, end = text.length) {
  let count = 0
  for (let index = 0; index < end; index += 1) {
    const unit = text.charCodeAt(index)
    if (unit < 0xDC00 || unit > 0xDFFF) count += 1
  }
  return count
}

// A prefix of at most `limit` UTF-16 units that never ends inside a surrogate pair.
export function characterSafePrefix(text, limit) {
  const end = Math.min(text.length, Math.max(0, limit))
  const unit = text.charCodeAt(end - 1)
  return text.slice(0, end > 0 && end < text.length && unit >= 0xD800 && unit <= 0xDBFF ? end - 1 : end)
}

// Keeps only the requested lines' bytes, within maxBytes. A line that does not fit is left for the
// continuation, except the first one, which is kept cut at a character boundary. On the start line,
// the characters before startColumn are skipped and the line's length in characters is counted.
export function createLineRangeCollector({ startLine, lastWanted, startColumn = 1, maxBytes }) {
  const lines = []
  let lineNumber = 1
  let parts = []
  let keptBytes = 0
  let restBytes = 0
  let used = 0
  let stopped = false
  let skipLeft = startColumn - 1
  // Skipping lasts until the byte that starts the wanted character, so a character split across
  // chunks never leaves its trailing bytes behind.
  let skipping = startColumn > 1
  let startLineCharacters = 0
  let sawAnyBytes = false
  let endsWithNewline = false

  const wanted = () => !stopped && lineNumber >= startLine && lineNumber <= lastWanted
  const keep = (input) => {
    if (!wanted()) return
    let segment = input
    if (lineNumber === startLine) {
      startLineCharacters += countUtf8Characters(segment)
      if (skipping) {
        const at = skipUtf8Characters(segment, skipLeft)
        if (at === -1) {
          skipLeft -= countUtf8Characters(segment)
          segment = segment.subarray(segment.length)
        } else {
          skipLeft = 0
          skipping = false
          segment = segment.subarray(at)
        }
      }
    }
    restBytes += segment.length
    const room = maxBytes - used - keptBytes
    if (room <= 0) return
    const part = Buffer.from(segment.subarray(0, room))
    parts.push(part)
    keptBytes += part.length
  }
  const endLine = () => {
    if (wanted()) {
      const bytes = Buffer.concat(parts)
      const line = { number: lineNumber, bytes, truncated: false }
      // Still skipping at the line's end means no character starts at startColumn.
      if (lineNumber === startLine) Object.assign(line, { characters: startLineCharacters, columnPastEnd: skipping })
      if (restBytes === bytes.length) {
        lines.push(line)
        used += bytes.length
      } else if (lines.length === 0) {
        lines.push({ ...line, bytes: bytes.subarray(0, utf8PrefixEnd(bytes)), truncated: true })
        stopped = true
      } else {
        stopped = true
      }
    }
    lineNumber += 1
    parts = []
    keptBytes = 0
    restBytes = 0
  }

  return {
    push(chunk) {
      if (chunk.length === 0) return
      sawAnyBytes = true
      endsWithNewline = chunk[chunk.length - 1] === 0x0A
      let from = 0
      for (let newline = chunk.indexOf(0x0A, from); newline !== -1; newline = chunk.indexOf(0x0A, from)) {
        keep(chunk.subarray(from, newline))
        endLine()
        from = newline + 1
      }
      keep(chunk.subarray(from))
    },
    finish() {
      // A trailing newline terminates the last line rather than starting an extra empty line.
      if (sawAnyBytes && endsWithNewline) {
        return { lines, totalLines: lineNumber - 1 }
      }
      const totalLines = sawAnyBytes ? lineNumber : 0
      if (sawAnyBytes) endLine()
      return { lines, totalLines }
    },
  }
}

// Calls onLine for every line with its number, its first maxDisplayChars UTF-16 units (cut on a
// character boundary), its length in characters and the 1-indexed character column of the first
// regex match (0 when none). A line over MATCH_LINE_MAX_BYTES has unsearched: true and no match.
// onLine may throw STOP_LINE_SCAN to end the scan early.
export function createLineMatcher({ regex, maxDisplayChars, onLine }) {
  let lineNumber = 1
  let parts = []
  let heldBytes = 0
  // Set once the line outgrows the limit: its display prefix and running character count.
  let overflow = null

  const add = (segment) => {
    if (segment.length === 0) return
    if (overflow) {
      overflow.characters += countUtf8Characters(segment)
      return
    }
    if (heldBytes + segment.length <= MATCH_LINE_MAX_BYTES) {
      parts.push(Buffer.from(segment))
      heldBytes += segment.length
      return
    }
    // Every character is at most 4 bytes, so this head holds the whole display prefix.
    const bytes = Buffer.concat([...parts, segment])
    const head = bytes.subarray(0, Math.min(bytes.length, maxDisplayChars * 4))
    overflow = {
      display: characterSafePrefix(head.subarray(0, utf8PrefixEnd(head)).toString('utf8'), maxDisplayChars),
      characters: countUtf8Characters(bytes),
    }
    parts = []
    heldBytes = 0
  }
  const endLine = () => {
    let line
    if (overflow) {
      line = { number: lineNumber, display: overflow.display, cut: true, characters: overflow.characters, matchColumn: 0, unsearched: true }
    } else {
      const text = (parts.length === 1 ? parts[0] : Buffer.concat(parts)).toString('utf8')
      const display = characterSafePrefix(text, maxDisplayChars)
      regex.lastIndex = 0
      const match = regex.exec(text)
      line = { number: lineNumber, display, cut: display.length < text.length, characters: countCharacters(text),
        matchColumn: match ? countCharacters(text, match.index) + 1 : 0 }
    }
    lineNumber += 1
    parts = []
    heldBytes = 0
    overflow = null
    onLine(line)
  }

  return {
    get lineNumber() { return lineNumber },
    push(chunk) {
      let from = 0
      for (let newline = chunk.indexOf(0x0A, from); newline !== -1; newline = chunk.indexOf(0x0A, from)) {
        add(chunk.subarray(from, newline))
        endLine()
        from = newline + 1
      }
      add(chunk.subarray(from))
    },
    finish() {
      endLine()
    },
  }
}

// A cut line ends with a note naming its length and where read_file continues it: at the first
// match when that lies past the cut, otherwise right after the shown part.
export function describeCutLine(line, text = line.display) {
  if (!line.cut) return text
  const shownCharacters = countCharacters(line.display)
  const [label, column] = line.matchColumn > shownCharacters ? ['first match', line.matchColumn] : ['rest', shownCharacters + 1]
  return `${text} [line cut at ${shownCharacters} of ${line.characters} characters; ${label}: read_file start_line=${line.number} start_column=${column}]`
}
