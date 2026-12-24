import { useEffect, useState } from 'react'
import { normalizeReasoningPreview } from './live-execution-reasoning-render.mjs'

// Text a live step streams is the answer only if the step ends without a tool call. Most routes say
// which it was only then, so while the turn runs, undecided text streams as the execution card's
// last row and becomes the answer when the turn ends. It waits this long before it is drawn, so a
// preamble that a call follows at once goes straight into the stream.
export const UNDECIDED_TEXT_HOLD_MS = 300

// Whether undecided text may be drawn: at once when it is not undecided, otherwise once it has
// streamed for the hold. Text that is cleared (moved to the stream) starts the hold again.
export function useUndecidedTextVisible(undecided = false, hasText = false, holdMs = UNDECIDED_TEXT_HOLD_MS) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!undecided || !hasText) {
      setHeld(false)
      return undefined
    }
    const timer = setTimeout(() => setHeld(true), holdMs)
    return () => clearTimeout(timer)
  }, [undecided, hasText, holdMs])
  return !undecided || held
}

// Where a turn's message text goes: the answer bubble, the execution stream's last row, or
// nowhere yet (held). `visible` is useUndecidedTextVisible's result.
export function placeUndecidedText({
  isLiveTurn = false, isAssistant = false, finalAnswerPhase = false, hasText = false, cardShown = false,
  visible = true, text = '',
} = {}) {
  const undecided = isLiveTurn && isAssistant && finalAnswerPhase !== true
  // With no execution card drawn, the text has nowhere else to go than the answer.
  const inStream = undecided && hasText && cardShown
  return {
    undecided,
    showBubble: !inStream && (!undecided || visible),
    pendingAnswerText: inStream && visible ? String(text || '') : '',
  }
}

// When a tool call follows, the pending text is cleared at once while the card draws its rows from a
// deferred copy of the turn, so its commentary row can arrive a render later. The card keeps the
// pending text until one of its rows holds it, or this long at most.
export const PENDING_TEXT_LINGER_MS = 2000

const squash = (value = '') => String(value || '').replace(/\s+/g, ' ').trim()

// True when a commentary row of the stream holds this text (consecutive commentary merges).
// Commentary rows are normalized via normalizeReasoningPreview, so compare both forms.
export function streamShowsText(items = [], text = '') {
  const rawWanted = squash(text)
  if (!rawWanted) return false
  const normalizedWanted = squash(normalizeReasoningPreview(text))
  for (const item of items) {
    const rows = item?.kind === 'cluster' ? (item.items || []) : [item]
    for (const row of rows) {
      if (row?.kind !== 'commentary') continue
      const label = squash(row.label)
      if (label.includes(rawWanted) || (normalizedWanted && label.includes(normalizedWanted))) return true
    }
  }
  return false
}
