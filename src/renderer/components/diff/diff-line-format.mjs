import { detectHighlightLanguage } from '../../../common/editor/file-languages.mjs'

export function formatLineNo(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? String(Math.trunc(n)) : ''
}

export const inferLanguage = detectHighlightLanguage
