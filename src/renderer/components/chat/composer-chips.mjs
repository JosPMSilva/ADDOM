// A paste this long becomes a chip above the input instead of filling it.
export const PASTE_CHIP_MIN_LINES = 12
export const PASTE_CHIP_MIN_CHARS = 1200
const CHIP_EXCERPT_CHARS = 48

function blockBody(block) {
  return String((block?.type === 'code' ? block.code : block?.text) || '')
}

export function countTextLines(text = '') {
  const value = String(text || '').replace(/\r\n/g, '\n').replace(/\n+$/, '')
  return value ? value.split('\n').length : 0
}

export function shouldPasteAsChip(text = '') {
  const value = String(text || '')
  return value.trim().length > 0 && (countTextLines(value) >= PASTE_CHIP_MIN_LINES || value.length >= PASTE_CHIP_MIN_CHARS)
}

/** The chip's name: where it came from when known, else the code's language or the text's first line. */
export function composerChipTitle(block) {
  const label = String(block?.label || '').trim()
  if (label) return label
  if (block?.type === 'code') return String(block.language || '').trim() || 'plaintext'
  const firstLine = (blockBody(block) || String(block?.quote || '')).split(/\r?\n/).map((line) => line.trim()).find(Boolean) || ''
  return firstLine.length > CHIP_EXCERPT_CHARS ? `${firstLine.slice(0, CHIP_EXCERPT_CHARS - 1)}…` : firstLine
}

export function composerChipLineCount(block) {
  return countTextLines(blockBody(block))
}

/** `src/sum.ts`, lines 3 to 9 → `sum.ts:3–9`; one line → `sum.ts:3`. */
export function fileLinesLabel(filePath = '', startLine = 0, endLine = startLine) {
  const name = String(filePath || '').split(/[\\/]/).filter(Boolean).pop() || ''
  const start = Math.max(0, Number(startLine) || 0)
  const end = Math.max(start, Number(endLine) || start)
  if (!name) return ''
  if (!start) return name
  return end > start ? `${name}:${start}–${end}` : `${name}:${start}`
}
