import React from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { SETTINGS_BUTTON } from './settings-controls.mjs'

export function UpdateStatusText({ status, info, pct, t }) {
  const className = 'text-text-muted'
  if (!status) return <span className={className}>{t('settings:blocks.updates.status.upToDate', { defaultValue: 'Up to date' })}</span>
  if (status === 'unavailable') return <span className={className}>{t('settings:blocks.updates.status.unavailable', { defaultValue: 'Updates are unavailable in this build.' })}</span>
  if (status === 'managed') return <span className={className}>{t('settings:blocks.updates.status.managed', { defaultValue: 'Updates are managed automatically by Microsoft Store.' })}</span>
  if (status === 'checking') return <span className={className}>{t('settings:blocks.updates.status.checking', { defaultValue: 'Checking for updates...' })}</span>
  if (status === 'not-available') return <span className={className}>{t('settings:blocks.updates.status.latest', { defaultValue: 'No updates found.' })}</span>
  if (status === 'available') return <span className={className}>{t('settings:blocks.updates.status.available', { defaultValue: 'Update available - v{{version}}', version: info?.version })}</span>
  if (status === 'downloading') return <span className={className}>{t('settings:blocks.updates.status.downloading', { defaultValue: 'Downloading... {{percent}}%', percent: pct })}</span>
  if (status === 'downloaded') return <span className={className}>{t('settings:blocks.updates.status.readyToInstall', { defaultValue: 'v{{version}} ready to install', version: info?.version })}</span>
  if (status === 'blocked') return <span className={className}>{t('settings:blocks.updates.sidebar.waiting', { defaultValue: 'Ready when idle' })}</span>
  if (status === 'installing') return <span className={className}>{t('settings:blocks.updates.status.installing', { defaultValue: 'Installing update...' })}</span>
  if (status === 'error') {
    const errorCode = String(info?.code || '').trim()
    if (errorCode === 'unavailable') {
      return <span className="text-danger-soft">{t('settings:blocks.updates.status.errorUnavailable', { defaultValue: 'The update service is not available yet. Try again later.' })}</span>
    }
    if (errorCode === 'network') {
      return <span className="text-danger-soft">{t('settings:blocks.updates.status.errorNetwork', { defaultValue: "Couldn't reach the update service. Check your connection and try again." })}</span>
    }
    return <span className="text-danger-soft">{t('settings:blocks.updates.status.error', { defaultValue: "Couldn't check for updates. Try again later." })}</span>
  }
  return null
}


// The update actions for the current state; the status text sits under the version (AboutBlock).
export default function SettingsUpdateSection({ status, info, pct, onCheck, onDownload, onInstall }) {
  const t = useSettingsTranslator(['settings'])
  return (
    <div className="flex items-center gap-2" data-ui="settings-update-actions">
      {status === 'downloading' ? (
        <span className="h-1 w-24 overflow-hidden rounded-full bg-surface-border/70" aria-hidden="true">
          <span className="block h-full bg-text-secondary transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </span>
      ) : null}
      {(status === null || status === 'not-available' || (status === 'error' && !info?.version)) && (
        <button type="button" onClick={onCheck} className={SETTINGS_BUTTON}>
          {t('settings:blocks.updates.actions.checkForUpdates', { defaultValue: 'Check for updates' })}
        </button>
      )}
      {status === 'error' && info?.version && (
        <button type="button" onClick={onDownload} className={SETTINGS_BUTTON}>
          {t('settings:blocks.updates.actions.retryDownload', { defaultValue: 'Retry download' })}
        </button>
      )}
      {status === 'available' && (
        <button type="button" onClick={onDownload} className={SETTINGS_BUTTON}>
          {t('settings:blocks.updates.actions.download', { defaultValue: 'Download v{{version}}', version: info?.version })}
        </button>
      )}
      {status === 'downloaded' && (
        <button type="button" onClick={onInstall} className={SETTINGS_BUTTON}>
          {t('settings:blocks.updates.actions.restartAndInstall', { defaultValue: 'Restart and Install' })}
        </button>
      )}
    </div>
  )
}
