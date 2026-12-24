import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from './Icon.jsx'

/** A shorter list is quicker to read than to filter. */
export const FILTER_FROM_FILES = 8

/** The field that narrows a list of files by name or folder. Escape clears it. */
export default function FileFilterField({ value = '', onChange, className = '', iconClassName = '', dataUi = 'file-filter' }) {
  const { t } = useRendererTranslation(['core'])
  const label = t('core:chat.changes.filterFiles', { defaultValue: 'Filter files' })
  const clearLabel = t('core:chat.changes.clearFilter', { defaultValue: 'Clear filter' })
  return (
    <label className={`flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-surface-panel-alt px-2 text-[12px] text-text-tertiary focus-within:text-text-secondary ${className}`} data-file-filter="" data-ui={dataUi}>
      <span className={iconClassName}><Icon name="magnifying-glass" size={13} /></span>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        onKeyDown={(event) => { if (event.key === 'Escape' && value) { event.preventDefault(); onChange('') } }}
        className="min-w-0 flex-1 bg-transparent text-text-primary outline-none placeholder:text-text-tertiary"
      />
      {value ? (
        <button
          type="button"
          className="-mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-text-tertiary outline-none hover:text-text-primary"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={() => onChange('')}
        >
          <Icon name="x" size={12} />
        </button>
      ) : null}
    </label>
  )
}
