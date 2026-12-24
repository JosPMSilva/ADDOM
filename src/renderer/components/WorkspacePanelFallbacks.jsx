import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'

export function WorkspacePanelSkeleton({ panelLabel, compact = false }) {
  const { t } = useRendererTranslation(['core'])
  const resolvedPanelLabel = String(panelLabel || 'panel')
  return (
    <div
      className={`w-full h-full flex items-center justify-center ${compact ? 'px-2' : 'px-6'} py-4 text-text-tertiary text-xs`}
      aria-label={t('core:app.workspacePanelSkeleton.ariaLabel', {
        defaultValue: 'Loading {{panelLabel}}',
        panelLabel: resolvedPanelLabel,
      })}
      data-ui="workspace-panel-skeleton"
    >
      {t('core:app.workspacePanelSkeleton.text', {
        defaultValue: 'Loading {{panelLabel}}...',
        panelLabel: resolvedPanelLabel,
      })}
    </div>
  )
}

export function WorkspaceBootErrorState({ message, onRetry }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="space-y-2 max-w-md">
        <p className="text-sm font-semibold text-danger-soft">
          {t('core:app.workspaceBootError.title', {
            defaultValue: 'Workspace boot failed',
          })}
        </p>
        <p className="text-xs text-text-secondary">
          {String(message || t('core:app.workspaceBootError.message', {
            defaultValue: 'ADDOM could not prepare the workspace caches required for this panel.',
          }))}
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 text-xs rounded-lg border border-danger/30 bg-danger-bg/10 text-danger-soft hover:bg-danger-bg/20"
      >
        {t('core:app.workspaceBootError.retry', {
          defaultValue: 'Retry boot',
        })}
      </button>
    </div>
  )
}
