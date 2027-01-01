import React, { useCallback, useRef, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import ChipPopover from './ChipPopover.jsx'
import ReplyQuoteBox from './ReplyQuoteBox.jsx'

/** The passages quoted in an unsent message as one chip; its list opens a note to change it, or removes a quote. */
export default function ReplyQuotesChip({ quotes = [], disabled = false, onChange, onRemove }) {
  const { t } = useRendererTranslation(['core'])
  const chipRef = useRef(null)
  const [editingId, setEditingId] = useState('')
  const editing = quotes.find((quote) => quote.id === editingId)
  const locate = useCallback(() => {
    const anchor = chipRef.current?.getBoundingClientRect()
    const shell = chipRef.current?.parentElement?.getBoundingClientRect()
    return { anchor, bounds: { left: (shell?.left || 0) - 8, top: 0, width: (shell?.width || 0) + 16, height: window.innerHeight } }
  }, [])
  if (!quotes.length) return null
  const label = t('core:chat.quote.waiting', { count: quotes.length, defaultValue: '{count, plural, one {# quote} other {# quotes}}' })
  return (
    <span ref={chipRef} className="flex shrink-0">
      <ChipPopover
        label={label}
        disabled={disabled}
        dataUi="reply-quotes"
        chip={<><Icon name="quote" size={12} className="shrink-0 text-text-tertiary" aria-hidden="true" />{label}</>}
      >
        {(close) => (
          <ol>
            {quotes.map((quote) => {
              const remove = t('core:chat.composer.chips.remove', { name: quote.text || quote.quote, defaultValue: 'Remove {{name}}' })
              return (
                <li key={quote.id} className="flex items-center rounded-md hover:bg-surface-panel-alt">
                  <button
                    type="button"
                    onClick={() => { close(); setEditingId(quote.id) }}
                    className="min-w-0 flex-1 rounded-md py-1.5 pl-2 pr-3 text-left text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                  >
                    <span className="block truncate border-l-2 border-surface-border pl-2 text-[11px] text-text-tertiary">{quote.quote}</span>
                    {quote.text ? <span className="mt-0.5 block truncate text-text-primary">{quote.text}</span> : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(quote.id)}
                    className="mr-1 flex size-6 shrink-0 items-center justify-center rounded text-text-tertiary outline-none hover:bg-surface-border/60 hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent"
                    aria-label={remove}
                  >
                    <Icon name="x" size={11} />
                  </button>
                </li>
              )
            })}
          </ol>
        )}
      </ChipPopover>
      {editing ? (
        <ReplyQuoteBox
          key={editing.id}
          quote={editing.quote}
          note={editing.text}
          locate={locate}
          onCancel={() => { setEditingId(''); chipRef.current?.querySelector('button')?.focus() }}
          onSave={(text) => { setEditingId(''); onChange({ ...editing, text }) }}
        />
      ) : null}
    </span>
  )
}
