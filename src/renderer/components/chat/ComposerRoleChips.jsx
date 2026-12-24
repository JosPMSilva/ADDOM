import React from 'react'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

export default function ComposerRoleChips({ roles = [], onRemove, disabled = false }) {
  const { t } = useRendererTranslation(['core'])
  if (!roles.length) return null
  return (
    <div className="mb-0.5 flex flex-wrap gap-1.5" data-ui="composer-role-chips">
      {roles.map((name) => (
        <span
          key={name}
          className={`inline-flex min-h-6 max-w-full items-center gap-1 rounded-lg bg-accent/10 pl-1.5 text-[11.5px] font-medium text-text-primary ${onRemove ? 'pr-0.5' : 'pr-2'}`}
        >
          <Icon name="user-circle" size={14} className="shrink-0 text-accent-soft" aria-hidden="true" />
          <span className="truncate" title={name}>{name}</span>
          {onRemove && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRemove(name)}
              aria-label={t('core:composerReferences.removeRole', { defaultValue: 'Remove {{name}} role', name })}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-border/45 hover:text-text-primary disabled:opacity-50"
            >
              <Icon name="x" size={11} aria-hidden="true" />
            </button>
          )}
        </span>
      ))}
    </div>
  )
}
