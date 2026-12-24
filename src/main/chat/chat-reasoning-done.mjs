// Records this round's reasoning in the turn's segment list (used for the assistant history parts) and
// returns it. The turn-wide join is not built here: `reasoning_done` rows and payloads carry only the
// round's own text, so a long turn stores and sends each round once.
export function recordReasoningDoneSegment(turnReasoningSegments = [], reasoningBuffer = '') {
  const current = String(reasoningBuffer || '').trim()
  if (current) {
    const last = turnReasoningSegments[turnReasoningSegments.length - 1] || ''
    if (last !== current) turnReasoningSegments.push(current)
  }
  return current
}
