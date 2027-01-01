import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import ReplyQuoteBox from './ReplyQuoteBox.jsx'
import { createReplyQuoteBlock } from './composer-segments.mjs'
import { placeByPassage, readReplySelection, visiblePart } from './reply-quote-selection.mjs'

const HIGHLIGHT = 'reply-quote'

const endsOf = (selection) => [selection?.anchorNode, selection?.anchorOffset, selection?.focusNode, selection?.focusOffset]

/**
 * Quoting from the replies inside `rootRef`: a button beside the selected passage opens a box for a
 * note, and the quote goes to `onQuote`. The passage stays marked while the note is written.
 */
export default function ReplyQuoteLayer({ rootRef, onQuote }) {
  const { t } = useRendererTranslation(['core'])
  const buttonRef = useRef(null)
  const [picked, setPicked] = useState(null)
  const [writing, setWriting] = useState(false)
  const [place, setPlace] = useState(null)
  const writingRef = useRef(false)
  writingRef.current = writing

  const close = useCallback(() => {
    setPicked(null)
    setWriting(false)
  }, [])

  useEffect(() => {
    let timer = 0
    let before = []
    const read = () => {
      window.clearTimeout(timer)
      // The browser settles the selection after the press ends.
      timer = window.setTimeout(() => {
        // A press on an empty part of the chat leaves the old selection; it is not a new one.
        const selection = window.getSelection()
        if (endsOf(selection).every((end, index) => end === before[index])) return
        if (!writingRef.current) setPicked(readReplySelection({ root: rootRef.current, selection }))
      })
    }
    const onPointerUp = (event) => { if (event.button === 0 && !buttonRef.current?.contains(event.target)) read() }
    const onPointerDown = (event) => {
      if (writingRef.current || buttonRef.current?.contains(event.target)) return
      before = endsOf(window.getSelection())
      setPicked(null)
    }
    const onKeyUp = (event) => { if (event.key === 'Shift' || event.shiftKey) read() }
    const onSelectionChange = () => {
      before = []
      if (!writingRef.current && window.getSelection()?.isCollapsed) setPicked(null)
    }
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [rootRef])

  const range = picked?.range
  const locate = useCallback(() => {
    const bounds = rootRef.current.getBoundingClientRect()
    return { bounds, anchor: visiblePart(range.getBoundingClientRect(), bounds) }
  }, [range, rootRef])

  // The button sits at the end of the passage's last line that shows and moves with it.
  useLayoutEffect(() => {
    if (!range || writing) return undefined
    const fit = () => {
      const button = buttonRef.current
      if (!button || !rootRef.current) return
      const bounds = rootRef.current.getBoundingClientRect()
      const line = [...range.getClientRects()].findLast((rect) => rect.width > 1 && rect.height > 1 && visiblePart(rect, bounds))
      const anchor = line && visiblePart(line, bounds)
      const size = { width: button.offsetWidth, height: button.offsetHeight }
      setPlace(anchor ? placeByPassage({ anchor: { ...anchor, left: anchor.left + anchor.width - size.width / 2 }, bounds, size }) : null)
    }
    fit()
    window.addEventListener('scroll', fit, true)
    window.addEventListener('resize', fit)
    return () => {
      window.removeEventListener('scroll', fit, true)
      window.removeEventListener('resize', fit)
    }
  }, [range, rootRef, writing])

  // Writing the note moves the browser's own selection into the box.
  useEffect(() => {
    if (!writing || !range || !globalThis.CSS?.highlights) return undefined
    CSS.highlights.set(HIGHLIGHT, new Highlight(range))
    return () => { CSS.highlights.delete(HIGHLIGHT) }
  }, [range, writing])

  if (!picked) return null
  if (writing) {
    return (
      <ReplyQuoteBox
        quote={picked.text}
        isNew
        locate={locate}
        onCancel={close}
        onSave={(text) => {
          close()
          onQuote(createReplyQuoteBlock({ quote: picked.text, text }))
        }}
      />
    )
  }
  return createPortal(
    <button
      ref={buttonRef}
      type="button"
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => setWriting(true)}
      className="fixed z-[110] inline-flex h-7 items-center gap-1.5 rounded-md border border-surface-border bg-surface-raised px-2 text-[11.5px] text-text-primary shadow-lg outline-none transition-colors hover:border-border-hover focus-visible:ring-1 focus-visible:ring-accent"
      style={place || { left: 0, top: 0, visibility: 'hidden' }}
      data-ui="reply-quote-button"
    >
      <Icon name="quote" size={12} className="text-text-tertiary" aria-hidden="true" />
      {t('core:chat.quote.button', { defaultValue: 'Quote' })}
    </button>,
    document.body,
  )
}
