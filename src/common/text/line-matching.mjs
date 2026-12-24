// Lines of two versions of a text, paired by their content without the line ending.

const MAX_LCS_CELLS = 4_000_000

export function splitLines(content = '') {
  const text = String(content ?? '')
  return text ? text.split(/(?<=\n)/) : []
}

export function lineKey(line = '') {
  return line.endsWith('\r\n') ? line.slice(0, -2) : line.endsWith('\n') ? line.slice(0, -1) : line
}

/** Base line index -> other line index for one longest common subsequence, or null when too large. */
export function matchLines(base, other) {
  let start = 0
  while (start < base.length && start < other.length && base[start] === other[start]) start += 1
  let baseEnd = base.length
  let otherEnd = other.length
  while (baseEnd > start && otherEnd > start && base[baseEnd - 1] === other[otherEnd - 1]) {
    baseEnd -= 1
    otherEnd -= 1
  }
  const matches = new Int32Array(base.length).fill(-1)
  for (let index = 0; index < start; index += 1) matches[index] = index
  for (let offset = 0; offset < base.length - baseEnd; offset += 1) {
    matches[baseEnd + offset] = otherEnd + offset
  }
  const rows = baseEnd - start
  const cols = otherEnd - start
  if (rows === 0 || cols === 0) return matches
  if ((rows + 1) * (cols + 1) > MAX_LCS_CELLS) return null
  const width = cols + 1
  const table = new Uint32Array((rows + 1) * width)
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let col = cols - 1; col >= 0; col -= 1) {
      table[row * width + col] = base[start + row] === other[start + col]
        ? table[(row + 1) * width + col + 1] + 1
        : Math.max(table[(row + 1) * width + col], table[row * width + col + 1])
    }
  }
  let row = 0
  let col = 0
  while (row < rows && col < cols) {
    if (base[start + row] === other[start + col]) {
      matches[start + row] = start + col
      row += 1
      col += 1
    } else if (table[(row + 1) * width + col] >= table[row * width + col + 1]) {
      row += 1
    } else {
      col += 1
    }
  }
  return matches
}

/**
 * `edited` with each line the edit left alone back on the ending it has in `saved`. An editor holds one
 * ending per file, so saving a file that mixes them would otherwise change lines nobody touched.
 */
export function restoreLineEndings(saved = '', edited = '') {
  const source = String(saved ?? '')
  const text = String(edited ?? '')
  if (!source.includes('\r\n') || !/(?<!\r)\n/.test(source)) return text
  const savedLines = splitLines(source)
  const lines = splitLines(text)
  const matches = matchLines(savedLines.map(lineKey), lines.map(lineKey))
  if (!matches) return text
  matches.forEach((at, index) => {
    // The last line may have no ending on one side; the edit decides that.
    if (at >= 0 && savedLines[index].endsWith('\n') && lines[at].endsWith('\n')) lines[at] = savedLines[index]
  })
  return lines.join('')
}
