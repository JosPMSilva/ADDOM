import { fromFirstFullLine } from './terminal-escape-text.mjs'

// Shared by saved command events and the view's duplicate-result check.
export function keepOutputEnds(value, max = 8_000) {
  const text = String(value ?? '')
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 8_000
  if (text.length <= limit) return text
  if (!limit) return ''
  const marker = '\n...[output truncated]\n'
  if (limit <= marker.length) return text.slice(-limit)
  const headChars = Math.min(1_500, Math.floor((limit - marker.length) / 4))
  const tail = fromFirstFullLine(text.slice(-(limit - headChars - marker.length)))
  return `${text.slice(0, headChars)}${marker}${tail}`
}
