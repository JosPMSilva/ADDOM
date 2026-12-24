import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary:first-of-type',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

// Hidden (display: none, visibility: hidden, the `hidden` attribute) or inert controls take
// no focus, so they are not Tab stops either.
function isTabbable(element) {
  if (element.closest?.('[inert]')) return false
  if (typeof element.checkVisibility === 'function') return element.checkVisibility({ visibilityProperty: true })
  return true
}

/**
 * The dialog's Tab stops in DOM order. Controls taken out of the Tab order with
 * `tabindex="-1"` (listbox options, menu items), and hidden or inert ones, are left out, so
 * the wrap lands on a control Tab really reaches (APG Dialog (Modal): Tab cycles the
 * tabbable elements).
 */
export function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return []
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR))
    .filter((element) => element
      && element.getAttribute('aria-hidden') !== 'true'
      && element.getAttribute('tabindex') !== '-1'
      && isTabbable(element))
}

const FOCUS_RESTORE_RETRY_MS = 30
const FOCUS_RESTORE_MAX_ATTEMPTS = 10

/**
 * Returns focus to the element that opened a dialog. The opener can still be disabled while
 * the decision settles (for example a control locked until a confirmation resolves), so a
 * failed attempt is retried briefly, but only while nothing else has taken focus.
 */
export function restoreDialogFocus(target, {
  closingDialog = null,
  doc = globalThis.document,
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
} = {}) {
  if (!doc || typeof target?.focus !== 'function') return
  const focusIfIdle = () => {
    if (target.isConnected === false) return true
    const current = doc.activeElement
    const idle = !current
      || current === doc.body
      || current.isConnected === false
      || closingDialog?.contains?.(current) === true
    if (!idle && current !== target) return true
    target.focus()
    return doc.activeElement === target
  }
  if (focusIfIdle()) return
  let attempts = 0
  const retry = () => {
    attempts += 1
    if (!focusIfIdle() && attempts < FOCUS_RESTORE_MAX_ATTEMPTS) schedule(retry, FOCUS_RESTORE_RETRY_MS)
  }
  schedule(retry, 0)
}

/**
 * Keeps focus in an open dialog when the control that had it is removed or disabled (a job row
 * that ends, a button that locks while it works). Focus would otherwise fall to the page, where
 * neither Escape nor the Tab trap reach the dialog.
 */
export function recoverLostDialogFocus(dialog, lastFocused, { doc = globalThis.document } = {}) {
  if (!doc || !dialog || dialog.isConnected === false || !lastFocused) return false
  const lost = lastFocused.isConnected === false || lastFocused.disabled === true
  const current = doc.activeElement
  if (!lost || (current && current !== doc.body && current !== lastFocused)) return false
  const target = dialog.hasAttribute?.('tabindex') ? dialog : (getFocusableElements(dialog)[0] || dialog)
  target.focus?.()
  return true
}

/**
 * Picks where focus starts in a dialog and where it returns. A field with `autoFocus` is focused
 * while React commits, before this hook's effect runs, so the element focused at effect time can
 * already be inside the dialog: keep it as the starting point, and return focus to the opener
 * seen while rendering instead.
 */
export function resolveDialogFocusTargets({ dialog, renderOpener = null, current = null, focusable = [], focusContainer = false } = {}) {
  const inside = (node) => Boolean(node && dialog?.contains?.(node))
  const opener = renderOpener && !inside(renderOpener) ? renderOpener : (inside(current) ? null : current)
  const initial = focusContainer
    ? dialog
    : (inside(current) && current !== dialog ? current : (focusable[0] || dialog))
  return { opener, initial }
}

export function useDialogFocusTrap(active, dialogRef, options) {
  const restoreFocus = options?.restoreFocus !== false
  const focusContainer = options?.initialFocus === 'container'
  // Read during render, before an autoFocus field inside the dialog takes focus on commit.
  const renderOpenerRef = useRef(null)
  const initialTargetRef = useRef(null)
  if (!active) {
    renderOpenerRef.current = null
    initialTargetRef.current = null
  } else if (renderOpenerRef.current === null && typeof document !== 'undefined') {
    renderOpenerRef.current = document.activeElement || null
  }
  useEffect(() => {
    if (!active) return undefined
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined

    const dialog = dialogRef?.current
    if (!dialog) return undefined

    const { opener: previousFocus, initial } = resolveDialogFocusTargets({
      dialog,
      renderOpener: renderOpenerRef.current,
      current: document.activeElement,
      focusable: getFocusableElements(dialog),
      focusContainer,
    })
    // StrictMode restores the opener during its simulated cleanup. Preserve the first start
    // target for the replay instead of interpreting that restoration as a new opening.
    const initialTarget = !focusContainer && dialog.contains?.(initialTargetRef.current) === true
      && !initialTargetRef.current.disabled ? initialTargetRef.current : initial
    initialTargetRef.current = initialTarget
    initialTarget?.focus?.()

    const handleKeyDown = (event) => {
      if (event.key !== 'Tab') return

      const nodes = getFocusableElements(dialog)
      if (nodes.length === 0) {
        event.preventDefault()
        dialog.focus?.()
        return
      }

      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      const activeElement = document.activeElement

      if (event.shiftKey) {
        if (activeElement === first || activeElement === dialog) {
          event.preventDefault()
          last.focus?.()
        }
        return
      }

      if (activeElement === last) {
        event.preventDefault()
        first.focus?.()
      }
    }

    let lastFocused = dialog.contains?.(document.activeElement) ? document.activeElement : null
    const handleFocusIn = (event) => { lastFocused = event.target }
    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(() => { recoverLostDialogFocus(dialog, lastFocused) })
      : null
    observer?.observe(dialog, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] })

    dialog.addEventListener('keydown', handleKeyDown)
    dialog.addEventListener('focusin', handleFocusIn)
    return () => {
      observer?.disconnect()
      dialog.removeEventListener('keydown', handleKeyDown)
      dialog.removeEventListener('focusin', handleFocusIn)
      if (restoreFocus) restoreDialogFocus(previousFocus, { closingDialog: dialog })
    }
  }, [active, dialogRef, focusContainer, restoreFocus])
}
