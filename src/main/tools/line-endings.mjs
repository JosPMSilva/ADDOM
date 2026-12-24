// Models write LF text. Writing it as-is into a CRLF file rewrites every line on Windows checkouts,
// so file writes keep the line ending the file already uses. Mixed content is left untouched.

function countLineEndings(text = '') {
  const value = String(text ?? '')
  const crlf = (value.match(/\r\n/g) || []).length
  const lf = (value.match(/\n/g) || []).length - crlf
  return { crlf, lf }
}

/** 'crlf', 'lf', or '' when the text has no line breaks. */
export function dominantLineEnding(text = '') {
  const { crlf, lf } = countLineEndings(text)
  if (crlf === 0 && lf === 0) return ''
  return crlf > lf ? 'crlf' : 'lf'
}

/** Converts `next` to the line ending `previous` uses, when `next` uses only the other one. */
export function matchLineEndings(previous, next) {
  const text = String(next ?? '')
  if (previous === null || previous === undefined) return text
  const target = dominantLineEnding(previous)
  const { crlf, lf } = countLineEndings(text)
  if (target === 'crlf' && crlf === 0 && lf > 0 && !text.includes('\r')) return text.replace(/\n/g, '\r\n')
  if (target === 'lf' && lf === 0 && crlf > 0) return text.replace(/\r\n/g, '\n')
  return text
}
