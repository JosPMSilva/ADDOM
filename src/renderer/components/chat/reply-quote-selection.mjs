import { placePageNote } from './page-note-placement.mjs'

const REPLY = '.final-answer-document'
const MAX_QUOTE_CHARS = 8000

const elementOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)

/** The selected passage when it starts in a reply inside `root` and ends there, with a range that follows it. */
export function readReplySelection({ root, selection } = {}) {
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null
  const range = selection.getRangeAt(0).cloneRange()
  const reply = elementOf(range.startContainer)?.closest(REPLY)
  if (!reply || !root.contains(reply)) return null
  if (!reply.contains(range.endContainer)) {
    // A triple click on the last paragraph ends at the very start of what follows the reply.
    if (range.endOffset !== 0) return null
    // A drag can end so too, further down: the selection itself stops at the reply, or its text would not.
    range.setEnd(reply, reply.childNodes.length)
    selection.removeAllRanges()
    selection.addRange(range.cloneRange())
  }
  const text = quoteText(selection.toString())
  return text ? { text, range } : null
}

export function quoteText(value = '') {
  const text = String(value).replace(/\r\n?/g, '\n').replace(/[^\S\n]+$/gm, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '')
  return text.length > MAX_QUOTE_CHARS ? `${text.slice(0, MAX_QUOTE_CHARS)}…` : text
}

/** Where something of `size` goes beside `anchor`: below it, or above without room, inside `bounds`. All in window pixels. */
export function placeByPassage({ anchor, bounds, size }) {
  const { form } = placePageNote({
    box: { x: anchor.left - bounds.left, y: anchor.top - bounds.top, width: anchor.width, height: anchor.height },
    page: { left: 0, top: 0, width: bounds.width, height: bounds.height },
    stage: bounds,
    form: size,
  })
  return { left: bounds.left + form.left, top: bounds.top + form.top }
}

/** The part of a passage's box that shows in `bounds`; null when it is scrolled away. */
export function visiblePart(rect, bounds) {
  const top = Math.max(rect.top, bounds.top)
  const bottom = Math.min(rect.bottom, bounds.top + bounds.height)
  if (!rect.width || bottom <= top) return null
  return { left: rect.left, top, width: rect.width, height: bottom - top }
}
