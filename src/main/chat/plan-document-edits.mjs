const MAX_EDITS = 40

function editText(edit, field, alias) {
  const value = edit?.[field] ?? edit?.[alias]
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n') : null
}

function lineOf(text, offset) {
  return text.slice(0, offset).split('\n').length
}

// The document a write produces: the full text it was given, or the current one with its edits.
// The plan is the document as written, Steps and all.
export function resolvePlanDocumentText(input, readCurrent) {
  const content = String(input?.content ?? input?.markdown ?? '').trim()
  const edits = Array.isArray(input?.edits) && input.edits.length > 0 ? input.edits : null
  if (content && edits) throw new Error('plan_document_write takes content or edits, not both. Nothing was changed.')
  if (!edits) {
    if (!content) throw new Error('plan_document_write requires Markdown content or edits.')
    return content
  }
  const current = readCurrent()
  if (current === null) throw new Error('This plan has no document to edit yet. Write it with content.')
  const edited = applyPlanDocumentEdits(current, edits).trim()
  if (!edited) throw new Error('These edits would leave the plan empty. Nothing was changed.')
  return edited
}

/**
 * Applies exact replacements to a plan document. Every target is found in the document as it
 * stands before any edit, so edits cannot act on each other's output, and text no edit targets
 * is carried over byte for byte. An edit whose two texts are equal is skipped, since the document
 * already says that; every other edit applies, or none do.
 */
export function applyPlanDocumentEdits(current, edits) {
  if (!Array.isArray(edits) || edits.length === 0) throw new Error('edits must list at least one replacement.')
  if (edits.length > MAX_EDITS) throw new Error(`edits has ${edits.length} replacements; the limit is ${MAX_EDITS}. Nothing was changed.`)
  const source = String(current ?? '')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const document = source.replace(/\r\n/g, '\n')
  const ranges = edits.map((edit, index) => {
    const oldText = editText(edit, 'old_text', 'oldText')
    const newText = editText(edit, 'new_text', 'newText')
    if (!oldText || newText === null) throw new Error(`edits[${index}] needs old_text and new_text. Nothing was changed.`)
    const start = document.indexOf(oldText)
    if (start < 0) throw new Error(`edits[${index}].old_text was not found in the current plan. Nothing was changed. Call plan_read or read the plan, then copy the text exactly.`)
    const second = document.indexOf(oldText, start + 1)
    if (second >= 0) {
      throw new Error(`edits[${index}].old_text matches more than once (lines ${lineOf(document, start)} and ${lineOf(document, second)}). Nothing was changed. Include more surrounding text.`)
    }
    return { index, start, end: start + oldText.length, oldText, newText }
  }).filter((range) => range.oldText !== range.newText).sort((a, b) => a.start - b.start)
  if (ranges.length === 0) throw new Error('These edits change nothing: each new_text equals its old_text.')
  for (let at = 1; at < ranges.length; at += 1) {
    if (ranges[at].start < ranges[at - 1].end) {
      throw new Error(`edits[${ranges[at - 1].index}] and edits[${ranges[at].index}] overlap. Nothing was changed. Combine them into one replacement.`)
    }
  }
  let result = ''
  let cursor = 0
  for (const range of ranges) {
    result += document.slice(cursor, range.start) + range.newText
    cursor = range.end
  }
  result += document.slice(cursor)
  return eol === '\n' ? result : result.replace(/\n/g, eol)
}
