import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import SpendSummary from './SpendSummary.jsx'
import Icon from '../ui/Icon.jsx'
import { MESSAGE_ACTION_ICON_BUTTON_CLASS } from './chat-message-actions.mjs'

// What an agent used and may do with files, in a small panel on hover or focus that never moves the page.
// A tap opens it on touch; Escape, moving away or leaving focus closes it.
// Hover counts only when the pointer moves over the trigger: a scrolling chat puts triggers
// under a resting pointer, and the browser reports those as enters.
export default function UsageDetails({ spend = null, note = '' }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ left: 0, top: 0, ready: false })
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const focused = useRef(false)
  const hovered = useRef(false)
  const panelId = useId()
  const hasDetails = Boolean(spend || note)
  useLayoutEffect(() => {
    if (!hasDetails) {
      hovered.current = false
      focused.current = false
      setOpen(false)
    }
  }, [hasDetails])
  useLayoutEffect(() => {
    if (!open || !hasDetails || !triggerRef.current || !panelRef.current) return undefined
    const update = () => {
      const anchor = triggerRef.current.getBoundingClientRect()
      const panel = panelRef.current.getBoundingClientRect()
      const margin = 8
      const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - panel.width - margin))
      const above = anchor.top - panel.height
      const top = above >= margin ? above : Math.max(margin, Math.min(anchor.bottom, window.innerHeight - panel.height - margin))
      setPosition({ left, top, ready: true })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(panelRef.current)
    observer.observe(triggerRef.current)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, hasDetails, spend])
  // Opened by the pointer, the focus is elsewhere, so Escape is caught wherever it is pressed.
  useEffect(() => {
    if (!open || !hasDetails) return undefined
    const close = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', close, true)
    return () => window.removeEventListener('keydown', close, true)
  }, [open, hasDetails])

  if (!hasDetails) return null
  const enter = () => { hovered.current = true; setOpen(true) }
  const move = event => {
    if (!hovered.current && event.pointerType !== 'touch' && (event.movementX || event.movementY)) enter()
  }
  const leave = event => {
    const target = event.relatedTarget
    if (target?.nodeType && (triggerRef.current?.contains(target) || panelRef.current?.contains(target))) return
    hovered.current = false
    if (!focused.current) setOpen(false)
  }
  const panel = (
    // Static text shown on hover or focus that never takes focus: a tooltip (APG Tooltip). The
    // trigger references it once, as its description; it has no name of its own, so the
    // description is the usage text itself.
    <div id={panelId} role="tooltip" className="max-h-[calc(100vh-24px)] overflow-auto rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 shadow-lg">
      {spend ? <SpendSummary spend={spend} /> : null}
      {note ? <p className="mt-1.5 first:mt-0 text-[11px] leading-snug text-text-tertiary">{note}</p> : null}
    </div>
  )
  return (
    <div
      className="relative inline-flex text-text-muted"
      data-ui="agent-usage-details"
      data-open={open ? 'true' : undefined}
      onPointerMove={move}
      onMouseLeave={leave}
      onFocus={() => { focused.current = true; setOpen(true) }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && !panelRef.current?.contains(event.relatedTarget)) {
          focused.current = false
          if (!hovered.current) setOpen(false)
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={MESSAGE_ACTION_ICON_BUTTON_CLASS}
        aria-label={t('core:agentConversation.usage', { defaultValue: 'Usage' })}
        aria-describedby={panelId}
        onClick={() => setOpen(true)}
      >
        <Icon name="info" size={13} />
      </button>
      {open && typeof document !== 'undefined' ? createPortal(
        <div ref={panelRef} className="fixed z-[80] w-max max-w-[min(22rem,80vw)] py-1"
          style={{ left: position.left, top: position.top, visibility: position.ready ? 'visible' : 'hidden' }}
          onMouseEnter={enter} onMouseLeave={leave}>
          {panel}
        </div>, document.body,
      ) : <div hidden>{panel}</div>}
    </div>
  )
}
