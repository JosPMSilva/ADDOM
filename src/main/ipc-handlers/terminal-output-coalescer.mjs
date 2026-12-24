// PTY output arrives in many small frames, each an IPC message and a renderer store update. Output
// frames of one session are joined for a short window (or up to a size cap) into one frame. Any other
// event of that session, or an attach that reads its buffer, first sends what is held, so the renderer
// sees events in order and an attach snapshot never overlaps a joined frame.
// A joined frame carries the session only when more than its output counters and times changed since
// the last session sent; the renderer keeps the one it has otherwise. A new subscriber resets that
// memory, so its first frame carries the session again.
export const TERMINAL_OUTPUT_WINDOW_MS = 32
export const TERMINAL_OUTPUT_MAX_CHARS = 32_768

const OUTPUT_ONLY_FIELDS = new Set(['updatedAt', 'lastActivityAt', 'outputSequence'])

function sessionKey(session) {
  if (!session || typeof session !== 'object') return ''
  const fixed = {}
  for (const [key, value] of Object.entries(session)) if (!OUTPUT_ONLY_FIELDS.has(key)) fixed[key] = value
  return JSON.stringify(fixed)
}

export function createTerminalOutputCoalescer(deliver, {
  windowMs = TERMINAL_OUTPUT_WINDOW_MS,
  maxChars = TERMINAL_OUTPUT_MAX_CHARS,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  const held = new Map()
  const sentSessionKeys = new Map()

  const remember = (eventPayload, sessionId) => {
    if (eventPayload?.type === 'closed') { sentSessionKeys.delete(sessionId); return }
    const key = sessionKey(eventPayload?.session)
    if (key) sentSessionKeys.set(sessionId, key)
  }

  const flush = (sessionId) => {
    const entry = held.get(sessionId)
    if (!entry) return
    held.delete(sessionId)
    clearTimer(entry.timer)
    // The session is read once, now; the chunk carries every joined byte.
    const { session, ...frame } = { ...entry.latest }
    const key = sessionKey(session)
    const changed = key && key !== sentSessionKeys.get(sessionId)
    if (changed) sentSessionKeys.set(sessionId, key)
    deliver({ ...frame, ...(changed ? { session } : {}), chunk: { ...entry.latest.chunk, data: entry.data } })
  }

  const push = (eventPayload = {}) => {
    const sessionId = String(eventPayload?.sessionId || '')
    if (eventPayload?.type !== 'data' || !sessionId || typeof eventPayload?.chunk?.data !== 'string') {
      if (sessionId) {
        flush(sessionId)
        remember(eventPayload, sessionId)
      }
      deliver(eventPayload)
      return
    }
    const entry = held.get(sessionId)
    if (entry && entry.data.length + eventPayload.chunk.data.length <= maxChars) {
      entry.data += eventPayload.chunk.data
      entry.latest = eventPayload
      return
    }
    if (entry) flush(sessionId)
    held.set(sessionId, {
      latest: eventPayload,
      data: eventPayload.chunk.data,
      timer: setTimer(() => flush(sessionId), windowMs),
    })
  }

  return {
    push,
    flush,
    flushAll: () => { for (const sessionId of [...held.keys()]) flush(sessionId) },
    // One session, or every session when none is named.
    resendSession: (sessionId = '') => { if (sessionId) sentSessionKeys.delete(sessionId); else sentSessionKeys.clear() },
  }
}
