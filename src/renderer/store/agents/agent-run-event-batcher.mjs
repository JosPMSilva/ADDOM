// Helper agents stream many small events. They are held for a short window and applied to the
// store as one batch, so the window renders once per window instead of once per event. Order is kept.
export const AGENT_EVENT_BATCH_MS = 40

export function createAgentEventBatcher({
  applyBatch,
  windowMs = AGENT_EVENT_BATCH_MS,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timer) => clearTimeout(timer),
} = {}) {
  if (typeof applyBatch !== 'function') throw new TypeError('applyBatch is required')
  let queued = []
  let timer = null

  function flush() {
    if (timer !== null) clearTimer(timer)
    timer = null
    const batch = queued
    queued = []
    if (batch.length > 0) applyBatch(batch)
  }

  function push(event) {
    queued.push(event)
    if (timer === null) timer = setTimer(flush, windowMs)
  }

  return Object.freeze({ flush, push })
}
