import React from 'react'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import FieldRow from '../ui/FieldRow.jsx'
import { SETTINGS_BUTTON } from './settings-controls.mjs'

const destructiveButtonClass = `${SETTINGS_BUTTON} !text-danger hover:!border-danger/40`
const resetButtonClass = 'inline-flex h-7 shrink-0 items-center rounded-md border border-danger-strong bg-danger-strong px-2.5 text-[13px] font-medium text-white transition-colors hover:bg-danger-strong-hover disabled:cursor-not-allowed disabled:opacity-45'

export default function DataResetBlock({
  onExportCurrentThread,
  onImportThread,
  onDeleteApiKeysNow,
  onResetLocalDataAndRestart,
  activeProjectId,
  activeThreadId,
  localDataActionBusy = false,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const hasProject = Boolean(activeProjectId)
  const hasThread = Boolean(activeThreadId)

  return (
    <SettingsSection
      title={<><Icon name="database" className="text-text-secondary" size={18} /> {t('settings:blocks.dataReset.title', { defaultValue: 'Data Reset & Cleanup' })}</>}
      description={t('settings:blocks.dataReset.description', {
        defaultValue: 'Transfer thread backups, manage credentials, or reset local ADDOM data.',
      })}
    >
      <FieldRow
        label={t('settings:blocks.dataReset.migrationTitle', { defaultValue: 'Export and import conversations' })}
        description={`${t('settings:blocks.dataReset.migrationDescription', {
          defaultValue: 'Save the open conversation to a file, or import one you saved before.',
        })} ${t('settings:blocks.dataReset.exportNotice', {
          defaultValue: "Exports keep sources and attribution. Use them within your providers' terms.",
        })}`}
        status={!hasThread ? t('settings:blocks.dataReset.noActiveConversation', { defaultValue: 'No active conversation is selected to export.' }) : null}
      >
        <button onClick={onImportThread} disabled={!hasProject} className={SETTINGS_BUTTON}>
          {t('settings:blocks.dataReset.importShort', { defaultValue: 'Import…' })}
        </button>
        <button onClick={onExportCurrentThread} disabled={!hasThread} className={SETTINGS_BUTTON}>
          {t('settings:blocks.dataReset.exportShort', { defaultValue: 'Export' })}
        </button>
      </FieldRow>
      <FieldRow
        label={t('settings:blocks.dataReset.deleteSavedApiKeys', { defaultValue: 'Delete saved API keys' })}
        description={t('settings:blocks.dataReset.deleteApiKeysDescription', {
          defaultValue: 'Remove all saved API keys from this device. Conversations, memory, artifacts, and settings remain.',
        })}
      >
        <button onClick={onDeleteApiKeysNow} disabled={Boolean(localDataActionBusy)} className={destructiveButtonClass}>
          {t('settings:blocks.dataReset.deleteShort', { defaultValue: 'Delete keys' })}
        </button>
      </FieldRow>
      <FieldRow
        label={t('settings:blocks.dataReset.localProfileResetTitle', { defaultValue: 'Local profile reset' })}
        description={t('settings:blocks.dataReset.localProfileResetDescription', {
          defaultValue: 'Delete ADDOM’s local history, saved provider keys, cached models, attachments, and settings, then restart the app.',
        })}
      >
        <button onClick={onResetLocalDataAndRestart} disabled={Boolean(localDataActionBusy)} className={resetButtonClass}>
          {t('settings:blocks.dataReset.resetShort', { defaultValue: 'Reset and restart' })}
        </button>
      </FieldRow>
    </SettingsSection>
  )
}
