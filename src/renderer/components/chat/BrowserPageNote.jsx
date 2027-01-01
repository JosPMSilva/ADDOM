import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ActionButton from '../ui/ActionButton.jsx'
import { placePageNote } from './page-note-placement.mjs'

/** The box a note is written in, beside its element, over a still of the page. */
export default function BrowserPageNote({ draft, pageRef, viewport, stage, onText, onClose }) {
  const { t } = useRendererTranslation(['core'])
  const formRef = useRef(null)
  const fieldRef = useRef(null)
  const [text, setText] = useState(draft.text)
  const [place, setPlace] = useState(null)

  useLayoutEffect(() => {
    const page = pageRef.current
    const form = formRef.current
    if (!page || !form) return undefined
    const fit = () => setPlace(placePageNote({
      box: draft.box,
      scale: viewport?.width > 0 ? page.offsetWidth / viewport.width : 1,
      page: { left: page.offsetLeft, top: page.offsetTop, width: page.offsetWidth, height: page.offsetHeight },
      stage,
      form: { width: form.offsetWidth, height: form.offsetHeight },
    }))
    fit()
    // The box grows with its text.
    const observer = new ResizeObserver(fit)
    observer.observe(form)
    return () => observer.disconnect()
  }, [draft, pageRef, stage, viewport])
  // The box takes the keyboard once it has its place: a hidden field cannot.
  const placed = Boolean(place)
  useEffect(() => {
    if (!placed) return
    fieldRef.current?.focus({ preventScroll: true })
    fieldRef.current?.setSelectionRange(fieldRef.current.value.length, fieldRef.current.value.length)
  }, [placed])
  // A press anywhere else keeps the note. On the page it goes on choosing; elsewhere it does its own thing.
  useEffect(() => {
    const onPointerDown = (event) => { if (!formRef.current?.contains(event.target)) onClose() }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [onClose])

  const save = () => { if (text.trim()) onClose() }
  const title = draft.note.elementName
  return (
    <div className="absolute inset-0 z-10 overflow-clip" data-browser-page-dialog="" data-ui="browser-page-note">
      {place ? <div aria-hidden="true" className="pointer-events-none absolute border-2 border-accent bg-accent/15" style={place.outline} /> : null}
      <form
        ref={formRef}
        role="dialog"
        aria-label={title}
        className="absolute w-[300px] max-w-[calc(100%-1rem)] rounded-xl border border-surface-border bg-surface-raised p-2.5 text-[12px] text-text-primary shadow-lg"
        style={place ? place.form : { visibility: 'hidden' }}
        onSubmit={(event) => { event.preventDefault(); save() }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          onClose({ keep: false })
        }}
      >
        <p className="truncate text-[11px] text-text-tertiary" title={draft.note.element}>{title}</p>
        <textarea
          ref={fieldRef}
          rows={2}
          maxLength={4000}
          value={text}
          onChange={(event) => { setText(event.target.value); onText(event.target.value) }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            save()
          }}
          aria-label={t('core:browserPreview.annotate.placeholder', { defaultValue: 'What should change?' })}
          placeholder={t('core:browserPreview.annotate.placeholder', { defaultValue: 'What should change?' })}
          className="mt-1.5 block max-h-36 w-full resize-none [field-sizing:content] bg-transparent text-[12px] leading-relaxed text-text-primary outline-none placeholder:text-text-muted"
        />
        <div className="mt-1.5 flex items-center justify-end gap-1">
          <ActionButton size="xs" variant="ghost" onClick={() => onClose({ keep: false })}>{t('core:common.cancel', { defaultValue: 'Cancel' })}</ActionButton>
          <ActionButton size="xs" variant="primary" type="submit" disabled={!text.trim()}>
            {draft.isNew ? t('core:browserPreview.annotate.add', { defaultValue: 'Add note' }) : t('core:browserPreview.annotate.save', { defaultValue: 'Save' })}
          </ActionButton>
        </div>
      </form>
    </div>
  )
}
