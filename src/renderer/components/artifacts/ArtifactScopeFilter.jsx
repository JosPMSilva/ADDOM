import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

export default function ArtifactScopeFilter({
  activeThreadId = '',
  onChange,
  projectName = '',
  resultCount = 0,
  scope = 'project',
}) {
  const { t } = useRendererTranslation(['core'])
  const hasActiveThread = !!String(activeThreadId || '').trim()
  const projectLabel = t('core:artifacts.scope.entireProject', { defaultValue: 'Project' })
  // The project's own name, since nothing else on this page says which project it is. Only that
  // name gives way in the narrow column, and its tooltip and accessible name keep it whole; the
  // short Thread label and the file count always show in full.
  const options = [
    ['project', projectName || projectLabel, projectName ? `${projectLabel}: ${projectName}` : undefined],
    ['thread', t('core:artifacts.scope.thisThread', { defaultValue: 'Thread' })],
  ]

  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-0.5" aria-label={t('core:artifacts.scope.label', { defaultValue: 'Artifact scope' })} role="group">
        {options.map(([value, label, fullLabel]) => {
          const disabled = value === 'thread' && !hasActiveThread
          const selected = scope === value
          const fit = value === 'project' ? 'min-w-0 truncate' : 'shrink-0 whitespace-nowrap'
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              aria-label={fullLabel}
              title={fullLabel}
              disabled={disabled}
              onClick={() => onChange?.(value)}
              className={`inline-block h-7 ${fit} rounded-md px-2 leading-7 text-[12px] font-medium transition-colors ${selected ? 'bg-surface-border/35 text-text-primary' : 'text-text-muted hover:bg-surface-border/35 hover:text-text-primary'} disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent`}
            >
              {label}
            </button>
          )
        })}
      </div>
      <span aria-live="polite" className="shrink-0 whitespace-nowrap px-1 text-[11px] text-text-tertiary">
        {t('core:artifacts.scope.resultCount', {
          defaultValue: '{count, plural, one {# file} other {# files}}',
          count: resultCount,
        })}
      </span>
    </div>
  )
}
