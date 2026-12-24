import { Terminal } from '@xterm/xterm/lib/xterm.mjs'

function geometry(value, fallback, max) {
  const number = Math.trunc(Number(value))
  return number > 0 ? Math.min(max, Math.max(2, number)) : fallback
}

// A headless terminal at the capture geometry of the first chunk. Its replies are never
// forwarded to the process or clipboard.
export function createScreenTerminal(first = {}, { cols = 80, rows = 24, windowsPtyBuildNumber = 0, reflowCursorLine = false } = {}) {
  return new Terminal({
    cols: geometry(first?.cols, geometry(cols, 80, 400), 400),
    rows: geometry(first?.rows, geometry(rows, 24, 200), 200),
    scrollback: 10_000,
    reflowCursorLine,
    ...(windowsPtyBuildNumber > 0 ? { windowsPty: { backend: 'conpty', buildNumber: windowsPtyBuildNumber } } : {}),
  })
}

// Consecutive chunks at the same geometry are parsed as one write: each write waits for a
// parser turn, and a resize must apply between the chunks it separates. `onResize` sees each
// resize as it applies.
export async function writeScreenChunks(terminal, chunks = [], { onResize = null } = {}) {
  let pending = ''
  const flush = async () => {
    if (pending) await new Promise(resolve => terminal.write(pending, resolve))
    pending = ''
  }
  for (const chunk of chunks) {
    const nextCols = geometry(chunk?.cols, terminal.cols, 400)
    const nextRows = geometry(chunk?.rows, terminal.rows, 200)
    if (nextCols !== terminal.cols || nextRows !== terminal.rows) {
      await flush()
      terminal.resize(nextCols, nextRows)
      onResize?.(nextCols, nextRows)
    }
    pending += String(chunk?.data || '')
  }
  await flush()
}

// Buffer rows up to the cursor or the last non-empty row below it. `wrapped` rows continue
// the row before them.
export function readScreenRows(terminal) {
  const buffer = terminal.buffer.active
  let last = buffer.baseY + buffer.cursorY
  for (let index = buffer.length - 1; index > last; index -= 1) {
    if (buffer.getLine(index)?.translateToString(true)) { last = index; break }
  }
  const rows = []
  for (let index = 0; index <= last; index += 1) {
    const line = buffer.getLine(index)
    rows.push({ text: line?.translateToString(true) || '', wrapped: Boolean(line?.isWrapped) })
  }
  return rows
}

export function joinScreenRows(rows = []) {
  const lines = []
  for (const row of rows) {
    if (row.wrapped && lines.length > 0) lines[lines.length - 1] += row.text
    else lines.push(row.text)
  }
  return lines
}

// Parse the captured VT stream at its capture geometry before displaying it in
// another viewport. Never forward terminal replies to the process or clipboard.
export async function terminalScreenText(chunks = [], options = {}) {
  const source = Array.isArray(chunks) ? chunks : []
  const terminal = createScreenTerminal(source[0] || {}, options)
  try {
    await writeScreenChunks(terminal, source)
    return joinScreenRows(readScreenRows(terminal)).join('\n')
  } finally {
    terminal.dispose()
  }
}
