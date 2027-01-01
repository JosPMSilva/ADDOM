import React, { useId, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import useAppStore from '../../store/useAppStore.js'
import { OPENAI_ACCOUNT_SETTINGS_TARGET } from './provider-settings-target.mjs'

// What can be done is a faint pill, tinted from its own text colour so it shows on any background; the details button stays plain.
export const NOTICE_ACTION_CLASS = 'inline-flex min-h-6 shrink-0 items-center rounded-full bg-[color-mix(in_srgb,currentColor_9%,transparent)] px-2.5 chat-typo-exec-row-detail font-medium text-text-secondary outline-none transition-colors hover:bg-[color-mix(in_srgb,currentColor_16%,transparent)] hover:text-text-primary disabled:opacity-50'
const TONES = { danger: 'text-danger', warning: 'text-warning-soft', quiet: 'text-text-secondary' }

/**
 * A turn's failure or warning, in the size of the status above it. `lead` and `actions` are the status row: the text reads under it, then
 * what can be done (`recovery` first) on a row of its own, and the technical details open last. With no
 * text or no status row, everything stays on one row.
 */
export default function TurnNotices({ notices = [], lead = null, actions = null, recovery = null, onCompact = null, canSwitchAccount = false, actionsDisabled = false }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const details = notices.map((notice) => notice.details).filter(Boolean).join('\n\n')
  const canCompact = typeof onCompact === 'function' && notices.some((notice) => notice.canCompact)
  const text = notices.length > 0 ? (
    <div className={`min-w-0 break-words ${lead ? 'space-y-1 px-2 pt-1.5' : 'py-1'}`}>
      {notices.map((notice) => (
        <p key={notice.id} className={`chat-typo-exec-header-status ${TONES[notice.tone] || TONES.warning}`} data-ui={notice.id}>{notice.text}</p>
      ))}
    </div>
  ) : null
  const buttons = (
    <>
        {recovery}
        {canSwitchAccount ? (
          <button type="button" data-ui="turn-switch-account" className={NOTICE_ACTION_CLASS}
            onClick={() => useAppStore.getState().openSettingsTarget?.(OPENAI_ACCOUNT_SETTINGS_TARGET)}>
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
            className="chat-typo-exec-row-detail inline-flex min-h-6 shrink-0 items-center gap-1 rounded-md px-1 text-text-tertiary first:-ml-1.5 [button+&]:ml-2 [div+&]:ml-2 outline-none transition-[color,opacity] hover:bg-surface-panel hover:text-text-secondary">
            <Icon name="caret-right" size={10} aria-hidden="true" className={`transition-transform duration-150 motion-reduce:transition-none${open ? ' rotate-90' : ''}`} />
            {t('core:errorBoundary.technicalDetails')}
          </button>
        ) : null}
    </>
  )
  const stacked = Boolean(lead && text)
  return (
    <>
      <div className={`flex gap-2 ${lead ? 'items-center' : 'items-start'}`}>
        {lead || text}
        {actions}
        {stacked ? null : buttons}
      </div>
      {stacked ? text : null}
      {stacked && (recovery || canSwitchAccount || canCompact || details) ? <div className="mb-1 ml-2 mt-2.5 flex flex-wrap items-center gap-1.5" data-ui="turn-notice-actions">{buttons}</div> : null}
      {details ? (
        <pre id={panelId} hidden={!open} data-ui="turn-error-details"
          className="mx-2 mb-1 mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-panel-alt px-3 py-2 font-mono text-xs text-text-secondary">{details}</pre>
      ) : null}
    </>
  )
}
