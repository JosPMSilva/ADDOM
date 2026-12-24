// Streamed text arrives from providers and commands in many small pieces, each an IPC message and a
// renderer update. This sender holds a streamed piece for a short window and joins the pieces that
// follow it into one message when they belong to the same stream (same channel, same fields apart
// from the text, its sequence and its time). Order is kept: any other message first sends what is
// held, so nothing overtakes a held piece and no piece overtakes a later event.
export const STREAM_COALESCE_WINDOW_MS = 32
export const STREAM_COALESCE_MAX_CHARS = 16_384

const COALESCED_CHANNELS = new Set(['chat:chunk', 'chat:reasoning-chunk', 'chat:tool-output'])
const VARYING_FIELDS = new Set(['chunk', 'sequence', 'emittedAt'])

function mergeKey(payload = {}) {
  const fixed = {}
  for (const key of Object.keys(payload).sort()) if (!VARYING_FIELDS.has(key)) fixed[key] = payload[key]
  return JSON.stringify(fixed)
}

function coalescible(channel, payload) {
  return COALESCED_CHANNELS.has(channel)
    && payload && typeof payload === 'object' && !Array.isArray(payload)
    && typeof payload.chunk === 'string' && payload.chunk.length > 0
    && payload.flushPending !== true
}

export function createStreamChunkCoalescer(send, {
  windowMs = STREAM_COALESCE_WINDOW_MS,
  maxChars = STREAM_COALESCE_MAX_CHARS,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let held = null
  let timer = null

  const flush = () => {
    if (timer != null) clearTimer(timer)
    timer = null
    if (!held) return
    const { channel, payload } = held
    held = null
    send(channel, payload)
  }

  const coalescedSend = (channel, payload) => {
    if (!coalescible(channel, payload)) {
      flush()
      send(channel, payload)
      return
    }
    const key = mergeKey(payload)
    // A boundary piece (a new reasoning block) starts its own message, so the renderer still sees it.
    const joins = held && held.channel === channel && held.key === key && payload.boundaryBefore !== true
      && held.payload.chunk.length + payload.chunk.length <= maxChars
    if (joins) {
      // The first piece's time (when the text started) and the last piece's sequence.
      held.payload = { ...held.payload, chunk: held.payload.chunk + payload.chunk, sequence: payload.sequence ?? held.payload.sequence }
      return
    }
    flush()
    held = { channel, key, payload: { ...payload } }
    timer = setTimer(flush, windowMs)
  }
  coalescedSend.flush = flush
  return coalescedSend
}
