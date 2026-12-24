// A row whose own toggle button carries aria-expanded may also toggle on a click anywhere
// else in the row, as an extra pointer target. The button stays the keyboard and screen-reader
// control (WAI-ARIA APG disclosure pattern), so the row adds no role or tab stop of its own.
// Clicks on the row's other controls (links, buttons, fields) keep their own action, and a
// click that ends a text selection selects instead of toggling.
const OWN_ACTION_SELECTOR = 'a, button, input, textarea, select, summary, label, [role="button"], [role="link"], [role="menuitem"], [contenteditable="true"]'

export function shouldRowClickToggle(event, { selectionText = '' } = {}) {
  if (!event || event.defaultPrevented) return false
  if (typeof event.button === 'number' && event.button !== 0) return false
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  const target = event.target
  if (target && typeof target.closest === 'function') {
    const control = target.closest(OWN_ACTION_SELECTOR)
    // A control inside the row keeps its own action; the row container itself is never one.
    if (control && control !== event.currentTarget) return false
  }
  return !String(selectionText || '').trim()
}

export function currentSelectionText() {
  try {
    return typeof window !== 'undefined' && typeof window.getSelection === 'function'
      ? String(window.getSelection() || '')
      : ''
  } catch {
    return ''
  }
}
