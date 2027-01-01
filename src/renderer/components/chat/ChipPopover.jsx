import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MenuSurface } from '../ui/MenuSurface.jsx'

const GAP = 6
const MARGIN = 8

/**
 * A chip that opens a small list. It opens above the chip, or below where there is no room, and stays
 * within its message or message box: the browser's page beside them is drawn above the app.
 * `children` gets a function that closes the list.
 */
export default function ChipPopover({ label, chip, children, disabled = false, dataUi, onClose }) {
  const buttonRef = useRef(null)
  const listRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState(null)
  const close = () => setOpen(false)

  useLayoutEffect(() => {
    if (!open) return undefined
    const button = buttonRef.current
    const fit = () => {
      const anchor = button.getBoundingClientRect()
      const area = button.closest('[data-ui="chat-composer-shell"], [data-ui="agent-conversation-composer-input-surface"], [data-ui="chat-message"]')
      const bounds = (area || button).getBoundingClientRect()
      if (area) listRef.current.style.maxWidth = `min(26rem, ${bounds.width}px)`
      const { offsetWidth: width, offsetHeight: height } = listRef.current
      const above = anchor.top - GAP - height
      setPlace({
        left: Math.max(MARGIN, Math.min(anchor.left, bounds.right - width)),
        top: above >= MARGIN ? above : Math.min(anchor.bottom + GAP, window.innerHeight - height - MARGIN),
      })
    }
    fit()
    listRef.current.focus({ preventScroll: true })
    // The list shrinks when something in it is removed.
    const observer = new ResizeObserver(fit)
    observer.observe(listRef.current)
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const closeOutside = (event) => {
      if (!listRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) setOpen(false)
    }
    const closeAlways = () => setOpen(false)
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('scroll', closeOutside, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', closeAlways)
    window.addEventListener('resize', closeAlways)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('scroll', closeOutside, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', closeAlways)
      window.removeEventListener('resize', closeAlways)
      onClose?.()
    }
  }, [open, onClose])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        onClick={() => { setPlace(null); setOpen(!open) }}
        className={`inline-flex h-7 shrink-0 items-center gap-1.5 self-start rounded-md border border-surface-border px-2 text-[11px] tabular-nums text-text-primary outline-none transition-colors hover:border-border-hover focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50 ${open ? 'bg-surface-selected' : 'bg-surface-panel'}`}
        data-ui={dataUi}
      >
        {chip}
      </button>
      {open ? createPortal(
        <MenuSurface
          ref={listRef}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className="fixed z-[120] max-h-[min(20rem,calc(100vh-16px))] w-max max-w-[min(26rem,calc(100vw-16px))] overflow-y-auto outline-none"
          style={place || { left: 0, top: 0, visibility: 'hidden' }}
          onMouseDown={(event) => event.stopPropagation()}
          data-ui={`${dataUi}-list`}
        >
          {children(close)}
        </MenuSurface>,
        document.body,
      ) : null}
    </>
  )
}
