// xterm parses writes in order and answers queries while it parses them. Every write is queued
// with the session its replies belong to, and the head of the queue is the write being parsed.
// A replay belongs to none: its queries were answered when they first arrived.
export function createTerminalWriteState() {
  return { pending: [] }
}

// The session a reply generated now is for: '' drops it, null means no write is being parsed.
export function readParsedWriteReplyTarget(writeState = null) {
  const pending = writeState?.pending
  return Array.isArray(pending) && pending.length > 0 ? pending[0] : null
}

export function writeTerminalOutput(terminal, data = '', writeState = null, { replyTo = '' } = {}) {
  const nextData = String(data || '')
  if (!nextData) return
  if (!Array.isArray(writeState?.pending)) {
    terminal.write(nextData)
    return
  }
  writeState.pending.push(String(replyTo || ''))
  terminal.write(nextData, () => {
    writeState.pending.shift()
  })
}

// reset() clears the screen at once, while earlier writes may still wait to be parsed: they
// would be drawn on the next screen, and their queries answered from it. Queued behind them,
// the reset follows what they drew.
export function resetTerminalOutput(terminal, writeState = null) {
  if (!Array.isArray(writeState?.pending) || writeState.pending.length === 0) {
    terminal.reset()
    return
  }
  writeState.pending.push('')
  terminal.write('', () => {
    writeState.pending.shift()
    terminal.reset()
  })
}

function readOutputPosition(position = null) {
  const end = Number(position?.endOffset)
  if (!Number.isFinite(end) || end < 0) return null
  return { end, epoch: Number(position?.epoch) || 0 }
}

// Returns the text that was appended since the last sync, or null when the output was replaced.
// The store's positions say exactly how many characters arrived, so a kept tail that rolls past
// its limit still yields a plain append.
export function resolveAppendedTerminalOutput({ prior = '', next = '', priorPosition = null, nextPosition = null } = {}) {
  const from = readOutputPosition(priorPosition)
  const to = readOutputPosition(nextPosition)
  if (from && to) {
    if (from.epoch !== to.epoch) return null
    const added = to.end - from.end
    if (added < 0 || added > next.length) return null
    const kept = next.slice(0, next.length - added)
    if (!prior.endsWith(kept)) return null
    return next.slice(next.length - added)
  }
  if (next === prior) return ''
  if (prior && next.startsWith(prior)) return next.slice(prior.length)
  return null
}

export function syncTerminalOutputSafely(terminal, {
  prior = '',
  next = '',
  priorPosition = null,
  nextPosition = null,
  inputReplayState = null,
  replyTo = '',
} = {}) {
  const priorText = String(prior || '')
  const nextText = String(next || '')
  if (!nextText) {
    if (priorText) resetTerminalOutput(terminal, inputReplayState)
    return ''
  }
  const appended = resolveAppendedTerminalOutput({ prior: priorText, next: nextText, priorPosition, nextPosition })
  if (appended !== null) {
    // New output is live, so its queries get answered: after a resize the Windows ConPTY asks
    // for the cursor position and holds the shell's output until the answer arrives.
    if (appended) writeTerminalOutput(terminal, appended, inputReplayState, { replyTo })
    return nextText
  }
  resetTerminalOutput(terminal, inputReplayState)
  writeTerminalOutput(terminal, nextText, inputReplayState)
  return nextText
}
