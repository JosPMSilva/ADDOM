/** The one stretch that differs between two texts, so an edit touches only what changed. */
export function changedRange(before = '', after = '') {
  const shortest = Math.min(before.length, after.length)
  let start = 0
  while (start < shortest && before[start] === after[start]) start += 1
  let tail = 0
  while (tail < shortest - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1
  return { start, end: before.length - tail, insert: after.slice(start, after.length - tail) }
}

/**
 * Changes a text box's text as if it had been typed, so Undo takes it back. Setting `value` from
 * code clears the box's undo history instead. The edit raises a normal input event, so the box's
 * own change handler runs. Returns false when the box could not be edited this way.
 */
export function editTextareaText(node, text, caret = null) {
  if (!node || node.disabled || typeof node.ownerDocument?.execCommand !== 'function') return false
  const next = String(text ?? '')
  if (node.value !== next) {
    node.focus({ preventScroll: true })
    const { start, end, insert } = changedRange(node.value, next)
    node.setSelectionRange(start, end)
    // execCommand is deprecated, but it is the only call that adds to a text box's undo history.
    node.ownerDocument.execCommand(insert ? 'insertText' : 'delete', false, insert)
    if (node.value !== next) return false
  }
  if (Number.isInteger(caret)) node.setSelectionRange(caret, caret)
  return true
}

/**
 * Lets Undo take back typing a stretch at a time. After every key React copies a controlled box's
 * text into `defaultValue`, and Chromium then starts a new undo step, so Undo went letter by letter.
 * Nothing here resets a form, so the copy is not needed: it always reads as already up to date.
 */
export function keepTypingUndoTogether(node) {
  if (!node || Object.hasOwn(node, 'defaultValue')) return
  Object.defineProperty(node, 'defaultValue', { configurable: true, get: () => node.value, set: () => {} })
}
