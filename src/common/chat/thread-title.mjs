// Shared thread-title limits and normalization for the main process and the renderer.
export const THREAD_TITLE_MAX_CHARS = 200

const TITLE_ELLIPSIS = '…'
// C0/C1 controls, DEL, and bidi embedding/override/isolate characters.
// eslint-disable-next-line no-control-regex
const TITLE_UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g

export function sanitizeThreadTitleText(value) {
  return String(value ?? '')
    .replace(/[\t\n\r\v\f]/g, ' ')
    .replace(TITLE_UNSAFE_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function clipDisplayText(value, maxChars) {
  const text = String(value ?? '')
  const max = Math.max(1, Math.floor(Number(maxChars) || 0))
  if (text.length <= max) return text
  return `${text.slice(0, max - 1).trimEnd()}${TITLE_ELLIPSIS}`
}

// Clean a title for storage: no unsafe characters, at most THREAD_TITLE_MAX_CHARS.
export function normalizeThreadTitle(value) {
  return clipDisplayText(sanitizeThreadTitleText(value), THREAD_TITLE_MAX_CHARS)
}

