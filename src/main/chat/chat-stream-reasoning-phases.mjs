const SEGMENTED_PROVIDERS = new Set(['deepseek', 'openai'])

export function createReasoningPhaseRuntime({
  providerId = '',
  round = 0,
  threadId = '',
  turnId = '',
  model = '',
  send = () => {},
  onProviderToolStatus = () => {},
  onProviderToolOutput = () => {},
  segmentCursor = null,
} = {}) {
  const normalizedProviderId = String(providerId || '').trim().toLowerCase()
  let currentBuffer = ''
  let currentCommentaryBuffer = ''
  // Segment numbers belong to the turn: each round and each provider tool boundary inside a round takes
  // the next one, so no two thoughts of a turn share a number. A round never starts below round - 1.
  const cursor = segmentCursor && typeof segmentCursor === 'object' ? segmentCursor : { next: 0 }
  const claimSegment = (floor = 0) => {
    const claimed = Math.max(floor, Number(cursor.next) || 0)
    cursor.next = claimed + 1
    return claimed
  }
  let segment = SEGMENTED_PROVIDERS.has(normalizedProviderId)
    ? claimSegment(Math.max(0, Number(round || 0) - 1))
    : null
  const observedToolCalls = new Set()
  let anonymousBoundarySequence = 0

  const markToolBoundary = (payload = {}) => {
    const toolCallId = String(payload?.toolCallId || '').trim()
    const toolName = String(payload?.toolName || '').trim().toLowerCase()
    const forcedBoundary = payload?.forceBoundary === true
    const boundaryIdentity = toolCallId || (forcedBoundary ? `anonymous:${++anonymousBoundarySequence}` : '')
    const isBoundary = normalizedProviderId === 'openai'
      && boundaryIdentity
      && toolName
      && toolName !== 'model_reroute'
      && toolName !== 'provider_error'
      && !observedToolCalls.has(boundaryIdentity)
    if (!isBoundary) return
    observedToolCalls.add(boundaryIdentity)
    if (currentBuffer) {
      send('chat:reasoning-chunk', {
        chunk: '', flushPending: true, threadId, turnId, round, reasoningSegment: segment,
        providerId: String(providerId || ''), model: String(model ?? ''), emittedAt: Date.now(),
      })
    }
    if (currentCommentaryBuffer) {
      send('chat:chunk', {
        chunk: '', flushPending: true, phase: 'commentary', threadId, turnId, round,
        reasoningSegment: segment, providerId: String(providerId || ''),
        model: String(model ?? ''), emittedAt: Date.now(),
      })
    }
    segment = claimSegment()
    currentBuffer = ''
    currentCommentaryBuffer = ''
  }

  return {
    append(chunk = '') {
      currentBuffer += String(chunk || '')
      return { currentBuffer, segment }
    },
    appendCommentary(chunk = '') {
      currentCommentaryBuffer += String(chunk || '')
      return { currentBuffer: currentCommentaryBuffer, segment }
    },
    markProviderToolBoundary(payload = {}) {
      markToolBoundary({ ...payload, forceBoundary: true })
    },
    handleProviderToolStatus(payload = {}) {
      markToolBoundary(payload)
      onProviderToolStatus(payload)
    },
    handleProviderToolOutput(payload = {}) {
      markToolBoundary(payload)
      onProviderToolOutput(payload)
    },
    snapshot() {
      return { currentBuffer, currentCommentaryBuffer, segment }
    },
  }
}
