import React from 'react'

import { TIMELINE_HOLD_POSITION_EVENT } from '../chat/use-chat-panel-bottom-anchor.mjs'
import { clearCarriedReadingAnchor, readCarriedConversation } from './agent-conversation-placement.mjs'

/** The turn at the top edge and how far into it the reader is: the two places wrap text differently. */
export function readReadingAnchor(node) {
  if (!node) return null
  const top = node.getBoundingClientRect().top
  for (const turn of node.querySelectorAll('[data-agent-turn-id]')) {
    const box = turn.getBoundingClientRect()
    if (box.bottom <= top || box.height <= 0) continue
    return { turnId: turn.dataset.agentTurnId, fraction: Math.max(0, (top - box.top) / box.height) }
  }
  return null
}

/** Reopens a moved agent at the turn it was being read at; one read at its end stays at the end. */
export function useRestoredReadingAnchor({ selectionKey, scrollContainerRef, ready }) {
  React.useEffect(() => {
    const anchor = ready ? readCarriedConversation(selectionKey)?.readingAnchor : null
    if (!anchor) return undefined
    let frame = 0
    let attempts = 0
    // After the view's own opening scroll, which runs in the first frame.
    const restore = () => {
      attempts += 1
      const node = scrollContainerRef.current
      const turn = node && attempts > 1
        ? [...node.querySelectorAll('[data-agent-turn-id]')].find((entry) => entry.dataset.agentTurnId === anchor.turnId)
        : null
      if (turn) {
        const box = turn.getBoundingClientRect()
        node.dispatchEvent(new Event(TIMELINE_HOLD_POSITION_EVENT))
        node.scrollTop += box.top + (box.height * anchor.fraction) - node.getBoundingClientRect().top
        clearCarriedReadingAnchor()
      } else if (attempts < 10) frame = window.requestAnimationFrame(restore)
      else clearCarriedReadingAnchor()
    }
    frame = window.requestAnimationFrame(restore)
    return () => window.cancelAnimationFrame(frame)
  }, [ready, scrollContainerRef, selectionKey])
}
