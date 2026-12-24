import React, { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { TIMELINE_HOLD_POSITION_EVENT } from './use-chat-panel-bottom-anchor.mjs'

// A long request folds to its first lines so the thread stays readable. Display
// only: the full text stays in the page and in the message, so copy, edit and
// what the model receives are unchanged.
export const COLLAPSE_AFTER_LINES = 20
export const COLLAPSED_LINES = 10
const FADE = 'linear-gradient(to bottom, #000 calc(100% - 3lh), transparent)'
// The timeline unmounts rows out of view; a message the reader opened stays
// open when it scrolls back in, for as long as the window is open.
const openMessages = new Set()
// The fold each message last measured, so a row that scrolls back in mounts at
// its folded height. The timeline reads a row's height when it mounts, before
// this component's own measurement re-renders it; a pasted request read at its
// full height there moves the scroll offset by tens of thousands of pixels.
const measuredFolds = new Map()

function scrollParent(node) {
  for (let el = node?.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el)
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el
  }
  return null
}

export default function UserMessageCollapse({ stateKey = '', children }) {
  const { t } = useRendererTranslation(['core'])
  const contentId = useId()
  const ref = useRef(null)
  const buttonRef = useRef(null)
  const anchor = useRef(null)
  // undefined: not measured yet; null: short enough to show whole.
  const [fold, setFold] = useState(() => (stateKey && measuredFolds.has(stateKey) ? measuredFolds.get(stateKey) : undefined))
  const [expanded, setExpanded] = useState(() => Boolean(stateKey) && openMessages.has(stateKey))

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20
    const lines = Math.round(el.scrollHeight / lineHeight)
    const next = lines > COLLAPSE_AFTER_LINES
      ? { maxHeight: COLLAPSED_LINES * lineHeight, hiddenLines: lines - COLLAPSED_LINES }
      : null
    if (stateKey) measuredFolds.set(stateKey, next)
    setFold(current => current !== undefined && current?.maxHeight === next?.maxHeight && current?.hiddenLines === next?.hiddenLines ? current : next)
  }, [stateKey])

  useLayoutEffect(() => {
    measure()
    const el = ref.current
    if (!el || typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure])

  // Folding back keeps the toggle where it was on screen, so a reader who
  // scrolled to the end of a long message is not left far below it.
  useLayoutEffect(() => {
    const before = anchor.current
    anchor.current = null
    if (before == null || expanded || !buttonRef.current) return
    const scroller = scrollParent(buttonRef.current)
    if (scroller) scroller.scrollTop += buttonRef.current.getBoundingClientRect().top - before
  }, [expanded])

  const collapsed = Boolean(fold) && !expanded
  // Until measured, the text is held to the fold threshold: a short request
  // shows whole, and a long one is never laid out at its full height. The
  // measurement reads scrollHeight, which this cap does not change.
  const unmeasuredCap = fold === undefined && !expanded
  const toggle = () => {
    buttonRef.current?.dispatchEvent(new Event(TIMELINE_HOLD_POSITION_EVENT, { bubbles: true }))
    if (expanded) anchor.current = buttonRef.current?.getBoundingClientRect().top ?? null
    if (stateKey) {
      if (expanded) openMessages.delete(stateKey)
      else openMessages.add(stateKey)
    }
    setExpanded(!expanded)
  }

  return (
    <>
      <div
        ref={ref}
        id={contentId}
        data-ui="user-message-body"
        data-collapsed={collapsed ? 'true' : undefined}
        className={collapsed || unmeasuredCap ? 'overflow-hidden' : undefined}
        style={collapsed
          ? { maxHeight: fold.maxHeight, maskImage: FADE, WebkitMaskImage: FADE }
          : unmeasuredCap ? { maxHeight: `${COLLAPSE_AFTER_LINES}lh` } : undefined}
      >
        {children}
      </div>
      {fold && (
        <button
          ref={buttonRef}
          type="button"
          data-ui="user-message-expand"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={toggle}
          className="mt-1.5 whitespace-normal rounded-sm text-left text-xs font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
        >
          {expanded
            ? t('core:chat.userMessage.showLess', { defaultValue: 'Show less' })
            : t('core:chat.userMessage.showFull', {
              defaultValue: 'Show full message ({count, plural, one {# more line} other {# more lines}})',
              count: fold.hiddenLines,
            })}
        </button>
      )}
    </>
  )
}
