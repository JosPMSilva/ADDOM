import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'

/** The changes asked for but not submitted yet: the words each one is about, then what was asked. */
export default function PlanPendingChanges({ changes = [], disabled = false, onRemove }) {
  const { t } = useRendererTranslation(['core'])
  if (changes.length === 0) return null
  const removeLabel = t('core:companionDock.document.removeChange', { defaultValue: 'Remove change' })
  return (
    <ul className="max-h-40 shrink-0 space-y-2.5 overflow-y-auto border-b border-divider px-3 py-2" data-ui="managed-plan-pending-changes">
      {changes.map((change) => (
        <li key={change.id} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {change.blockText ? <p className="truncate text-[11px] text-text-tertiary">{change.blockText}</p> : null}
            <p className="whitespace-pre-wrap break-words text-xs text-text-primary">{change.instruction}</p>
          </div>
          <button type="button" onClick={() => onRemove(change.id)} disabled={disabled} aria-label={removeLabel} title={removeLabel}
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-text-tertiary outline-none hover:bg-surface-panel hover:text-text-primary disabled:opacity-50">
            <Icon name="x" size={12} />
          </button>
        </li>
      ))}
    </ul>
  )
}
