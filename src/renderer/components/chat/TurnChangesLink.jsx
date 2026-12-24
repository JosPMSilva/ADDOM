import React, { useMemo } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import { summarizeTurnFileChanges } from './turn-file-changes.mjs'
import { useShowTurnChanges } from './use-show-turn-changes.mjs'

/** A turn's changed-files count on its own line, for turns without an execution header. */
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
        className="-mx-1.5 inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12px] text-text-tertiary outline-none transition-colors hover:bg-surface-panel-alt hover:text-text-secondary"
      >
        <Icon name={undone ? 'arrow-counter-clockwise' : 'plus-minus'} size={14} />
        {undone ? <span data-ui="turn-files-undone">{t('core:executionStream.header.undone', { defaultValue: 'Undone' })}</span> : null}
        <span>{t('core:executionStream.header.fileCount', { defaultValue: '{count, plural, one {# file} other {# files}}', count: summary.fileCount })}</span>
        {summary.totalAdded > 0 ? <span className={`${undone ? '' : 'changes-count-add '}font-mono text-[11.5px]`}>+{summary.totalAdded}</span> : null}
        {summary.totalRemoved ? <span className={`${undone ? '' : 'changes-count-del '}font-mono text-[11.5px]`}>−{summary.totalRemoved}</span> : null}
      </button>
    </div>
  )
}
