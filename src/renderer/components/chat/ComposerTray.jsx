import React, { useLayoutEffect, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import AttachedImagePreview from './AttachedImagePreview.jsx'
import ChipPopover from './ChipPopover.jsx'
import ComposerBlockChips from './ComposerBlockChips.jsx'
import PageNotesChip from './PageNotesChip.jsx'
import ReplyQuotesChip from './ReplyQuotesChip.jsx'
import { isNoteBlock } from './composer-segments.mjs'

/**
 * What goes with the message, in one row above the input: files, pastes, then the quotes from
 * replies and the notes on the browser's page as one chip each. Files and pastes that do not fit wait behind "+N".
 */
export default function ComposerTray({ images = [], blocks = [], disabled = false, onOpenBlock, onRemoveBlock, onChangeQuote, onOutlineNote, ...imageProps }) {
  const { t } = useRendererTranslation(['core'])
  const trayRef = useRef(null)
  const rowRef = useRef(null)
  const notes = blocks.filter((block) => block.type === 'page_note')
  const quotes = blocks.filter((block) => block.type === 'reply_quote')
  const pastes = blocks.filter((block) => !isNoteBlock(block))
  const total = images.length + pastes.length
  const [hidden, setHidden] = useState(0)

  // The row wraps and shows its first line only, so a chip that does not fit is one that wrapped.
  useLayoutEffect(() => {
    const row = rowRef.current
    if (!row) { setHidden(0); return undefined }
    const chips = [...row.querySelectorAll('[data-ui="attached-preview-item"], [data-ui="chat-composer-chip"]')]
    const fit = () => {
      row.style.width = ''
      const top = chips[0]?.offsetTop
      const shown = chips.filter((chip) => chip.offsetTop === top)
      for (const chip of chips) chip.inert = !shown.includes(chip)
      // As wide as its chips, so "+N" follows the last one.
      const last = shown.at(-1)
      if (last && shown.length < chips.length) row.style.width = `${Math.ceil(last.getBoundingClientRect().right - row.getBoundingClientRect().left)}px`
      setHidden(chips.length - shown.length)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(trayRef.current)
    return () => observer.disconnect()
  }, [images, blocks, hidden])

  if (!total && !notes.length && !quotes.length) return null
  const shown = total - hidden
  const more = t('core:chat.composer.chips.more', { count: hidden, defaultValue: '{count, plural, one {# more} other {# more}}' })
  const chipsOf = (someImages, somePastes, onOpen = onOpenBlock) => (
    <>
      <AttachedImagePreview images={someImages} {...imageProps} />
      <ComposerBlockChips blocks={somePastes} disabled={disabled} onOpen={onOpen} onRemove={onRemoveBlock} />
    </>
  )
  return (
    <div ref={trayRef} className="flex min-w-0 gap-1.5 py-1.5" data-ui="chat-composer-tray">
      {total > 0 ? (
        <div ref={rowRef} className="relative flex h-7 min-w-0 flex-wrap gap-1.5 overflow-hidden">{chipsOf(images, pastes)}</div>
      ) : null}
      {hidden > 0 ? (
        <ChipPopover label={more} chip={`+${hidden}`} disabled={disabled} dataUi="chat-composer-more">
          {(close) => (
            <div className="flex flex-col gap-1.5 p-1 [&_[data-ui=attached-preview-item]_button:last-child]:ml-auto [&_[data-ui^=attached]]:max-w-none [&_li]:max-w-none">
              {chipsOf(images.slice(shown), pastes.slice(Math.max(0, shown - images.length)), (id) => { close(); onOpenBlock(id) })}
            </div>
          )}
        </ChipPopover>
      ) : null}
      <ReplyQuotesChip quotes={quotes} disabled={disabled} onChange={onChangeQuote} onRemove={onRemoveBlock} />
      <PageNotesChip notes={notes} disabled={disabled} onOpen={onOpenBlock} onRemove={onRemoveBlock} onOutline={onOutlineNote} />
    </div>
  )
}
