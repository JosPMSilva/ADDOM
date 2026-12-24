// A provider's safety check can end a reply, before or after part of it streamed. The provider asks
// for that text to be discarded and the declined request to leave the history, where it would get
// later requests declined too:
// https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/handle-streaming-refusals (read 2026-12-21)
const REFUSED_STOP_REASONS = new Set(['content-filter', 'content_filter', 'refusal'])

export const REPLY_REFUSED = 'reply_refused'

export function isRefusedStop(stopReason = '') {
  return REFUSED_STOP_REASONS.has(String(stopReason || '').trim().toLowerCase())
}
