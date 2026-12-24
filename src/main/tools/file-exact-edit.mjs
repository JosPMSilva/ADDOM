import { matchLineEndings } from './line-endings.mjs'

function describeIndent(text) {
  const lead = String(text).match(/^[ \t]*/)[0]
  const spaces = (lead.match(/ /g) || []).length
  const tabs = lead.length - spaces
  const parts = [spaces ? `${spaces} space${spaces === 1 ? '' : 's'}` : '', tabs ? `${tabs} tab${tabs === 1 ? '' : 's'}` : ''].filter(Boolean)
  return parts.length ? parts.join(' and ') : 'no indent'
}

// When old_text's first line is in the file with other indentation, names both, so the next try
// can copy the file's indent instead of guessing it from a numbered read.
function describeIndentMismatch(content, oldText) {
  const firstLine = oldText.split('\n').find((line) => line.trim()) || ''
  const wanted = firstLine.trim()
  if (!wanted) return ''
  const lines = content.split('\n')
  const matches = (line) => line.trim() === wanted || (line.trimStart().startsWith(wanted) && wanted.length >= 20)
  const index = lines.findIndex(matches)
  // Only a line found once is named: a common line such as `}` or `return` could be any of them.
  if (index < 0 || lines.findIndex((line, at) => at > index && matches(line)) >= 0) return ''
  const fileLine = lines[index]
  if (fileLine.match(/^[ \t]*/)[0] === firstLine.match(/^[ \t]*/)[0]) return ''
  return `Line ${index + 1} of the file starts with ${describeIndent(fileLine)}; old_text's first line starts with ${describeIndent(firstLine)}.`
}

export function resolveExactFileEdit(prevContent, { path: filePath, old_text, new_text }) {
  if (typeof old_text !== 'string' || typeof new_text !== 'string') throw new Error('edit_file requires old_text and new_text strings.')
  // Models send LF text. In a CRLF file, match old_text with CRLF when the exact text is absent,
  // and insert new_text with the file's line ending.
  const requestedOldText = String(old_text)
  const convertedOldText = matchLineEndings(prevContent, requestedOldText)
  const oldText = !prevContent.includes(requestedOldText) && prevContent.includes(convertedOldText)
    ? convertedOldText
    : requestedOldText
  const newText = matchLineEndings(prevContent, String(new_text))

  const idx = prevContent.indexOf(oldText)
  if (idx === -1) {
    const normalizedPrevContent = prevContent.replace(/\r\n/g, '\n')
    const normalizedOldText = oldText.replace(/\r\n/g, '\n')
    const lineEndingNormalizedMatch = normalizedPrevContent.includes(normalizedOldText)
    const oldTextTrimmed = oldText.trim()
    const trimmedTextMatch = !!oldTextTrimmed && prevContent.includes(oldTextTrimmed)
    const fileLineEnding = /\r\n/.test(prevContent) ? 'CRLF' : 'LF'
    const oldTextLineEnding = /\r\n/.test(oldText)
      ? 'CRLF'
      : /\n/.test(oldText)
        ? 'LF'
        : 'none'
    const diagnosticHints = []
    if (lineEndingNormalizedMatch) {
      diagnosticHints.push(
        `Likely line-ending mismatch (file uses ${fileLineEnding}, old_text uses ${oldTextLineEnding}).`,
      )
    }
    if (!lineEndingNormalizedMatch && trimmedTextMatch) {
      diagnosticHints.push('Likely leading/trailing whitespace mismatch around old_text.')
    }
    const indentNote = describeIndentMismatch(normalizedPrevContent, normalizedOldText)
    if (indentNote) diagnosticHints.push(indentNote)
    const diagnosticSuffix = diagnosticHints.length > 0
      ? ` Hints: ${diagnosticHints.join(' ')}`
      : ''
    throw new Error(
      `edit_file: old_text not found in ${filePath}. ` +
      'Make sure old_text matches the file content exactly (including whitespace and line breaks). ' +
      'Use read_file to verify the current content first.' +
      diagnosticSuffix,
    )
  }

  // Check for ambiguous match — if old_text appears more than once.
  const secondIdx = prevContent.indexOf(oldText, idx + 1)
  if (secondIdx !== -1) {
    const occurrences = prevContent.split(oldText).length - 1
    throw new Error(
      `edit_file: old_text appears ${occurrences} times in ${filePath}. ` +
      'Include more surrounding context in old_text to make the match unique.',
    )
  }

  const nextContent = prevContent.slice(0, idx) + newText + prevContent.slice(idx + oldText.length)
  return nextContent
}
