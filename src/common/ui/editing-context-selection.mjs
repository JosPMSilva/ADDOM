// Self-contained: run in the frame that requested the native menu. Chromium's spellchecker
// can select the closest misspelling even when the pointer was in blank input space.
export function correctSpellingContextSelection(point) {
  const input = document.activeElement
  if (!input || !['TEXTAREA', 'INPUT'].includes(input.tagName)
    || typeof input.selectionStart !== 'number' || input.selectionStart === input.selectionEnd) return false
  const start = input.selectionStart, end = input.selectionEnd
  if (input.value.slice(start, end) !== point.word) return false
  const box = input.getBoundingClientRect()
  if (point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom) return false
  const mirror = document.createElement('div')
  const computed = getComputedStyle(input)
  for (const property of ['box-sizing', 'font-family', 'font-size', 'font-style', 'font-weight',
    'font-stretch', 'font-variant', 'font-kerning', 'font-feature-settings', 'font-variation-settings',
    'letter-spacing', 'word-spacing', 'word-break', 'line-height', 'text-transform', 'text-indent',
    'text-align', 'direction', 'tab-size', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-style']) {
    mirror.style.setProperty(property, computed.getPropertyValue(property))
  }
  Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', pointerEvents: 'none', margin: '0',
    boxSizing: 'border-box',
    left: `${box.left - input.scrollLeft}px`, top: `${box.top - input.scrollTop}px`,
    whiteSpace: input.tagName === 'INPUT' || input.wrap === 'off' ? 'pre' : 'pre-wrap', overflowWrap: 'break-word' })
  // Subtract a vertical scrollbar from the available wrapping width.
  mirror.style.width = `${input.clientWidth + parseFloat(computed.borderLeftWidth) + parseFloat(computed.borderRightWidth)}px`
  const text = document.createTextNode(input.value)
  mirror.append(text)
  document.body.append(mirror)
  try {
    const range = document.createRange()
    range.setStart(text, start); range.setEnd(text, end)
    const rects = [...range.getClientRects()]
    if (!rects.length || rects.some(rect => point.x >= rect.left - 1 && point.x <= rect.right + 1
      && point.y >= rect.top - 1 && point.y <= rect.bottom + 1)) return false
    const edge = offset => {
      range.setStart(text, offset); range.collapse(true)
      const rect = range.getBoundingClientRect()
      return Math.hypot(point.x - rect.left, point.y - (rect.top + rect.height / 2))
    }
    const caret = edge(start) < edge(end) ? start : end
    input.setSelectionRange(caret, caret)
    return true
  } finally { mirror.remove() }
}
