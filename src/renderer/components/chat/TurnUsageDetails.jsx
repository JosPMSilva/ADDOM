import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { collectTurnSpend } from '../../../common/chat/thread-spend.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import SpendSummary from './SpendSummary.jsx'
import Icon from '../ui/Icon.jsx'
import { MESSAGE_ACTION_ICON_BUTTON_CLASS } from './chat-message-actions.mjs'

// A small panel on hover or focus, so reading the turn's usage never pushes the file card down.
// A tap opens it on touch; Escape, moving away or leaving focus closes it.
// Hover counts only when the pointer moves over the trigger: a live turn scrolls triggers
// under a resting pointer, and the browser reports those as enters.
// An agent conversation passes its own spend and label; the chat collects the turn's.
// With `icon`, the trigger is that icon alone and the label becomes its accessible name.
export default function TurnUsageDetails({ activities = [], spend: givenSpend = null, label = '', triggerClassName = '', icon = '' }) {
  const { t } = useRendererTranslation(['core'])
  const spend = useMemo(() => givenSpend || collectTurnSpend(activities), [activities, givenSpend])
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ left: 0, top: 0, ready: false })
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const focused = useRef(false)
  const hovered = useRef(false)
  const panelId = useId()
  // A compaction before the first request sends a newer estimate.
  const estimate = activities.findLast((activity) => activity?.eventKind === 'chat_cost_estimate')?.costEstimatePayload
  const hasUsage = Boolean(spend || estimate)
  useLayoutEffect(() => {
    if (!hasUsage) {
      hovered.current = false
      focused.current = false
      setOpen(false)
    }
  }, [hasUsage])
  useLayoutEffect(() => {
    if (!open || !hasUsage || !triggerRef.current || !panelRef.current) return undefined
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
  }, [open, hasUsage, spend, estimate])
  // Opened by the pointer, the focus is elsewhere, so Escape is caught wherever it is pressed.
  useEffect(() => {
    if (!open || !hasUsage) return undefined
    const close = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', close, true)
    return () => window.removeEventListener('keydown', close, true)
  }, [open, hasUsage])
  // Keep the parent actions row visible while the details popover is open without CSS :has().
  useLayoutEffect(() => {
    const actionsRow = triggerRef.current?.closest?.('[data-ui="message-actions"]')
    if (!actionsRow) return undefined
    if (open && hasUsage) actionsRow.setAttribute('data-details-open', 'true')
    else actionsRow.removeAttribute('data-details-open')
    return () => actionsRow.removeAttribute('data-details-open')
  }, [open, hasUsage])

  if (!hasUsage) return null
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
      <SpendSummary spend={spend} estimate={estimate} />
    </div>
  )
  return (
    <div
      className="relative inline-flex text-text-muted"
      data-ui="turn-usage-details"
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
        className={triggerClassName || (icon ? MESSAGE_ACTION_ICON_BUTTON_CLASS : 'inline-flex items-center rounded-sm text-[11px] leading-4 hover:text-text-secondary')}
        aria-label={icon ? (label || t('core:costUsage.details', { defaultValue: 'Turn details' })) : undefined}
        aria-describedby={panelId}
        onClick={() => setOpen(true)}
      >
        {icon ? <Icon name={icon} size={13} /> : (label || t('core:costUsage.details', { defaultValue: 'Turn details' }))}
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
