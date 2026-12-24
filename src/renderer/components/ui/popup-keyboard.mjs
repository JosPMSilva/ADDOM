import { useCallback, useEffect, useRef } from 'react'

// Keyboard and focus rules shared by the app's popup menus and popup listboxes, after the
// WAI-ARIA APG Menu Button, Menu and Listbox patterns: focus moves into the popup when it
// opens, Up/Down move between items (wrapping), Home/End jump to the ends, typed characters
// move to the next item whose label starts with them, Escape closes and returns focus to the
// trigger, Tab leaves and closes. Items stay out of the Tab order (tabIndex -1); the popup
// moves DOM focus between them (roving focus).

export const POPUP_MENU = 'menu'
export const POPUP_LISTBOX = 'listbox'
// A tree's items open and close with Right and Left, which the popup itself handles.
export const POPUP_TREE = 'tree'

const MENU_ITEM_SELECTOR = ['menuitem', 'menuitemradio', 'menuitemcheckbox']
  .map((role) => `[role="${role}"]:not(:disabled)`).join(', ')
// `data-listbox-nav` puts a control that is not an option (a group header, a switch) in the
// arrow-key ring of a listbox popup. Items marked aria-disabled stay in the ring so they can be
// discovered (APG keyboard interface); natively disabled controls cannot take focus, so they
// are skipped.
const LISTBOX_ITEM_SELECTOR = ':is([role="option"], [data-listbox-nav]):not(:disabled)'
const ITEM_SELECTORS = { [POPUP_MENU]: MENU_ITEM_SELECTOR, [POPUP_LISTBOX]: LISTBOX_ITEM_SELECTOR, [POPUP_TREE]: '[role="treeitem"]' }
const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'
const TABBABLE_SELECTOR = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]'
export const TYPEAHEAD_RESET_MS = 500

/** Index to focus for a navigation key, or -1 when the key does not navigate. */
export function resolveRovingIndex(key = '', currentIndex = -1, count = 0) {
  if (count <= 0) return -1
  switch (key) {
    case 'ArrowDown': return currentIndex < 0 ? 0 : (currentIndex + 1) % count
    case 'ArrowUp': return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count
    case 'Home': return 0
    case 'End': return count - 1
    default: return -1
  }
}

/**
 * Typeahead: the next item whose label starts with the typed text. One character, or the same
 * character typed again, moves past the current item; a longer string may stay on it.
 */
export function resolveTypeaheadIndex(labels = [], currentIndex = -1, query = '') {
  const text = String(query || '').toLowerCase()
  if (!text || labels.length === 0) return -1
  const repeated = [...text].every((char) => char === text[0])
  const search = repeated ? text[0] : text
  const start = repeated ? currentIndex + 1 : Math.max(0, currentIndex)
  for (let step = 0; step < labels.length; step += 1) {
    const index = (((start + step) % labels.length) + labels.length) % labels.length
    if (String(labels[index] || '').trim().toLowerCase().startsWith(search)) return index
  }
  return -1
}

/** Collects typed characters; a pause longer than `resetMs` starts a new search. */
export function createTypeaheadBuffer({ resetMs = TYPEAHEAD_RESET_MS, now = () => Date.now() } = {}) {
  let query = ''
  let last = 0
  return {
    push(char) {
      const time = now()
      if (time - last > resetMs) query = ''
      last = time
      query += String(char || '').toLowerCase()
      return query
    },
  }
}

/** The popup's items in DOM order. */
export function collectPopupItems(container = null, kind = POPUP_MENU) {
  if (!container || typeof container.querySelectorAll !== 'function') return []
  return Array.from(container.querySelectorAll(ITEM_SELECTORS[kind] || MENU_ITEM_SELECTOR))
}

function itemLabel(item) {
  return item.getAttribute('data-typeahead') ?? item.textContent ?? ''
}

/**
 * Moves focus into an opened popup: a menu opens on its checked radio item or its first item;
 * a listbox or tree opens on its selected item or its first item.
 */
export function focusPopupStart(container = null, kind = POPUP_MENU) {
  const items = collectPopupItems(container, kind)
  const current = kind !== POPUP_MENU
    ? items.find((item) => item.getAttribute('aria-selected') === 'true')
    // A checked on/off setting is not a current choice, so it does not take the start.
    : items.find((item) => item.getAttribute('role') === 'menuitemradio' && item.getAttribute('aria-checked') === 'true')
  const target = current || items[0]
  if (!target) return
  if (kind !== POPUP_MENU) {
    // A selected option far down a scrolling list is brought into view.
    target.focus?.()
    target.scrollIntoView?.({ block: 'nearest' })
  } else {
    // Menus are placed after they render; scrolling here would move the page under them.
    target.focus?.({ preventScroll: true })
  }
}

// A text field (custom model name, a rename field) that Tab should reach from the items.
function nextFieldAfter(container, item, items) {
  const following = Array.from(container.querySelectorAll(TABBABLE_SELECTOR))
    .filter((node) => !items.includes(node) && node.getAttribute('tabindex') !== '-1')
  return following.find((node) => (item.compareDocumentPosition?.(node) & 4) !== 0) || null
}

/**
 * Handles one keydown inside a popup. Returns true when the key was used.
 * Keys typed into a field inside the popup are left to the field, except Escape.
 * `onClose(returnFocus)` closes the popup; `returnFocus` asks the caller to focus the trigger.
 */
export function handlePopupKeyDown(event, {
  kind = POPUP_MENU,
  container = event?.currentTarget,
  onClose = null,
  typeahead = null,
  doc = globalThis.document,
} = {}) {
  const key = String(event?.key || '')
  if (key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    onClose?.(true)
    return true
  }
  const target = event?.target
  if (!container) return false
  if (target?.closest?.(TEXT_ENTRY_SELECTOR)) {
    // Shift+Tab from a field goes back to the items Tab reached it from; other keys stay with the field.
    if (key !== 'Tab' || !event.shiftKey) return false
    const items = collectPopupItems(container, kind)
    if (items.length === 0) return false
    event.preventDefault()
    focusPopupStart(container, kind)
    return true
  }
  const items = collectPopupItems(container, kind)
  if (target !== container && !items.includes(target)) return false
  if (key === 'Tab') {
    const field = event.shiftKey ? null : nextFieldAfter(container, target, items)
    event.preventDefault()
    if (field) field.focus()
    else onClose?.(true)
    return true
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return false
  const currentIndex = items.indexOf(doc?.activeElement)
  let nextIndex = resolveRovingIndex(key, currentIndex, items.length)
  if (nextIndex < 0 && typeahead && key.length === 1 && key.trim()) {
    nextIndex = resolveTypeaheadIndex(items.map(itemLabel), currentIndex, typeahead.push(key))
  }
  if (nextIndex < 0) return false
  event.preventDefault()
  items[nextIndex]?.focus?.()
  return true
}

/**
 * Wires a popup to the shared rules. Spread the result on the popup element:
 * `onKeyDown` handles the keys, `onBlur` closes the popup when focus moves outside it and its
 * trigger (without moving focus again). With `focusOnOpen`, focus moves in once it opens.
 * A popup whose action opens a confirmation over it sets `closeOnFocusOut: false`, so the
 * confirmation can return focus into it.
 */
export function usePopupKeyboard({
  open = false,
  kind = POPUP_MENU,
  popupRef,
  triggerRef = null,
  onClose,
  focusOnOpen = true,
  closeOnFocusOut = true,
}) {
  const bufferRef = useRef(null)
  if (!bufferRef.current) bufferRef.current = createTypeaheadBuffer()
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open || !focusOnOpen || typeof window === 'undefined') return undefined
    const frame = window.requestAnimationFrame(() => focusPopupStart(popupRef?.current, kind))
    return () => window.cancelAnimationFrame(frame)
  }, [open, focusOnOpen, kind, popupRef])

  // Escape still closes the popup when focus has dropped out of it (a click on its padding
  // leaves focus on the page). Keys inside the popup stop at its own handler first.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const active = globalThis.document?.activeElement
      const idle = !active || active === globalThis.document?.body
      closeRef.current?.(idle || Boolean(popupRef?.current?.contains?.(active)))
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, popupRef])

  const onKeyDown = useCallback((event) => {
    handlePopupKeyDown(event, {
      kind,
      container: popupRef?.current,
      onClose: (returnFocus) => closeRef.current?.(returnFocus),
      typeahead: bufferRef.current,
    })
  }, [kind, popupRef])

  const onBlur = useCallback((event) => {
    const next = event.relatedTarget
    if (!next || popupRef?.current?.contains?.(next) || triggerRef?.current?.contains?.(next)) return
    closeRef.current?.(false)
  }, [popupRef, triggerRef])

  return closeOnFocusOut ? { onKeyDown, onBlur } : { onKeyDown }
}
