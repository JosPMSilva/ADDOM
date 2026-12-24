import { useCallback, useEffect, useRef, useState } from 'react'
import { COMPLIANCE_MODE_STRICT, COMPLIANCE_MODE_WARN_ONLY } from '../../../common/compliance/compliance-settings.mjs'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import useSettingsStore from '../../store/useSettingsStore.js'
import { discardPendingPersistWrites } from '../../store/coalesced-persist-storage.mjs'

// Only strict mode, which the user turns on, confirms before export. Otherwise the export row
// carries the notice and attribution is kept.
export function exportNeedsConfirmation(complianceMode, strictConfirmed = false) {
  return complianceMode === COMPLIANCE_MODE_STRICT && !strictConfirmed
}

export default function useSettingsPanelDataManagement({
  activeProjectId,
  activeThreadId,
  complianceMode,
  exportCurrentThread,
  importThreadPayload,
  loadProviders,
  requestAppConfirm,
  showSettingsAlert,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const localDataSummary = useSettingsStore((s) => s.localDataSummary)
  const refreshLocalDataSummary = useSettingsStore((s) => s.refreshLocalDataSummary)
  // Measuring the profile walks its folders, so it runs when Settings opens, not at app start.
  useEffect(() => { void refreshLocalDataSummary() }, [refreshLocalDataSummary])
  const [exportPreflightOpen, setExportPreflightOpen] = useState(false)
  const [exportPreflightBusy, setExportPreflightBusy] = useState(false)
  const [exportPreserveCitations, setExportPreserveCitations] = useState(true)
  const [exportStrictConfirmed, setExportStrictConfirmed] = useState(false)
  const [importThreadModalOpen, setImportThreadModalOpen] = useState(false)
  const [importThreadBusy, setImportThreadBusy] = useState(false)
  const [importThreadJson, setImportThreadJson] = useState('')
  const [localDataActionBusy, setLocalDataActionBusy] = useState(false)
  const strictExportConfirmedRef = useRef(false)
  const handleDeleteApiKeysNow = useCallback(async () => {
    const localDataApi = window?.addom?.localData
    if (!localDataApi || typeof localDataApi.deleteApiKeys !== 'function') {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.deleteFailed.title', { defaultValue: 'Delete Failed' }),
        t('settings:blocks.dataReset.feedback.localDataApiUnavailable', {
          defaultValue: 'Local data API is unavailable.',
        }),
        'danger',
      )
      return
    }
    const confirmed = await requestAppConfirm({
      title: t('settings:blocks.dataReset.dialogs.deleteApiKeys.title', { defaultValue: 'Delete API Keys' }),
      message: t('settings:blocks.dataReset.dialogs.deleteApiKeys.message', {
        defaultValue: 'Delete all stored API keys from this device now? Conversations, memory, artifacts, and settings will remain. This cannot be undone.',
      }),
      confirmLabel: t('settings:blocks.dataReset.dialogs.deleteApiKeys.confirm', {
        defaultValue: 'Delete API Keys',
      }),
      cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (!confirmed) return
    setLocalDataActionBusy(true)
    try {
      await localDataApi.deleteApiKeys()
      await loadProviders(true)
      await refreshLocalDataSummary()
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.apiKeysDeleted.title', { defaultValue: 'API Keys Deleted' }),
        t('settings:blocks.dataReset.feedback.apiKeysDeleted.message', {
          defaultValue: 'Stored API keys were deleted from this device.',
        }),
      )
    } catch (err) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.deleteFailed.title', { defaultValue: 'Delete Failed' }),
        t('settings:blocks.dataReset.feedback.deleteApiKeysFailed', {
          defaultValue: 'Failed to delete API keys: {{message}}',
          message: err.message,
        }),
        'danger',
      )
    } finally {
      setLocalDataActionBusy(false)
    }
  }, [loadProviders, refreshLocalDataSummary, requestAppConfirm, showSettingsAlert, t])

  const handleResetLocalDataAndRestart = useCallback(async () => {
    const localDataApi = window?.addom?.localData
    if (!localDataApi || typeof localDataApi.resetAllAndRestart !== 'function') {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.resetFailed.title', { defaultValue: 'Reset Failed' }),
        t('settings:blocks.dataReset.feedback.localDataApiUnavailable', {
          defaultValue: 'Local data API is unavailable.',
        }),
        'danger',
      )
      return
    }
    const confirmed = await requestAppConfirm({
      title: t('settings:blocks.dataReset.dialogs.deleteAllLocalData.title', {
        defaultValue: 'Delete All Local Data',
      }),
      message: t('settings:blocks.dataReset.dialogs.deleteAllLocalData.message', {
        defaultValue: 'Delete all ADDOM local data for this profile and restart? This removes API keys, conversations, memory logs, artifacts, project sessions, cached attachments, local model cache, and settings. Export anything you need first. This cannot be undone.',
      }),
      confirmLabel: t('settings:blocks.dataReset.dialogs.deleteAllLocalData.confirm', {
        defaultValue: 'Delete and Restart',
      }),
      cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (!confirmed) return
    setLocalDataActionBusy(true)
    try {
      discardPendingPersistWrites()
      await localDataApi.resetAllAndRestart()
      setLocalDataActionBusy(false)
    } catch (err) {
      setLocalDataActionBusy(false)
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.resetFailed.title', { defaultValue: 'Reset Failed' }),
        t('settings:blocks.dataReset.feedback.deleteLocalDataFailed', {
          defaultValue: 'Failed to delete local data: {{message}}',
          message: err.message,
        }),
        'danger',
      )
    }
  }, [requestAppConfirm, showSettingsAlert, t])

  const logComplianceEvent = useCallback((payload = {}) => {
    const chatApi = window?.addom?.chat
    if (!chatApi || typeof chatApi.logComplianceEvent !== 'function') return
    const threadId = String(payload?.threadId || activeThreadId || '').trim()
    if (!threadId) return
    chatApi.logComplianceEvent({
      ...payload,
      threadId,
    })
  }, [activeThreadId])

  const executeThreadExport = useCallback(async ({
    preserveCitations = true,
  } = {}) => {
    if (!activeThreadId) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.threadRequired.title', { defaultValue: 'Thread Required' }),
        t('settings:blocks.dataReset.feedback.threadRequired.message', {
          defaultValue: 'No active thread selected.',
        }),
        'warning',
      )
      return false
    }
    try {
      const exported = await exportCurrentThread({
        saveToFile: true,
        dialogTitle: t('settings:blocks.dataReset.feedback.exportComplete.title'),
        preserveCitations: preserveCitations !== false,
      })
      if (exported?.cancelled) return false
      if (exported?.ok !== true) throw new Error('Thread export was not saved.')
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.exportComplete.title', { defaultValue: 'Export Complete' }),
        t('core:threadTransfer.saved', { defaultValue: 'Thread export saved.' }),
      )
      return true
    } catch (err) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.exportFailed.title', { defaultValue: 'Export Failed' }),
        t('settings:blocks.dataReset.feedback.exportFailed.message', {
          defaultValue: 'Failed to export thread: {{message}}',
          message: err.message,
        }),
        'danger',
      )
      return false
    } finally {
      setExportPreflightBusy(false)
    }
  }, [activeThreadId, exportCurrentThread, showSettingsAlert, t])

  const handleExportCurrentThread = useCallback(async () => {
    if (!activeThreadId) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.threadRequired.title', { defaultValue: 'Thread Required' }),
        t('settings:blocks.dataReset.feedback.threadRequired.message', {
          defaultValue: 'No active thread selected.',
        }),
        'warning',
      )
      return
    }
    if (!exportNeedsConfirmation(complianceMode, strictExportConfirmedRef.current)) {
      if (complianceMode === COMPLIANCE_MODE_WARN_ONLY) {
        logComplianceEvent({
          noticeAction: 'shown',
          noticeType: 'export_inline_notice',
          source: 'settings_data_reset',
          summary: 'Thread exported with the inline attribution notice.',
          preserveCitations: true,
          strictMode: false,
        })
      }
      await executeThreadExport({ preserveCitations: true })
      return
    }
    setExportPreserveCitations(true)
    setExportStrictConfirmed(false)
    setExportPreflightOpen(true)
    logComplianceEvent({
      noticeAction: 'shown',
      noticeType: 'export_preflight',
      source: 'settings_data_reset',
      summary: 'Export compliance preflight shown before thread export.',
      preserveCitations: true,
      strictMode: complianceMode === COMPLIANCE_MODE_STRICT,
    })
  }, [activeThreadId, complianceMode, executeThreadExport, logComplianceEvent, showSettingsAlert, t])

  const handleCancelExportPreflight = useCallback(() => {
    if (exportPreflightBusy) return
    logComplianceEvent({
      noticeAction: 'skipped',
      noticeType: 'export_preflight',
      source: 'settings_data_reset',
      summary: 'Export compliance preflight was dismissed.',
      preserveCitations: !!exportPreserveCitations,
      strictMode: complianceMode === COMPLIANCE_MODE_STRICT,
    })
    setExportPreflightOpen(false)
  }, [complianceMode, exportPreflightBusy, exportPreserveCitations, logComplianceEvent])

  const handleConfirmExportPreflight = useCallback(async () => {
    if (complianceMode === COMPLIANCE_MODE_STRICT && !exportStrictConfirmed) {
      return
    }
    setExportPreflightBusy(true)
    logComplianceEvent({
      noticeAction: 'acknowledged',
      noticeType: 'export_preflight',
      source: 'settings_data_reset',
      summary: 'Export compliance preflight was acknowledged.',
      preserveCitations: !!exportPreserveCitations,
      strictMode: complianceMode === COMPLIANCE_MODE_STRICT,
    })
    const ok = await executeThreadExport({ preserveCitations: !!exportPreserveCitations })
    if (ok) {
      setExportPreflightOpen(false)
      if (complianceMode === COMPLIANCE_MODE_STRICT) {
        strictExportConfirmedRef.current = true
      }
    }
  }, [complianceMode, executeThreadExport, exportPreserveCitations, exportStrictConfirmed, logComplianceEvent])

  const handleOpenImportThreadModal = useCallback(async () => {
    if (!activeProjectId) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.projectRequired.title', { defaultValue: 'Project Required' }),
        t('settings:blocks.dataReset.feedback.projectRequired.message', {
          defaultValue: 'No active project selected.',
        }),
        'warning',
      )
      return
    }
    setImportThreadJson('')
    setImportThreadModalOpen(true)
  }, [activeProjectId, showSettingsAlert, t])

  const handleChooseImportFile = useCallback(async () => {
    if (importThreadBusy) return
    setImportThreadBusy(true)
    try {
      const result = await window.addom.workspace.chooseThreadImport(t('core:threadTransfer.chooseFile'))
      if (result?.ok) setImportThreadJson(result.content)
    } catch (err) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.importFailed.title'),
        t('settings:blocks.dataReset.feedback.importFailed.message', { message: err.message }),
        'danger',
      )
    } finally {
      setImportThreadBusy(false)
    }
  }, [importThreadBusy, showSettingsAlert, t])

  const handleCancelImportThreadModal = useCallback(() => {
    if (importThreadBusy) return
    setImportThreadModalOpen(false)
  }, [importThreadBusy])

  const handleConfirmImportThreadModal = useCallback(async () => {
    const raw = String(importThreadJson || '').trim()
    if (!raw) return

    let payload
    try {
      payload = JSON.parse(raw)
    } catch {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.invalidJson.title', { defaultValue: 'Invalid JSON' }),
        t('settings:blocks.dataReset.feedback.invalidJson.message', {
          defaultValue: 'Invalid JSON payload.',
        }),
        'warning',
      )
      return
    }

    setImportThreadBusy(true)
    try {
      const originalTitle = String(payload?.thread?.title || payload?.title || t('settings:blocks.dataReset.importFallbackTitle'))
      const result = await importThreadPayload(payload, {
        importedTitle: t('core:threadTransfer.importedTitle', { title: originalTitle }),
      })
      const title = String(result?.thread?.title || t('settings:blocks.dataReset.importFallbackTitle', {
        defaultValue: 'Imported Thread',
      }))
      const importedEvents = Number(result?.importedEvents || 0)
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.importComplete.title', { defaultValue: 'Import Complete' }),
        t(
          importedEvents === 1
            ? 'settings:blocks.dataReset.feedback.importComplete.messageOne'
            : 'settings:blocks.dataReset.feedback.importComplete.messageOther',
          {
            title,
            count: importedEvents,
            defaultValue: importedEvents === 1
              ? 'Imported thread "{{title}}" with {{count}} event.'
              : 'Imported thread "{{title}}" with {{count}} events.',
          },
        ),
      )
      setImportThreadModalOpen(false)
      setImportThreadJson('')
    } catch (err) {
      await showSettingsAlert(
        t('settings:blocks.dataReset.feedback.importFailed.title', { defaultValue: 'Import Failed' }),
        t('settings:blocks.dataReset.feedback.importFailed.message', {
          defaultValue: 'Failed to import thread: {{message}}',
          message: err.message,
        }),
        'danger',
      )
    } finally {
      setImportThreadBusy(false)
    }
  }, [importThreadJson, importThreadPayload, showSettingsAlert, t])

  return {
    exportPreflightOpen,
    exportPreflightBusy,
    exportPreserveCitations,
    exportStrictConfirmed,
    importThreadModalOpen,
    importThreadBusy,
    importThreadJson,
    localDataSummary,
    localDataActionBusy,
    setExportPreserveCitations,
    setExportStrictConfirmed,
    setImportThreadJson,
    handleDeleteApiKeysNow,
    handleResetLocalDataAndRestart,
    handleExportCurrentThread,
    handleCancelExportPreflight,
    handleConfirmExportPreflight,
    handleOpenImportThreadModal,
    handleChooseImportFile,
    handleCancelImportThreadModal,
    handleConfirmImportThreadModal,
  }
}
