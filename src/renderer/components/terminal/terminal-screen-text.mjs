/** What the terminal shows, as text: redrawn lines count once, and a line wrapped by a narrow panel is one line. */

export function getBufferLineText(buffer = null, lineIndex = 0, { keepTrailingSpaces = false } = {}) {
  const line = buffer?.getLine?.(lineIndex)
  if (!line || typeof line.translateToString !== 'function') return ''
  return line.translateToString(!keepTrailingSpaces)
}

export function extractTerminalBufferText(terminal = null, mode = 'full') {
  const buffer = terminal?.buffer?.active
  if (!buffer || typeof buffer.getLine !== 'function') return ''
  const rows = Math.max(0, Math.trunc(Number(terminal?.rows) || 0))
  const bufferLength = Math.max(0, Math.trunc(Number(buffer.length) || (Number(buffer.baseY) || 0) + rows))
  const start = mode === 'visible' ? Math.max(0, Number(buffer.viewportY) || 0) : 0
  const end = mode === 'visible' ? Math.min(bufferLength, start + (rows || bufferLength)) : bufferLength
  const lines = []
  for (let index = start; index < end; index += 1) {
    const continuesBelow = index + 1 < end && buffer.getLine(index + 1)?.isWrapped === true
    const text = getBufferLineText(buffer, index, { keepTrailingSpaces: continuesBelow })
    if (index > start && buffer.getLine(index)?.isWrapped === true) lines[lines.length - 1] += text
    else lines.push(text)
  }
  while (lines.length > 0 && !lines.at(-1).trim()) lines.pop()
  return lines.join('\n')
}

const readersBySessionId = new Map()

/** The terminal on screen offers its text, so a menu outside it sends what the user sees. */
export function offerTerminalScreenText(sessionId, read) {
  if (!sessionId || typeof read !== 'function') return () => {}
  readersBySessionId.set(sessionId, read)
  return () => {
    if (readersBySessionId.get(sessionId) === read) readersBySessionId.delete(sessionId)
  }
}

export function readTerminalScreenText(sessionId) {
  return readersBySessionId.get(sessionId)?.() || {}
}
