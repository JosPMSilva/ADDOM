import { useEffect } from 'react'
import { isTextFieldTarget, resolveApprovalKeyboardAction } from './tool-approval-keyboard.mjs'

function shouldPreserveActiveTextFocus(activeElement, card) {
  if (!activeElement || !isTextFieldTarget(activeElement)) return false
  if (typeof card?.contains === 'function' && card.contains(activeElement)) return false
  const isChatComposer = activeElement.getAttribute?.('data-ui') === 'chat-composer-input'
  if (!isChatComposer) return true
  if (String(activeElement.value || '').trim().length > 0) return true
  if (activeElement.getAttribute?.('aria-expanded') === 'true') return true
  return false
}

/**
 * Enter runs a decision card's proceed action and Escape its cancel, while focus is inside the
 * card, under the same rules as the approval cards: no modifier, not while typing in a field, and
 * Enter on a focused button stays that button's. A missing handler leaves its key alone.
 * `focusOnShow` is for a card the turn waits on: it takes focus when it appears and hands it back
 * when it goes, if focus is still in it. Other cards answer once the user is in them.
 */
export function cardShortcutKeyDown({ onEnter = null, onEscape = null } = {}) {
  return (event) => {
    const action = resolveApprovalKeyboardAction({ event })
    const run = action === 'approve' ? onEnter : action === 'deny' ? onEscape : null
    if (typeof run !== 'function') return
    event.preventDefault()
    event.stopPropagation()
    run()
  }
}

/**
 * Moves focus to a card that just appeared, unless a modal dialog the card is not part of holds
 * it or the user is actively typing in another field or a non-empty / menu-open composer: a card
 * popping in mid-keystroke must not swallow Enter and approve an action silently.
 */
export function focusShownCard(card) {
  const activeElement = typeof document !== 'undefined' ? document.activeElement : null
  const modal = activeElement?.closest?.('[aria-modal="true"]')
  if (!card || (modal && !modal.contains(card))) return
  if (shouldPreserveActiveTextFocus(activeElement, card)) return
  try {
    card.focus?.({ preventScroll: false })
  } catch {
    // Best effort focus only.
  }
}

export function useCardShortcuts(cardRef, { active = true, onEnter = null, onEscape = null, focusOnShow = false } = {}) {
  useEffect(() => {
    const card = cardRef?.current
    if (!active || !card) return undefined
    const onKeyDown = cardShortcutKeyDown({ onEnter, onEscape })
    card.addEventListener('keydown', onKeyDown)
    return () => card.removeEventListener('keydown', onKeyDown)
  }, [active, cardRef, onEnter, onEscape])

  useEffect(() => {
    const card = cardRef?.current
    if (!active || !focusOnShow || !card) return undefined
    const previous = document.activeElement
    const timer = setTimeout(() => focusShownCard(card), 0)
    return () => {
      clearTimeout(timer)
      const now = document.activeElement
      if (now && (now === card || card.contains(now) || now === document.body)) previous?.focus?.()
    }
  }, [active, cardRef, focusOnShow])
}
