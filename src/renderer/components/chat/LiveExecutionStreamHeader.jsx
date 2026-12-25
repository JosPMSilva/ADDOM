import React, { useEffect, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import TurnUsageDetails from './TurnUsageDetails.jsx'
import Icon from '../ui/Icon.jsx'
import { MESSAGE_ACTION_ICON_BUTTON_CLASS } from './chat-message-actions.mjs'
import { formatExecutionTime } from './execution-time-format.mjs'
import TurnNotices, { NOTICE_ACTION_CLASS } from './TurnNotices.jsx'

function ElapsedHeaderLabel({ active = false, startedAt = 0, completedAt = 0, locale }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setTick((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
  const start = Number(startedAt || 0) || 0
  if (start <= 0) return null
  const end = active ? Date.now() : Number(completedAt || 0) || start
  return (
    <span className="chat-typo-exec-header-meta font-mono text-chat-meta">
      {formatExecutionTime({
        seconds: Math.max(0, (end - start) / 1000),
        startedAt: start,
        locale,
      })}
    </span>
  )
}

const ExecutionStreamHeaderDot = React.memo(function ExecutionStreamHeaderDot() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-1.5 w-1.5 rounded-full bg-accent-soft opacity-85 motion-safe:animate-pulse motion-safe:[animation-duration:820ms] motion-safe:[animation-timing-function:ease-in-out] motion-reduce:animate-none"
    />
  )
})

// Retry is an icon beside the Continue text, in that text's colour.
const RETRY_ICON_CLASS = MESSAGE_ACTION_ICON_BUTTON_CLASS.replace('text-text-tertiary', 'text-text-secondary')

const NO_NOTICES = Object.freeze([])

export default function LiveExecutionStreamHeader({
  t,
  expanded,
  onToggle,
  panelId,
  isLiveTurn,
  statusLabel,
  turn,
  onContinue,
  onRetry = null,
  filesHint = null,
  usageActivities = null,
  canExpand = true,
  collapsedSummary = '',
  failureSummary = '',
  quiet = false,
  notices = NO_NOTICES,
  onCompact = null,
  canSwitchAccount = false,
  actionsDisabled = false,
}) {
  const { locale } = useRendererTranslation()
  // A settled turn reads as one small line: status, what it did, and its run time.
  const quietLine = quiet
  const showUsageDetails = !isLiveTurn && Boolean(usageActivities)
  const HeaderElement = canExpand ? 'button' : 'div'
  const fileCount = Number(filesHint?.fileCount || 0) || 0
  const totalAdded = Number(filesHint?.totalAdded || 0) || 0
  const totalRemoved = Number(filesHint?.totalRemoved || 0) || 0
  const showFilesHint = fileCount > 0 && typeof filesHint?.onReveal === 'function'
  const filesUndone = filesHint?.undone === true
  const startedAt = Number(turn?.createdAt || 0) || 0
  const toggleLabel = expanded
    ? t('core:executionStream.header.hide', { defaultValue: 'Hide execution details' })
    : t('core:executionStream.header.show', { defaultValue: 'Show execution details' })

  const toggle = (
      <HeaderElement
        type={canExpand ? 'button' : undefined}
        onClick={canExpand ? onToggle : undefined}
        data-turn-header-dock-row="execution"
        className={[
          'flex min-w-0 items-center gap-2 rounded-md pl-2 text-left outline-none transition-colors',
          quietLine ? 'min-h-6 justify-start' : 'min-h-8 flex-1 justify-between',
          showUsageDetails ? 'pr-1.5' : 'pr-2',
          // The hover backdrop is what shows the row opens.
          canExpand || !quietLine ? 'hover:bg-surface-panel hover:text-text-primary' : '',
        ].filter(Boolean).join(' ')}
        data-quiet={quietLine ? 'true' : undefined}
        aria-expanded={canExpand ? expanded : undefined}
        aria-controls={panelId}
      >
        <div className={`flex min-w-0 items-center gap-2${quietLine ? '' : ' flex-1'}`}>
          {isLiveTurn && <ExecutionStreamHeaderDot />}
          {/* When a quiet summary is shown beside the status, keep the status intact so overflow clips only the summary. */}
          <span
            title={statusLabel}
            className={`chat-typo-exec-header-status ${quietLine && !expanded && collapsedSummary ? 'shrink-0 whitespace-nowrap font-normal text-text-secondary' : `min-w-0 shrink truncate ${quietLine ? 'font-normal' : 'font-medium'} text-text-secondary`}`}
          >
            {statusLabel}
          </span>
          {!expanded && collapsedSummary && (
            <span
              data-ui="execution-collapsed-summary"
              title={collapsedSummary}
              style={{ fontVariantLigatures: 'none', fontFeatureSettings: "'liga' 0, 'calt' 0" }}
              // Zero basis: the summary takes only the room the status leaves, so a fraction of a pixel never
              // truncates the status. On the settled line the row hugs its text, so the summary keeps its width
              // and absorbs all overflow first.
              className={`chat-typo-exec-header-meta min-w-0 truncate text-text-tertiary ${quietLine ? 'shrink-[1000]' : 'flex-1 basis-0'}`}
            >
              {collapsedSummary}
            </span>
          )}
          {/* Failed steps in a turn that finished are part of its summary, in the same quiet tone: the turn's
              own status says whether it failed, and each failed step is marked in the stream. */}
          {failureSummary && (
            // The settled line hugs its text, so a share of its width would cut even a short one: there it gives way
            // only once the summary has.
            // After the summary it reads as one more " · " part: the row's gap stands in for the space before the dot.
            <span className={`chat-typo-exec-header-meta min-w-0 ${quietLine ? 'shrink' : 'max-w-[50%] shrink-0'} truncate text-text-tertiary${!expanded && collapsedSummary ? ' -ml-1' : ''}`}
              title={failureSummary} data-ui="execution-failure-summary">
              {!expanded && collapsedSummary ? `· ${failureSummary}` : failureSummary}
            </span>
          )}
          {/* The dot separates the run time, so it goes when there is no time to show. */}
          {quietLine && startedAt > 0 && <span aria-hidden="true" data-ui="execution-quiet-separator" className="size-[3px] shrink-0 rounded-full bg-text-muted" />}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ElapsedHeaderLabel
            active={isLiveTurn}
            startedAt={startedAt}
            completedAt={Number(turn?.completedAt || turn?.updatedAt || 0) || 0}
            locale={locale}
          />
        </div>
        {canExpand && <span className="sr-only">{toggleLabel}</span>}
      </HeaderElement>
  )
  const actions = (
    <>
      {/* A turn with no answer row keeps its details here, outside the toggle so the two never nest. */}
      {showUsageDetails ? (
        // Close to the run time, with a clear gap between the row's hover backdrop and this button's.
        <span className="-ml-1 flex shrink-0" data-ui="turn-header-usage">
          <TurnUsageDetails activities={usageActivities} icon="info" />
        </span>
      ) : null}
      {showFilesHint ? (
        <button
          type="button"
          data-ui="turn-shell-files-hint"
          onClick={filesHint.onReveal}
          className="chat-typo-exec-header-meta shrink-0 rounded-md px-1.5 py-1 text-text-tertiary outline-none transition-colors hover:bg-surface-panel/70 hover:text-text-secondary"
          title={t('core:executionStream.header.showChanges', {
            defaultValue: 'Show changes',
          })}
          aria-label={t('core:executionStream.header.showChanges', {
            defaultValue: 'Show changes',
          })}
        >
          <span className="inline-flex items-center gap-1.5">
            {filesUndone ? (
              <span className="inline-flex items-center gap-1" data-ui="turn-files-undone">
                <Icon name="arrow-counter-clockwise" size={11} aria-hidden="true" />
                {t('core:executionStream.header.undone', { defaultValue: 'Undone' })}
              </span>
            ) : null}
            <span>
              {t('core:executionStream.header.fileCount', { count: fileCount })}
            </span>
            {/* A zero count is left out, as in Changes and Git. */}
            {totalAdded > 0 ? <span className={filesUndone ? undefined : 'text-success'}>+{totalAdded}</span> : null}
            {totalRemoved > 0 ? <span className={filesUndone ? undefined : 'text-danger'}>−{totalRemoved}</span> : null}
          </span>
        </button>
      ) : null}
      {onContinue || onRetry ? (
        <div className="flex shrink-0 items-center" data-ui="turn-recovery-actions">
          {onContinue ? (
            <button
              type="button"
              data-ui="interrupted-turn-continue"
              onClick={onContinue}
              className={NOTICE_ACTION_CLASS}
            >
              {t('core:executionStream.actions.continue', { defaultValue: 'Continue in composer' })}
            </button>
          ) : null}
          {onRetry ? (
            <button type="button" data-ui="turn-retry" onClick={onRetry} className={RETRY_ICON_CLASS}
              aria-label={t('core:messageActions.retry', { defaultValue: 'Retry' })}
              title={t('core:messageActions.retryHint', { defaultValue: 'Run this request again from the start' })}>
              <Icon name="arrow-clockwise" size={10} />
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  )
  const failed = notices.some((notice) => notice.id === 'turn-failure-notice')
  const shownNotices = failed && fileCount > 0 && !filesUndone
    ? [...notices, { id: 'turn-files-kept', tone: 'quiet', text: t('core:executionStream.header.filesKept', { defaultValue: 'The files changed in this turn are kept.' }) }]
    : notices
  return <TurnNotices notices={shownNotices} lead={toggle} actions={actions} onCompact={onCompact} canSwitchAccount={canSwitchAccount} actionsDisabled={actionsDisabled} />
}
