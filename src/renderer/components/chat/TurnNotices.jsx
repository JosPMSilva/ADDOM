import React, { useId, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import useAppStore from '../../store/useAppStore.js'
import { PROVIDER_SETTINGS_TARGET } from './provider-settings-target.mjs'

export const NOTICE_ACTION_CLASS = 'shrink-0 rounded-md px-2 py-1 chat-typo-exec-header-meta font-medium text-text-secondary outline-none transition-colors hover:bg-surface-border/40 hover:text-text-primary disabled:opacity-50'
const TONES = { danger: 'text-danger', warning: 'text-warning-soft', quiet: 'text-text-secondary' }

/**
 * A turn's failure or warning. `lead` is the status row's own content and `actions` its buttons: what
 * can be done sits on that row, the text reads under it, and the technical details open last. Without a
 * status row the buttons follow the text. The details button shows on hover or focus (chat-turn-shell.css).
 */
export default function TurnNotices({ notices = [], lead = null, actions = null, onCompact = null, canSwitchAccount = false, actionsDisabled = false }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const details = notices.map((notice) => notice.details).filter(Boolean).join('\n\n')
  const canCompact = typeof onCompact === 'function' && notices.some((notice) => notice.canCompact)
  const text = notices.length > 0 ? (
    <div className={`min-w-0 break-words chat-typo-exec-header-meta ${lead ? 'px-2 pb-1' : 'py-1'}`}>
      {notices.map((notice) => (
        <p key={notice.id} className={`chat-typo-exec-header-meta leading-[1.5] ${TONES[notice.tone] || TONES.warning}`} data-ui={notice.id}>{notice.text}</p>
      ))}
    </div>
  ) : null
  return (
    <>
      <div className={`flex gap-2 ${lead ? 'items-center' : 'items-start'}`}>
        {lead || text}
        {actions}
        {canSwitchAccount ? (
          <button type="button" data-ui="turn-switch-account" className={NOTICE_ACTION_CLASS}
            onClick={() => useAppStore.getState().openSettingsTarget?.(PROVIDER_SETTINGS_TARGET)}>
            {t('core:contextSafety.switchAccount', { defaultValue: 'Switch account' })}
          </button>
        ) : null}
        {canCompact ? (
          <button type="button" onClick={onCompact} disabled={actionsDisabled} className={NOTICE_ACTION_CLASS}>
            {t('core:contextSafety.compactThread')}
          </button>
        ) : null}
        {details ? (
          <button type="button" data-ui="turn-notice-details-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}
            className="chat-typo-exec-header-meta inline-flex min-h-6 shrink-0 items-center gap-1 rounded-md px-1 text-text-tertiary outline-none transition-[color,opacity] hover:bg-surface-panel hover:text-text-secondary">
            <Icon name="caret-right" size={10} aria-hidden="true" className={`transition-transform duration-150 motion-reduce:transition-none${open ? ' rotate-90' : ''}`} />
            {t('core:errorBoundary.technicalDetails')}
          </button>
        ) : null}
      </div>
      {lead ? text : null}
      {details ? (
        <pre id={panelId} hidden={!open} data-ui="turn-error-details"
          className="mx-2 mb-1 mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-panel-alt px-3 py-2 font-mono text-xs text-text-secondary">{details}</pre>
      ) : null}
    </>
  )
}
