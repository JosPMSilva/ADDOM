import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import { ElapsedHeaderLabel } from './LiveTurnTail.jsx'
import TurnNotices, { NOTICE_ACTION_CLASS } from './TurnNotices.jsx'

/** How many files the turn changed, opening them in Changes. */
function TurnFilesHint({ t, filesHint = null }) {
  const fileCount = Number(filesHint?.fileCount || 0) || 0
  if (fileCount <= 0 || typeof filesHint?.onReveal !== 'function') return null
  const totalAdded = Number(filesHint.totalAdded || 0) || 0
  const totalRemoved = Number(filesHint.totalRemoved || 0) || 0
  const filesUndone = filesHint.undone === true
  return (
    <button
      type="button"
      data-ui="turn-shell-files-hint"
      onClick={filesHint.onReveal}
      className="chat-typo-exec-row-label shrink-0 rounded-md px-1.5 py-0.5 text-text-tertiary outline-none transition-colors hover:bg-surface-panel/70 hover:text-text-secondary"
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
  )
}

const NO_NOTICES = Object.freeze([])

export default function LiveExecutionStreamHeader({
  t,
  expanded,
  onToggle,
  panelId,
  isLiveTurn,
  waitingForUser = false,
  statusLabel,
  // A row above already moves, so this line's word does not.
  statusStill = false,
  showElapsed = true,
  turn,
  onContinue,
  onRetry = null,
  filesHint = null,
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
  const HeaderElement = canExpand ? 'button' : 'div'
  const fileCount = Number(filesHint?.fileCount || 0) || 0
  const filesUndone = filesHint?.undone === true
  const startedAt = Number(turn?.createdAt || 0) || 0
  const toggleLabel = expanded
    ? t('core:executionStream.header.hide', { defaultValue: 'Hide execution details' })
    : t('core:executionStream.header.show', { defaultValue: 'Show execution details' })
  const statusToneClass = isLiveTurn && !waitingForUser && !statusStill
    ? 'addom-shimmer-text-quiet'
    : 'text-text-tertiary'

  const toggle = (
      <HeaderElement
        type={canExpand ? 'button' : undefined}
        onClick={canExpand ? onToggle : undefined}
        data-turn-header-dock-row="execution"
        className={[
          'flex min-w-0 items-center gap-2 rounded-md pl-2 text-left outline-none transition-colors',
          quietLine ? 'min-h-7 py-0.5 justify-start' : 'min-h-8 flex-1 justify-between',
          'pr-2',
          // The hover backdrop is what shows the row opens.
          canExpand || !quietLine ? 'hover:bg-surface-panel hover:text-text-primary' : '',
        ].filter(Boolean).join(' ')}
        data-quiet={quietLine ? 'true' : undefined}
        aria-expanded={canExpand ? expanded : undefined}
        aria-controls={panelId}
      >
        <div className={`flex min-w-0 items-baseline gap-2${quietLine ? '' : ' flex-1'}`}>
          {/* When a quiet summary is shown beside the status, keep the status intact so overflow clips only the summary. */}
          <span
            title={statusLabel}
            className={`chat-typo-exec-header-status ${quietLine && !expanded && collapsedSummary ? `shrink-0 whitespace-nowrap font-normal ${statusToneClass}` : `min-w-0 shrink truncate font-normal ${statusToneClass}`}`}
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
              className={`chat-typo-exec-row-label min-w-0 truncate text-text-tertiary ${quietLine ? 'shrink-[1000]' : 'flex-1 basis-0'}`}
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
            <span className={`chat-typo-exec-row-label min-w-0 ${quietLine ? 'shrink' : 'max-w-[50%] shrink-0'} truncate text-text-tertiary${!expanded && collapsedSummary ? ' -ml-1' : ''}`}
              title={failureSummary} data-ui="execution-failure-summary">
              {!expanded && collapsedSummary ? `· ${failureSummary}` : failureSummary}
            </span>
          )}
        </div>
        {showElapsed && startedAt > 0 ? (
          <ElapsedHeaderLabel
            active={isLiveTurn}
            startedAt={startedAt}
            completedAt={Number(turn?.completedAt || turn?.updatedAt || 0) || 0}
            locale={locale}
          />
        ) : null}
        {canExpand && <span className="sr-only">{toggleLabel}</span>}
      </HeaderElement>
  )
  const actions = <TurnFilesHint t={t} filesHint={filesHint} />
  const recovery = onContinue || onRetry ? (
        <div className="flex shrink-0 items-center gap-1.5" data-ui="turn-recovery-actions">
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
            <button type="button" data-ui="turn-retry" onClick={onRetry} className={NOTICE_ACTION_CLASS}
              title={t('core:messageActions.retryHint', { defaultValue: 'Run this request again from the start' })}>
              {t('core:messageActions.retry', { defaultValue: 'Retry' })}
            </button>
          ) : null}
        </div>
  ) : null
  const failed = notices.some((notice) => notice.id === 'turn-failure-notice')
  const shownNotices = failed && fileCount > 0 && !filesUndone
    ? [...notices, { id: 'turn-files-kept', tone: 'quiet', text: t('core:executionStream.header.filesKept', { defaultValue: 'The files changed in this turn are kept.' }) }]
    : notices
  return <TurnNotices notices={shownNotices} lead={toggle} actions={actions} recovery={recovery} onCompact={onCompact} canSwitchAccount={canSwitchAccount} actionsDisabled={actionsDisabled} />
}
