import React, { useCallback, useEffect, useState } from 'react'

import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import Icon from './ui/Icon.jsx'

const MAX_NAMED_FIELDS = 3
const FILE_NAMES = Object.freeze({ advanced: 'advanced.toml', settings: 'settings.json' })
const BUTTON_CLASS = 'shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-xs text-text-primary transition-colors hover:bg-surface-border'

// The main process hands the notices out once, so a remounted component reuses the same answer.
let startupNoticesRequest = null
const dismissedNoticeKeys = new Set()

function takeStartupNoticesOnce() {
  if (!startupNoticesRequest) {
    const settingsApi = window?.addom?.settings
    startupNoticesRequest = typeof settingsApi?.takeStartupNotices === 'function'
      ? settingsApi.takeStartupNotices().then((items) => (Array.isArray(items) ? items : []), () => [])
      : Promise.resolve([])
  }
  return startupNoticesRequest
}

function noticeKey(notice = {}) {
  return `${notice.kind}:${notice.source}`
}

function errorLine(error = {}, t) {
  if (error.code === 'unknown_key') {
    return `${error.path}: ${t('core:startupNotices.ignored.unknownKey', { defaultValue: 'unknown key' })}`
  }
  return error.path ? `${error.path}: ${error.message}` : error.message
}

function NoticeCard({ icon, iconClassName, title, children, actions, dismissLabel, onDismiss, dataUi }) {
  return (
    <div
      role="status"
      data-ui={dataUi}
      className="flex items-start gap-3 rounded-lg border border-surface-border bg-surface-panel px-3 py-2.5 text-sm text-text-secondary shadow-[0_16px_38px_rgb(var(--theme-shadow-rgb)_/_0.24)]"
    >
      <Icon name={icon} size={18} className={`mt-px shrink-0 ${iconClassName}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-5">
        <div className="font-medium text-text-primary">{title}</div>
        <div className="break-words">{children}</div>
        <div className="mt-2 flex flex-wrap gap-2">{actions}</div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={dismissLabel}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted transition-colors duration-100 hover:bg-surface-border hover:text-text-primary"
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  )
}

function IgnoredConfigNotice({ notice, t, onOpen, onDismiss }) {
  const [expanded, setExpanded] = useState(false)
  const errors = Array.isArray(notice.errors) ? notice.errors : []
  const [first] = errors
  return (
    <NoticeCard
      dataUi="startup-notice-advanced-config"
      icon="warning"
      iconClassName="text-warning"
      title={t('core:startupNotices.ignored.title', { defaultValue: 'advanced.toml was ignored' })}
      dismissLabel={t('core:startupNotices.dismiss', { defaultValue: 'Dismiss notice' })}
      onDismiss={onDismiss}
      actions={(
        <>
          <button type="button" className={BUTTON_CLASS} onClick={onOpen}>
            {t('core:startupNotices.openFile', { defaultValue: 'Open file' })}
          </button>
          {errors.length > 1 && (
            <button type="button" className={BUTTON_CLASS} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
              {expanded
                ? t('core:startupNotices.ignored.hideErrors', { defaultValue: 'Hide errors' })
                : t('core:startupNotices.ignored.showErrors', { defaultValue: 'Show all errors ({{total}})', total: errors.length })}
            </button>
          )}
        </>
      )}
    >
      {t('core:startupNotices.ignored.body', { defaultValue: 'Defaults apply until it’s fixed.' })}
      {first && !expanded && <code className="mt-1 block font-mono text-xs">{errorLine(first, t)}</code>}
      {expanded && (
        <ul className="mt-1 space-y-1">
          {errors.map((error, index) => (
            <li key={`${error.path}:${index}`}><code className="font-mono text-xs">{errorLine(error, t)}</code></li>
          ))}
        </ul>
      )}
    </NoticeCard>
  )
}

function SecurityChangedNotice({ notice, t, onOpen, onAccept, onDismiss }) {
  const fields = Array.isArray(notice.changedFields) ? notice.changedFields : []
  const named = fields.slice(0, MAX_NAMED_FIELDS).join(', ')
  const file = FILE_NAMES[notice.source] || notice.source
  return (
    <NoticeCard
      dataUi="startup-notice-security"
      icon="shield-warning"
      iconClassName="text-danger"
      title={t('core:startupNotices.security.title', { defaultValue: 'Security settings changed outside ADDOM' })}
      dismissLabel={t('core:startupNotices.dismiss', { defaultValue: 'Dismiss notice' })}
      onDismiss={onDismiss}
      actions={(
        <>
          <button type="button" className={BUTTON_CLASS} onClick={onOpen}>
            {t('core:startupNotices.openFile', { defaultValue: 'Open file' })}
          </button>
          <button type="button" className={BUTTON_CLASS} onClick={onAccept}>
            {t('core:startupNotices.security.keep', { defaultValue: 'Keep it' })}
          </button>
        </>
      )}
    >
      {fields.length === 0
        ? t('core:startupNotices.security.bodyUnnamed', { defaultValue: '{{file}} no longer matches what ADDOM last saved.', file })
        : fields.length > MAX_NAMED_FIELDS
          ? t('core:startupNotices.security.bodyMore', { defaultValue: 'In {{file}}: {{fields}} and {{extra}} more.', file, fields: named, extra: fields.length - MAX_NAMED_FIELDS })
          : t('core:startupNotices.security.body', { defaultValue: 'In {{file}}: {{fields}}.', file, fields: named })}
    </NoticeCard>
  )
}

/**
 * Notices about advanced.toml and settings.json found when ADDOM starts. The main process hands
 * them out once per app start, so a dismissed notice stays gone until the next restart.
 */
export default function StartupNotices() {
  const { t } = useRendererTranslation(['core'])
  const [notices, setNotices] = useState([])

  useEffect(() => {
    let cancelled = false
    takeStartupNoticesOnce()
      .then((items) => {
        if (!cancelled) setNotices(items.filter((notice) => !dismissedNoticeKeys.has(noticeKey(notice))))
      })
    return () => { cancelled = true }
  }, [])

  const dismiss = useCallback((key) => {
    dismissedNoticeKeys.add(key)
    setNotices((current) => current.filter((notice) => noticeKey(notice) !== key))
  }, [])

  if (notices.length === 0) return null
  const settingsApi = window?.addom?.settings
  return (
    <div className="pointer-events-auto flex w-full flex-col gap-2" aria-live="polite">
      {notices.map((notice) => {
        const key = noticeKey(notice)
        const onOpen = () => { void settingsApi?.openNoticeFile?.(notice.source) }
        const onDismiss = () => dismiss(key)
        return notice.kind === 'advanced_config_ignored'
          ? <IgnoredConfigNotice key={key} notice={notice} t={t} onOpen={onOpen} onDismiss={onDismiss} />
          : (
            <SecurityChangedNotice
              key={key}
              notice={notice}
              t={t}
              onOpen={onOpen}
              onAccept={() => { void settingsApi?.acceptSecurityChange?.(notice.source); dismiss(key) }}
              onDismiss={onDismiss}
            />
          )
      })}
    </div>
  )
}
