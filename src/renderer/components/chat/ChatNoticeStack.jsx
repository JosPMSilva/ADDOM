import React from 'react'
import ChatNoticeText from './ChatNoticeText.jsx'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

// Notices sit just above the composer, where they stay in view however far the thread is scrolled.
// (At the top of the timeline they were out of sight in any thread longer than the window.)
export default function ChatNoticeStack({ notices = [], onDismissNotice, onNoticeAction, onSuppressNoticeForSession }) {
  const { t } = useRendererTranslation(['core'])
  const shown = notices.filter(notice => notice.meta?.noticeType !== 'image_request_resized')
  if (shown.length === 0) return null
  return (
    <div className="mb-2 flex w-full flex-col gap-2" data-ui="chat-notice-stack">
      {shown.map((notice) => (
        (() => {
          const type = String(notice?.type || 'info').trim().toLowerCase()
          const warning = type === 'warning'
          const cardClass = 'relative rounded-lg border border-divider bg-surface-panel-alt/90 px-3 py-2 pr-9 text-xs shadow-[0_8px_24px_rgb(var(--theme-shadow-rgb)_/_0.18),inset_0_1px_0_rgb(var(--theme-highlight-rgb)_/_0.045)]'
          const textClass = warning ? 'text-warning-soft' : 'text-text-secondary'
          const primaryActionClass = warning
            ? 'rounded-md border border-warning/40 bg-warning/18 px-2 py-1 text-[11px] font-medium text-warning-soft transition-colors hover:bg-warning/24'
            : 'rounded-md border border-accent/45 bg-accent/25 px-2 py-1 text-[11px] font-medium text-text-primary transition-colors hover:bg-accent/30'
          const noticeAction = notice?.meta?.action && typeof notice.meta.action === 'object'
            ? notice.meta.action
            : null
          const noticeActionLabel = String(noticeAction?.label || '').trim()
          const hasActions = Boolean((noticeAction && noticeActionLabel) || notice?.meta?.sessionSuppressKey)
          return (
            <div key={notice.id} className={cardClass}>
              <button
                type="button"
                onClick={() => onDismissNotice(notice.id)}
                className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-panel/70 hover:text-text-primary"
                title={t('core:app.singleInstanceNotice.dismiss', { defaultValue: 'Dismiss notification' })}
                aria-label={t('core:app.singleInstanceNotice.dismiss', { defaultValue: 'Dismiss notification' })}
              >
                <Icon name="x" size={14} />
              </button>
              <div className="min-w-0">
                <p className={`leading-5 ${textClass}`}><ChatNoticeText notice={notice} /></p>
                {hasActions && <div className="mt-2 flex flex-wrap items-center gap-2">
                  {noticeAction && noticeActionLabel && (
                    <button
                      type="button"
                      onClick={() => onNoticeAction?.(notice)}
                      className={primaryActionClass}
                      title={noticeActionLabel}
                    >
                      {noticeActionLabel}
                    </button>
                  )}
                  {notice?.meta?.sessionSuppressKey && (
                    <button
                      type="button"
                      onClick={() => onSuppressNoticeForSession?.(notice.meta.sessionSuppressKey)}
                      className="px-1 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:text-text-primary"
                      title={t('core:chat.compliance.muteSessionTitle', { defaultValue: 'Don’t show this notice again during this app session' })}
                    >
                      {t('core:chat.compliance.muteSession', { defaultValue: 'Mute session' })}
                    </button>
                  )}
                </div>}
              </div>
            </div>
          )
        })()
      ))}
    </div>
  )
}
