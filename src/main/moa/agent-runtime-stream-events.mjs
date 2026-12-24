// Streamed text arrives a few characters at a time. Each delta becomes a stored event, a transcript
// row, a diagnostics row and a window update, so reasoning, commentary and assistant text are merged for up to
// 250 ms per event (one four-agent run stored 3,613 assistant-text events, about 3 MB, before this).
const BUFFERED_DELTA_KINDS = new Set(['reasoning', 'assistant_delta', 'commentary'])

function isBufferableDelta(event) {
  return BUFFERED_DELTA_KINDS.has(event?.kind)
    && event.payload?.snapshot !== true
    && typeof event.payload?.delta === 'string'
}

function continuesPending(pending, event) {
  return pending.kind === event.kind && pending.payload.presentation === event.payload.presentation
    && pending.payload.reasoningScopeId === event.payload.reasoningScopeId
    && pending.payload.reasoningSegmentId === event.payload.reasoningSegmentId
}

export function createAgentStreamEventRouter(onEvent, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let chain = Promise.resolve()
  let pendingDelta = null
  let timer = null
  function enqueue(event) {
    if (typeof onEvent !== 'function') return chain
    chain = chain.then(() => onEvent(event))
    // Preserve rejection for the owning run while handling fire-and-forget callbacks.
    void chain.catch(() => {})
    return chain
  }
  function flush() {
    if (timer !== null) clearTimer(timer)
    timer = null
    if (!pendingDelta) return chain
    const event = pendingDelta
    pendingDelta = null
    return enqueue(event)
  }
  return Object.freeze({
    route(event) {
      if (typeof onEvent !== 'function') return chain
      if (isBufferableDelta(event)) {
        if (pendingDelta && !continuesPending(pendingDelta, event)) flush()
        // Keep buffered bursts below the canonical event's 200,000-character limit.
        if (pendingDelta && pendingDelta.payload.delta.length + event.payload.delta.length > 64000) flush()
        if (pendingDelta) pendingDelta.payload.delta += event.payload.delta
        else pendingDelta = { ...event, payload: { ...event.payload } }
        if (pendingDelta.payload.delta.length >= 64000) return flush()
        if (timer === null) timer = setTimer(flush, 250)
        return chain
      }
      flush()
      return enqueue(event)
    },
    drain() {
      return flush()
    },
  })
}

import { normalizeProviderTextChunk } from '../../common/chat/canonical-turn-engine.mjs'

export function createManagedDeltaCoalescer(emit) {
  let pendingWhitespace = ''
  return (value = '', metadata = {}) => {
    const normalized = normalizeProviderTextChunk(value)
    const delta = normalized.chunk
    if (!delta) return
    if (!delta.trim()) {
      pendingWhitespace += delta
      return
    }
    const coalesced = `${pendingWhitespace}${delta}`
    pendingWhitespace = ''
    emit(coalesced, {
      ...metadata,
      ...(normalized.boundaryBefore === true ? { boundaryBefore: true } : {}),
    })
  }
}
