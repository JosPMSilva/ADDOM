import { randomUUID } from 'node:crypto'
import { createManagedDeltaCoalescer } from './agent-runtime-stream-events.mjs'

export function createAgentReasoningStream(route) {
  const reasoningScopeId = `request:${randomUUID()}`
  const segments = []
  let open = false
  const metadata = () => ({ reasoningScopeId, reasoningSegmentId: `part:${Math.max(1, segments.length)}` })
  function close() {
    if (!open) return
    open = false
    void route({ kind: 'reasoning_boundary', payload: { boundary: 'end', ...metadata() } })
  }
  function begin() {
    if (open) return
    open = true
    segments.push('')
    void route({ kind: 'reasoning_boundary', payload: { boundary: 'start', ...metadata() } })
  }
  const onChunk = createManagedDeltaCoalescer((delta, extra = {}) => {
    if (extra.boundaryBefore === true) close()
    begin()
    segments[segments.length - 1] += delta
    void route({ kind: 'reasoning', payload: { delta, ...metadata() } })
  })
  return {
    onChunk, close,
    async finish(authoritative) {
      const text = String(authoritative ?? '')
      // The account protocol adds newlines between summary parts without streaming those bytes.
      // Exact reconstruction over recorded boundaries is not sentence/markdown deduplication.
      if (text.trim() && text !== segments.join('') && text !== segments.join('\n')) {
        if (!segments.length) begin()
        await route({ kind: 'reasoning', payload: { delta: text, snapshot: true,
          ...metadata(), snapshotScope: segments.length > 1 ? 'request' : 'segment' } })
      }
      close()
    },
  }
}
