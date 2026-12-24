import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import { PROVIDER_SETTINGS_TARGET } from './provider-settings-target.mjs'
import Icon from '../ui/Icon.jsx'

const MESSAGES = {
  connectProvider: ['core:chat.composerArea.connectProvider', 'Connect a provider to start: add an API key, sign in with an account, or start a local model.'],
  selectProvider: ['core:chat.composerArea.selectProvider', 'Select a provider below to start chatting.'],
  selectThread: ['core:chat.composerArea.selectThread', 'Select or create a thread before sending messages.'],
  selectedModelMissing: ['core:chat.composerArea.selectedModelMissing', 'Selected model may be unavailable. Open the model list to load the current models.'],
  toolsUnavailable: ['core:contextSafety.toolsUnavailable', 'This model cannot use project tools. Execute will answer from the conversation only.'],
  toolsUnverified: ['core:contextSafety.toolsUnverified', 'Tool support is unverified for this model. Execute may answer without reading files.'],
  imagesDisabled: ['core:chat.composerArea.imagesDisabled', 'Images are disabled for this model. File attachments remain enabled.'],
}

/** The one status line above the composer (see resolveComposerStatus): a blocker or a quieter hint. */
export default function ComposerStatusLine({ status }) {
  const { t } = useRendererTranslation(['core'])
  const message = status ? MESSAGES[status.id] : null
  if (!message) return null
  const blocker = status.level === 'blocker'
  return (
    <div
      role="status"
      data-ui="composer-status"
      data-status={status.id}
      className={`pointer-events-auto mb-2 flex items-center gap-2 px-3 text-xs ${blocker ? 'text-text-secondary' : 'text-text-muted'}`}
    >
      <Icon name={blocker ? 'warning' : 'info'} size={14} className={`shrink-0 ${blocker ? 'text-warning' : 'text-text-muted'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">{t(message[0], { defaultValue: message[1] })}</span>
      {status.id === 'connectProvider' ? (
        <button
          type="button"
          onClick={() => useAppStore.getState().openSettingsTarget?.(PROVIDER_SETTINGS_TARGET)}
          className="h-6 shrink-0 rounded-md bg-surface-panel px-2 font-medium text-text-primary outline-none transition-colors hover:bg-surface-panel-alt focus-visible:ring-1 focus-visible:ring-accent"
        >
          {t('core:chat.composerArea.openProviders', { defaultValue: 'Open Providers' })}
        </button>
      ) : null}
    </div>
  )
}
