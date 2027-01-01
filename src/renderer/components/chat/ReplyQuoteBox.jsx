import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import { placeByPassage } from './reply-quote-selection.mjs'

/**
 * The box a note on a quoted passage is written in. `locate` gives the passage's place and the area to
 * stay in; without a place the box stays where it is. The note may be empty: the quote alone is enough.
 */
export default function ReplyQuoteBox({ quote, note = '', isNew = false, locate, onSave, onCancel }) {
  const { t } = useRendererTranslation(['core'])
  const formRef = useRef(null)
  const fieldRef = useRef(null)
  const [text, setText] = useState(note)
  const [place, setPlace] = useState(null)

  useLayoutEffect(() => {
    const form = formRef.current
    const fit = () => {
      const { anchor, bounds } = locate()
      if (!anchor) return
      // A narrow side panel is narrower than the box.
      form.style.maxWidth = `${bounds.width - 16}px`
      setPlace(placeByPassage({ anchor, bounds, size: { width: form.offsetWidth, height: form.offsetHeight } }))
    }
    fit()
    // The box grows with its text and moves with the passage.
    const observer = new ResizeObserver(fit)
    observer.observe(form)
    window.addEventListener('scroll', fit, true)
    window.addEventListener('resize', fit)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', fit, true)
      window.removeEventListener('resize', fit)
    }
  }, [locate])

  const placed = Boolean(place)
  useEffect(() => {
    if (!placed) return
    const field = fieldRef.current
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
  }, [placed])

  // A press anywhere else keeps what was written, a cleared note too; a new quote needs a note for that.
  const latest = useRef(null)
  latest.current = () => { if (text.trim() !== note.trim() && (text.trim() || !isNew)) onSave(text.trim()); else onCancel() }
  useEffect(() => {
    const onPointerDown = (event) => { if (!formRef.current?.contains(event.target)) latest.current() }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [])

  const label = t('core:chat.quote.placeholder', { defaultValue: 'Add a note (optional)' })
  return createPortal(
    <form
      ref={formRef}
      role="dialog"
      aria-label={t('core:chat.quote.button', { defaultValue: 'Quote' })}
      className="fixed z-[120] w-[320px] rounded-xl border border-surface-border bg-surface-raised p-2.5 text-[12px] text-text-primary shadow-lg"
      style={place || { left: 0, top: 0, visibility: 'hidden' }}
      onSubmit={(event) => { event.preventDefault(); onSave(text.trim()) }}
      onMouseDown={(event) => event.stopPropagation()}
      onPaste={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key !== 'Escape') return
        event.preventDefault()
        onCancel()
      }}
      data-field-box=""
      data-ui="reply-quote-box"
    >
      <p className="line-clamp-2 border-l-2 border-surface-border pl-2 text-[11px] leading-relaxed text-text-tertiary">{quote}</p>
      <textarea
        ref={fieldRef}
        rows={2}
        maxLength={4000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          onSave(text.trim())
        }}
        aria-label={label}
        placeholder={label}
        className="mt-2 block max-h-36 w-full resize-none [field-sizing:content] bg-transparent text-[12px] leading-relaxed text-text-primary outline-none placeholder:text-text-muted"
      />
      <span aria-hidden="true" data-field-ring="" className="pointer-events-none absolute inset-0 rounded-xl" />
      <div className="mt-1.5 flex items-center justify-end gap-1">
        <ActionButton size="xs" variant="ghost" onClick={onCancel}>{t('core:common.cancel', { defaultValue: 'Cancel' })}</ActionButton>
        <ActionButton size="xs" variant="primary" type="submit">
          {isNew ? t('core:chat.quote.add', { defaultValue: 'Add quote' }) : t('core:browserPreview.annotate.save', { defaultValue: 'Save' })}
        </ActionButton>
      </div>
    </form>,
    document.body,
  )
}
