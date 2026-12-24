export const REASONING_ROUND_SEPARATOR = '\n\n---\n\n'

// `reasoning_done` carries only the round's own text. The message-level reasoning is the turn's rounds
// joined in order. An empty round adds nothing, and a round equal to the last one is not repeated,
// matching how the main process records the turn's segments.
export function appendReasoningRound(settled = '', round = '') {
  const base = String(settled || '').trimEnd()
  const text = String(round || '').trim()
  if (!text) return base
  if (!base) return text
  if (base === text || base.endsWith(`${REASONING_ROUND_SEPARATOR}${text}`)) return base
  return `${base}${REASONING_ROUND_SEPARATOR}${text}`
}

// The message-level reasoning once a round is closed by `reasoning_done`. A round with text replaces
// whatever streamed for it since the last closed round; an empty round has nothing authoritative to say,
// so the text streamed so far stays as it is.
export function settleReasoningRound(message = {}, round = '') {
  const text = String(round || '').trim()
  if (!text) {
    const existing = message?.reasoning
    return String(typeof existing === 'string' ? existing : (existing?.text ?? existing?.value ?? '')).trimEnd()
  }
  return appendReasoningRound(message?.reasoningSettled, text)
}

export function settleAuthoritativeReasoningRound(message = {}, round = '') {
  const settled = settleReasoningRound(message, round)
  return {
    ...message,
    reasoning: settled,
    reasoningSettled: settled,
    reasoningDone: false,
    reasoningLiveBuffer: '',
    reasoningLiveStartsNewBlock: false,
  }
}
