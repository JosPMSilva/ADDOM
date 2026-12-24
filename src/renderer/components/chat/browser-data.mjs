import { requestAppAlert, requestAppConfirm } from '../../store/useAppStore.js'

/**
 * Asks first, then deletes the browser's cookies, site data, cache and page history in every
 * chat. Open pages stay open. Returns true when the data was deleted.
 */
export async function confirmDeleteBrowsingData(t) {
  const ok = await requestAppConfirm({
    title: t('core:browserPreview.deleteData.title', { defaultValue: 'Delete browsing data?' }),
    message: t('core:browserPreview.deleteData.message', {
      defaultValue: 'Cookies, site data, cached files and page history are deleted from the browser in every chat. You are signed out of sites. Open pages stay open. This can’t be undone.',
    }),
    confirmLabel: t('core:browserPreview.deleteData.confirm', { defaultValue: 'Delete' }),
    cancelLabel: t('core:browserPreview.deleteData.cancel', { defaultValue: 'Cancel' }),
    tone: 'danger',
  })
  if (!ok) return false
  const result = await window.addom?.browserPreview?.clearData?.().catch((error) => ({ ok: false, error }))
  if (result?.ok) return true
  await requestAppAlert({
    title: t('core:browserPreview.deleteData.failedTitle', { defaultValue: 'Browsing data not deleted' }),
    message: t('core:browserPreview.deleteData.failed', { defaultValue: 'The browser could not delete its data. Try again.' }),
  })
  return false
}
