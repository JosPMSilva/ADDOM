import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  findTooltipAnchor,
  holdTooltipTitle,
  placeTooltip,
  releaseTooltipTitle,
  repeatsVisibleLabel,
  TOOLTIP_BESIDE_SELECTOR,
  TOOLTIP_DESCRIPTION_ID,
  TOOLTIP_HELD_ATTR as HELD_ATTR,
  TOOLTIP_HOVER_GRACE_MS,
  TOOLTIP_SLOW_ATTR,
  TOOLTIP_WARM_MS,
  tooltipShowDelay,
} from './app-tooltip-model.mjs'
import Icon from './Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'

// One line of text plus padding and border; anything taller has wrapped.
const SINGLE_LINE_MAX_PX = 30

/**
 * Replaces the native title tooltip across the app with one styled bubble. While a control
 * is hovered or focused its title moves to a data attribute, so the native box never opens;
 * the text stays with the control through aria-describedby (or aria-label, when the title was
 * its only name) and the title goes back when the control is left. The pointer can rest on
 * the bubble without closing it while clicks pass through to what lies under it, and Escape
 * closes it (WCAG 2.2 SC 1.4.13). It shows at most four lines: a tooltip is a hint, and long text
 * such as a whole script belongs in the view its control opens.
 *
 * A control with `data-tooltip-copy` also gets a copy button in its bubble, for text worth
 * pasting elsewhere (a file's full path); `data-tooltip-copy-label` names the button. Only that
 * bubble takes clicks. Focus never moves into a bubble, so the button is for the pointer only.
 */
export default function AppTooltipLayer() {
  const { t } = useRendererTranslation(['core'])
  const [tip, setTip] = useState(null)
  const [place, setPlace] = useState(null)
  const [copied, setCopied] = useState(false)
  const bubbleRef = useRef(null)

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    // Written as the control is held, so the description is there when focus lands; the
    // visible bubble only appears after the show delay.
    const description = document.createElement('div')
    description.id = TOOLTIP_DESCRIPTION_ID
    description.hidden = true
    document.body.appendChild(description)
    const hold = (el) => holdTooltipTitle(el, description)
    const release = releaseTooltipTitle
    let active = null // { el, viaFocus }
    let observer = null
    let timer = 0
    let graceTimer = 0
    let lastClosed = 0
    let shown = false
    let pointer = null

    const clearTimer = () => {
      if (timer) window.clearTimeout(timer)
      timer = 0
    }
    const clearGrace = () => {
      if (graceTimer) window.clearTimeout(graceTimer)
      graceTimer = 0
    }
    const close = () => {
      clearTimer()
      if (shown) lastClosed = Date.now()
      shown = false
      setTip(null)
    }
    const drop = () => {
      clearGrace()
      close()
      observer?.disconnect()
      observer = null
      release(active?.el)
      active = null
    }
    const show = () => {
      timer = 0
      const el = active?.el
      if (!el || !el.isConnected) return
      const text = el.getAttribute(HELD_ATTR) || ''
      if (!text.trim() || repeatsVisibleLabel(el, text)) return
      shown = true
      setTip({ text, el, copy: el.getAttribute('data-tooltip-copy') || '', copyLabel: el.getAttribute('data-tooltip-copy-label') || '', pointer: active.viaFocus ? null : pointer })
    }
    const activate = (el, viaFocus) => {
      drop()
      hold(el)
      active = { el, viaFocus }
      // A re-render can set a new title while the control is held; take it over too.
      observer = new MutationObserver(() => {
        if (el.getAttribute('title') === null) return
        hold(el)
        if (shown) setTip((prev) => (prev ? { ...prev, text: el.getAttribute(HELD_ATTR) || '' } : prev))
      })
      observer.observe(el, { attributes: true, attributeFilter: ['title'] })
      const warm = Date.now() - lastClosed < TOOLTIP_WARM_MS
      timer = window.setTimeout(show, tooltipShowDelay(el, { warm, viaFocus }))
    }

    const insideBubble = (x, y) => {
      const box = shown ? bubbleRef.current?.getBoundingClientRect() : null
      return Boolean(box) && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    }
    // The bubble lets clicks through to what lies under it, but the pointer may rest on it to
    // read it: inside its box it stays open (WCAG 2.2 SC 1.4.13).
    const track = (event) => {
      if (insideBubble(event.clientX, event.clientY)) {
        clearGrace()
        return
      }
      const anchor = findTooltipAnchor(event.target)
      if (anchor && anchor === active?.el) {
        clearGrace()
        return
      }
      if (!anchor) {
        if (!active || active.el.contains(event.target)) return
        // An open bubble waits briefly while the pointer crosses the gap to it.
        if (!shown) drop()
        else if (!graceTimer) graceTimer = window.setTimeout(drop, TOOLTIP_HOVER_GRACE_MS)
        return
      }
      activate(anchor, false)
    }
    const onPointerOver = (event) => {
      if (event.pointerType === 'touch') return
      pointer = { x: event.clientX, y: event.clientY }
      track(event)
    }
    // Leaving the bubble's box can happen inside one element, with no pointerover to tell.
    const onPointerMove = (event) => {
      if (!shown) pointer = { x: event.clientX, y: event.clientY }
      else if (event.pointerType !== 'touch') track(event)
    }
    const onPointerOut = (event) => {
      if (!event.relatedTarget && active && !active.viaFocus) drop()
    }
    const onPointerDown = (event) => {
      // A bubble with a copy button takes its own clicks.
      if (active?.el?.getAttribute('data-tooltip-copy') && insideBubble(event.clientX, event.clientY)) return
      // Like the native tooltip: a click hides it until the pointer leaves the control
      // (the control stays held, so hovering it again does not reopen it).
      if (active) close()
    }
    const onFocusIn = (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      let visible = false
      try { visible = target.matches(':focus-visible') } catch { visible = false }
      if (!visible) return
      const anchor = findTooltipAnchor(target)
      if (anchor && anchor !== active?.el) activate(anchor, true)
    }
    const onFocusOut = () => {
      if (active?.viaFocus) drop()
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape' || !active?.viaFocus) close()
    }
    const onScroll = () => {
      if (shown || timer) close()
    }

    const opts = { capture: true, passive: true }
    document.addEventListener('pointerover', onPointerOver, opts)
    document.addEventListener('pointermove', onPointerMove, opts)
    document.addEventListener('pointerout', onPointerOut, opts)
    document.addEventListener('pointerdown', onPointerDown, opts)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('focusout', onFocusOut, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('scroll', onScroll, opts)
    document.addEventListener('wheel', onScroll, opts)
    window.addEventListener('blur', drop)
    return () => {
      document.removeEventListener('pointerover', onPointerOver, opts)
      document.removeEventListener('pointermove', onPointerMove, opts)
      document.removeEventListener('pointerout', onPointerOut, opts)
      document.removeEventListener('pointerdown', onPointerDown, opts)
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('focusout', onFocusOut, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('scroll', onScroll, opts)
      document.removeEventListener('wheel', onScroll, opts)
      window.removeEventListener('blur', drop)
      drop()
      description.remove()
    }
  }, [])

  useEffect(() => { setCopied(false) }, [tip?.el, tip?.copy])

  // Measure, then place; the bubble stays invisible until it has a position.
  useLayoutEffect(() => {
    if (!tip) {
      setPlace(null)
      return
    }
    const bubble = bubbleRef.current
    if (!bubble || !tip.el.isConnected) return
    const size = { width: bubble.offsetWidth, height: bubble.offsetHeight }
    const next = placeTooltip({
      anchorRect: tip.el.getBoundingClientRect(),
      besideRect: tip.el.hasAttribute(TOOLTIP_SLOW_ATTR)
        ? tip.el.closest(TOOLTIP_BESIDE_SELECTOR)?.getBoundingClientRect()
        : null,
      pointer: tip.pointer,
      size,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    })
    setPlace({ ...next, multiline: size.height > SINGLE_LINE_MAX_PX })
  }, [tip])

  if (!tip || typeof document === 'undefined') return null
  return createPortal(
    // The held control carries this text through the hidden description node, so the
    // visible copy is hidden from assistive tech to avoid reading it twice.
    <div
      ref={bubbleRef}
      aria-hidden="true"
      data-ui="app-tooltip"
      data-side={place?.side || ''}
      className={[
        'fixed z-[1100] w-max max-w-[min(20rem,calc(100vw-16px))] whitespace-pre-line border border-surface-border bg-surface-panel px-2.5 py-1 text-[12px] leading-[18px] text-text-secondary shadow-[0_6px_18px_rgb(var(--theme-shadow-rgb)_/_0.16)] [overflow-wrap:anywhere]',
        tip.copy ? 'pointer-events-auto flex items-start gap-2 pr-1' : 'pointer-events-none',
        place?.multiline || tip.copy ? 'rounded-[10px]' : 'rounded-full',
        place ? 'visible' : 'invisible',
      ].join(' ')}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0 }}
    >
      {tip.copy ? (
        <>
          <span className="min-w-0 flex-1"><span className="line-clamp-4" data-ui="app-tooltip-text">{tip.text}</span></span>
          {/* Pointer only: focus never moves into a bubble, and the control has its own way to copy. */}
          <button
            type="button"
            tabIndex={-1}
            data-ui="app-tooltip-copy"
            onClick={() => { void writeClipboardText(tip.copy).then((ok) => setCopied(ok !== false)) }}
            className="mt-px flex h-[18px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-text-secondary outline-none transition-colors hover:bg-surface-panel-alt hover:text-text-primary"
          >
            <Icon name={copied ? 'check' : 'copy'} size={12} aria-hidden="true" />
            {/* Both words share one cell, so the button keeps its width and the text does not re-wrap. */}
            <span className="grid">
              <span className={`[grid-area:1/1] ${copied ? 'invisible' : ''}`}>{tip.copyLabel || t('core:messageActions.copy', { defaultValue: 'Copy' })}</span>
              <span className={`[grid-area:1/1] ${copied ? '' : 'invisible'}`}>{t('core:messageActions.copied', { defaultValue: 'Copied' })}</span>
            </span>
          </button>
        </>
      ) : <span className="line-clamp-4" data-ui="app-tooltip-text">{tip.text}</span>}
    </div>,
    document.body,
  )
}
