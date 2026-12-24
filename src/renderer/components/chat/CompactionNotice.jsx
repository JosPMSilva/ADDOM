import { memo, useId, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import AssistantRichContent from './AssistantRichContent.jsx'
import ExecutionStatusMark, { ExecutionRowCaret } from './ExecutionStatusMark.jsx'
import { buildCompactionNotice } from './compaction-notice-model.mjs'

const ROW = 'group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35'
const COMPACTION_ICON = 'arrows-in-line-vertical'

// A compaction as an ordinary stream row: "Context compacted", one tone up from the step rows and
// semibold, with its own mark. Opened, it says how many steps the summary replaced and the token
// change, then the summary in a capped box.
function CompactionNotice({ activity = null, className = '' }) {
  const { t, locale } = useRendererTranslation(['core'])
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const notice = buildCompactionNotice(activity, { t, locale })
  if (!notice) return null
  const facts = [notice.detail, notice.tokens].filter(Boolean)
  const expandable = facts.length > 0 || Boolean(notice.summary)
  const label = (
    <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
      <span className="chat-typo-exec-row-label min-w-0 truncate font-semibold text-text-secondary">{notice.title}</span>
      <span className="flex shrink-0 items-center gap-1">
        {expandable ? <ExecutionRowCaret open={open} className="text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" /> : null}
        <ExecutionStatusMark icon={COMPACTION_ICON} aria-hidden="true" />
      </span>
    </span>
  )
  return (
    <div data-ui="compaction-notice" data-compaction-kind={notice.kind} className={className}>
      {expandable ? (
        <button type="button" className={ROW} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)} data-ui="compaction-notice-toggle">
          {label}
        </button>
      ) : <div className="flex min-h-7 w-full items-center px-2 py-0.5">{label}</div>}
      {open ? (
        <div id={panelId} className="px-2 pb-2 pt-1" data-ui="compaction-notice-detail">
          {facts.length > 0 ? (
            <p className="chat-typo-exec-header-meta flex flex-wrap items-center gap-x-1.5 tabular-nums text-text-tertiary">
              {facts.map((fact, index) => (
                <span key={fact} className="contents">
                  {index > 0 ? <span aria-hidden="true">·</span> : null}
                  <span
                    data-ui={fact === notice.tokens ? 'compaction-notice-count' : undefined}
                    title={fact === notice.tokens && notice.estimated ? t('core:executionStream.compaction.notice.estimateHint') : undefined}
                  >{fact}</span>
                </span>
              ))}
            </p>
          ) : null}
          {notice.summary ? (
            <div
              role="region"
              aria-label={t('core:executionStream.compaction.notice.summaryLabel')}
              className="mt-1.5 max-h-[220px] overflow-auto rounded-lg border border-divider bg-surface-panel-alt/40 px-3 py-2 text-text-secondary select-text"
              data-ui="compaction-notice-summary"
            >
              <AssistantRichContent
                text={notice.summary}
                keyPrefix={`compaction-summary:${panelId}`}
                mode="execution-stream"
                typographyRole="exec-reasoning"
                className="max-w-none"
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// A compaction that never applied in a settled turn failed; the turn's error says why, right below.
export function CompactionFailedRow() {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="flex min-h-7 w-full items-center px-2 py-0.5" data-ui="compaction-notice" data-compaction-kind="failed">
      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <span className="chat-typo-exec-row-label min-w-0 truncate font-semibold text-text-secondary">{t('core:executionStream.compaction.failedTitle')}</span>
        <ExecutionStatusMark mark="×" role="img" aria-label={t('core:executionStream.status.failed')} />
      </span>
    </div>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default memo(CompactionNotice)
