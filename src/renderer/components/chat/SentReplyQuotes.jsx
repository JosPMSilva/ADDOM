import React, { useLayoutEffect, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { TIMELINE_HOLD_POSITION_EVENT } from './use-chat-panel-bottom-anchor.mjs'

/** One passage on three lines at most; a longer one opens to ten lines that scroll. */
function Quote({ quote, text }) {
  const { t } = useRendererTranslation(['core'])
  const ref = useRef(null)
  const [open, setOpen] = useState(false)
  const [clipped, setClipped] = useState(false)

  useLayoutEffect(() => {
    if (open) return undefined
    const passage = ref.current
    const measure = () => setClipped(passage.scrollHeight > passage.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(passage)
    return () => observer.disconnect()
  }, [open, quote])

  return (
    <li>
      <div className="border-l-2 border-current/25 pl-2.5">
        <blockquote ref={ref} className={`whitespace-pre-wrap opacity-70 ${open ? 'max-h-[10lh] overflow-y-auto overscroll-contain' : 'line-clamp-3'}`}>{quote}</blockquote>
        {clipped ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={(event) => {
              // The chat stays where it is while the message grows.
              event.currentTarget.dispatchEvent(new Event(TIMELINE_HOLD_POSITION_EVENT, { bubbles: true }))
              setOpen(!open)
            }}
            className="mt-0.5 rounded-sm text-left text-xs font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
          >
            {open
              ? t('core:chat.userMessage.showLess', { defaultValue: 'Show less' })
              : t('core:chat.contextMeter.showAll', { defaultValue: 'Show all' })}
          </button>
        ) : null}
      </div>
      {text ? <p className="mt-1 whitespace-pre-wrap">{text}</p> : null}
    </li>
  )
}

/** The passages a sent message quotes, each with the note on it, over the message's own text. */
export default function SentReplyQuotes({ quotes = [] }) {
  if (!quotes.length) return null
  return (
    <ul className="mb-2 flex flex-col gap-2.5 last:mb-0" data-ui="message-reply-quotes">
      {quotes.map((quote, index) => <Quote key={index} quote={quote.quote} text={quote.text} />)}
    </ul>
  )
}
