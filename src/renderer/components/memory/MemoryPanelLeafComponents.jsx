import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatDateTime, formatTime } from '../../i18n/formatters.mjs'
import { MemoProseMarkdown } from '../markdown/LazyMarkdownRenderer.jsx'

const QUIET_LINK_CLASS = 'text-[12px] text-text-muted transition-colors hover:text-text-primary focus-visible:underline'

function plainHistoryPreview(content = '') {
  return String(content || '').replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`]+/g, '').replace(/\s+/g, ' ').trim()
}

/** One message in the thread history list. */
function HistoryEventRow({ entry, selected = false, onSelect, locale }) {
  const { t } = useRendererTranslation(['core'])
  const isUser = entry.kind === 'user_message'
  return (
    <button
      type="button"
      id={`memory-history-${entry.eventId}`}
      data-memory-history-entry="true"
      aria-pressed={selected}
      onClick={() => onSelect?.(entry.eventId)}
      className={`grid w-full grid-cols-[4.75rem_minmax(0,1fr)] gap-x-4 rounded-md px-3 py-2.5 text-left transition-colors ${selected ? 'bg-surface-selected' : 'hover:bg-surface-panel/60'}`}
    >
      <span className="whitespace-nowrap pt-px text-[11.5px] tabular-nums text-text-muted">
        {formatTime(entry.createdAt, { locale, fallback: '' })}
      </span>
      <span className="min-w-0">
        <span className="block text-[11.5px] text-text-muted">
          {isUser
            ? t('core:memoryPanel.history.you', { defaultValue: 'You' })
            : t('core:memoryPanel.history.assistant', { defaultValue: 'Assistant' })}
        </span>
        <span className={`mt-0.5 line-clamp-2 break-words text-[13px] leading-snug ${isUser ? 'text-text-primary' : 'text-text-secondary'}`}>
          {plainHistoryPreview(entry.content)}
        </span>
      </span>
    </button>
  )
}

function HistoryEventDetail({ entry, locale }) {
  const { t } = useRendererTranslation(['core'])
  const isUser = entry.kind === 'user_message'
  return (
    <article data-memory-history-detail="true" className="flex select-text flex-col">
      <p className="text-[11.5px] text-text-muted">
        {formatDateTime(entry.createdAt, { locale, fallback: '-', dateStyle: 'medium', timeStyle: 'short' })}
      </p>
      <h3 className="mt-1 text-[15px] font-semibold tracking-tight text-text-primary font-display">
        {isUser
          ? t('core:memoryPanel.history.userMessage', { defaultValue: 'User message' })
          : t('core:memoryPanel.history.assistantMessage', { defaultValue: 'Assistant message' })}
      </h3>
      <div className="mt-3 break-words text-[13px] leading-relaxed text-text-secondary [&_code]:font-mono [&_li]:mb-1 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_pre]:overflow-x-auto [&_pre]:font-mono [&_pre]:text-xs [&_table]:mb-2 [&_table]:block [&_table]:overflow-x-auto [&_td]:py-0.5 [&_td]:pr-4 [&_th]:pr-4 [&_th]:text-left [&_th]:font-medium [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5">
        <MemoProseMarkdown text={entry.content} cacheKey={`memory-history:${entry.eventId}`} />
      </div>
    </article>
  )
}

function EmptyHistoryState({ hasThread }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="flex max-w-md flex-col gap-1.5 px-3 py-8">
      <p className="text-[13px] font-medium text-text-primary">
        {hasThread
          ? t('core:memoryPanel.history.emptyTitle', { defaultValue: 'No thread history yet' })
          : t('core:memoryPanel.history.noActiveThreadTitle', { defaultValue: 'No active thread selected' })}
      </p>
      <p className="text-[12.5px] leading-relaxed text-text-muted">
        {hasThread
          ? t('core:memoryPanel.history.emptyDescription', {
            defaultValue: 'User and assistant transcript events for this thread will appear here.',
          })
          : t('core:memoryPanel.history.noActiveThreadDescription', {
            defaultValue: 'Open or create a thread to inspect its transcript history.',
          })}
      </p>
    </div>
  )
}

export {
  EmptyHistoryState,
  HistoryEventDetail,
  HistoryEventRow,
  QUIET_LINK_CLASS as MEMORY_QUIET_LINK_CLASS,
}
