import React from 'react'
import { flushSync } from 'react-dom'

function nearestScrollContainer(node) {
  for (let element = node?.parentElement; element; element = element.parentElement) {
    const overflowY = window.getComputedStyle(element).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return element
  }
  return null
}

// Reveals when the row scrolls within `revealMargin` of the viewport and keeps
// what is on screen in place, so older entries arrive above it as the reader
// scrolls up. The button stays for keyboard use. Each reveal observes again, so
// the next batch follows while the row is still near: a batch can add nothing
// visible (steps of a turn already shown) and leave the hidden count unchanged.
function useRevealOnScroll({ rowRef, enabled, revealKey, revealMargin, onClick, onRevealed }) {
  const [revealCount, setRevealCount] = React.useState(0)
  const onClickRef = React.useRef(onClick)
  const onRevealedRef = React.useRef(onRevealed)
  onClickRef.current = onClick
  onRevealedRef.current = onRevealed

  React.useEffect(() => {
    const row = rowRef.current
    if (!enabled || !row || typeof IntersectionObserver !== 'function') return undefined
    const scroller = nearestScrollContainer(row)
    if (!scroller) return undefined
    let revealed = false
    const observer = new IntersectionObserver((entries) => {
      if (revealed || !entries.some((entry) => entry.isIntersecting)) return
      // A view that does not scroll was not scrolled up to reach the row.
      if (scroller.scrollHeight <= scroller.clientHeight) return
      revealed = true
      const fromBottom = scroller.scrollHeight - scroller.scrollTop
      flushSync(() => onClickRef.current?.())
      scroller.scrollTop = scroller.scrollHeight - fromBottom
      onRevealedRef.current?.()
      setRevealCount((count) => count + 1)
    }, { root: scroller, rootMargin: `${Math.max(0, Number(revealMargin) || 0)}px 0px 0px 0px` })
    observer.observe(row)
    return () => observer.disconnect()
  }, [enabled, revealCount, revealKey, revealMargin, rowRef])
}

export default function HistoryRevealControl({
  label,
  ariaLabel = '',
  onClick,
  className = '',
  dataUi = 'history-reveal-control',
  revealOnScroll = false,
  revealKey = '',
  revealMargin = 0,
  onRevealed = null,
}) {
  const rowRef = React.useRef(null)
  useRevealOnScroll({ rowRef, enabled: revealOnScroll, revealKey, revealMargin, onClick, onRevealed })
  return (
    <div ref={rowRef} className={`flex w-full items-center gap-2 py-1 ${className}`.trim()} data-ui={`${dataUi}-row`}>
      <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-surface-border/45" />
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel || label}
        className="inline-flex min-h-7 shrink-0 items-center rounded-md px-2 font-display text-[11px] font-medium tracking-normal text-text-muted transition-colors duration-150 hover:bg-surface-panel/55 hover:text-text-primary"
        data-ui={dataUi}
      >
        {label}
      </button>
      <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-surface-border/45" />
    </div>
  )
}
