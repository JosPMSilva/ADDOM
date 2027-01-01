// Above this many line pairs in the changed middle, the middle is replaced as one block.
const MAX_LINE_PAIRS = 4_000_000

const linesOf = (text) => text.match(/[^\n]*\n|[^\n]+$/g) || []

/** The parts of `before` to replace, as offsets into it, so that it becomes `after`. Whole lines, in order. */
export function changedTextParts(before = '', after = '') {
  const a = linesOf(before)
  const b = linesOf(after)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1 }
  const rows = endA - start
  const columns = endB - start
  const parts = []
  let offset = 0
  for (let i = 0; i < start; i += 1) offset += a[i].length
  const push = (fromA, toA, fromB, toB) => {
    const length = a.slice(fromA, toA).join('').length
    if (toA > fromA || toB > fromB) parts.push({ start: offset, end: offset + length, text: b.slice(fromB, toB).join('') })
    offset += length
  }
  if (rows === 0 || columns === 0 || rows * columns > MAX_LINE_PAIRS) {
    push(start, endA, start, endB)
    return parts
  }
  // Longest common run of lines, so lines between two changes stay untouched.
  const width = columns + 1
  const common = new Uint32Array((rows + 1) * width)
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      common[i * width + j] = a[start + i] === b[start + j]
        ? common[(i + 1) * width + j + 1] + 1
        : Math.max(common[(i + 1) * width + j], common[i * width + j + 1])
    }
  }
  let i = 0
  let j = 0
  let fromA = 0
  let fromB = 0
  while (i < rows && j < columns) {
    if (a[start + i] === b[start + j]) {
      push(start + fromA, start + i, start + fromB, start + j)
      offset += a[start + i].length
      i += 1
      j += 1
      fromA = i
      fromB = j
    } else if (common[(i + 1) * width + j] >= common[i * width + j + 1]) i += 1
    else j += 1
  }
  push(start + fromA, endA, start + fromB, endB)
  return parts
}

/**
 * Gives an open model new text. Only the changed lines are replaced, so the cursor, the selection, the
 * scroll position and the undo history stay. A first load, or a change of line endings, sets the whole text.
 */
export function replaceModelText(model, content) {
  const next = String(content ?? '')
  const current = String(model.getValue() ?? '')
  if (current === next) return
  const eol = model.getEOL?.()
  if (!current || !eol || typeof model.pushEditOperations !== 'function' || next.includes('\r\n') !== (eol === '\r\n')) {
    model.setValue(next)
    return
  }
  const parts = changedTextParts(current, next.replace(/\r\n|\r|\n/g, eol))
  if (!parts.length) return
  const edits = parts.map(({ start, end, text }) => {
    const from = model.getPositionAt(start)
    const to = model.getPositionAt(end)
    return { range: { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column }, text }
  })
  model.pushStackElement()
  model.pushEditOperations([], edits, () => null)
  model.pushStackElement()
}
