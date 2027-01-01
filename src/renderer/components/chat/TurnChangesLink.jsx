import React, { useMemo } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'

/** A turn's changed-files count, beside its web sources under the answer. */
export default function TurnChangesLink({ turnId = '', fileRows = [], undone = false }) {
  const { t } = useRendererTranslation(['core'])
  const showChanges = useShowTurnChanges(turnId)
  const summary = useMemo(() => summarizeTurnFileChanges(Array.isArray(fileRows) ? fileRows : []), [fileRows])
  if (!(summary?.fileCount > 0)) return null
  return (
    <div data-turn-shell-slot="files">
      <button
        type="button"
        data-ui="turn-shell-files-link"
        onClick={showChanges}
        title={t('core:executionStream.header.showChanges', { defaultValue: 'Show changes' })}
        className="-ml-1.5 inline-flex h-6 items-center gap-1.5 rounded-md px-1.5 text-xs text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary"
      >
        <Icon name={undone ? 'arrow-counter-clockwise' : 'file-diff'} size={13} />
        {undone ? <span data-ui="turn-files-undone">{t('core:executionStream.header.undone', { defaultValue: 'Undone' })}</span> : null}
        <span>{t('core:executionStream.header.fileCount', { defaultValue: '{count, plural, one {# file} other {# files}}', count: summary.fileCount })}</span>
        {summary.totalAdded > 0 ? <span className={`${undone ? '' : 'text-success '}tabular-nums`}>+{summary.totalAdded}</span> : null}
        {summary.totalRemoved ? <span className={`${undone ? '' : 'text-danger '}tabular-nums`}>−{summary.totalRemoved}</span> : null}
      </button>
    </div>
  )
}
