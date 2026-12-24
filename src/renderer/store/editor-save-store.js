import { buildCanonicalFileUri, readModelRegistryContent, readModelRegistrySaveContent, setModelRegistrySavedContent, isModelRegistryDirty } from './editor-model-registry.js'
import { syncEditorServiceDocument } from './editor-store-helpers.mjs'
import { requestAppAlert, requestAppChoice } from './useAppStore.js'
import rendererI18n from '../i18n/init.mjs'
import { createRendererTranslator } from '../i18n/index.mjs'

function translator() {
  return createRendererTranslator({ locale: rendererI18n.resolvedLanguage || rendererI18n.language || 'en' })
}

function chooseSaveConflict(tab, { changedAgain = false } = {}) {
  const t = translator()
  return requestAppChoice({
    title: t('core:editor.panel.saveConflict.title'),
    message: t(changedAgain ? 'core:editor.panel.saveConflict.changedAgain' : 'core:editor.panel.saveConflict.message', { filePath: tab.filePath }),
    choices: [
      { value: 'cancel', label: t('core:editor.panel.closeDirty.cancel') },
      { value: 'compare', label: t('core:editor.panel.compare') },
      { value: 'reload', label: t('core:editor.panel.reloadFromDisk') },
      { value: 'overwrite', label: t('core:editor.panel.saveConflict.overwrite') },
    ],
  })
}

// Main refuses to overwrite bytes that are not text; say so instead of failing silently on Ctrl+S.
function notifyNotTextFile(tab, result) {
  const t = translator()
  const error = t('core:editor.panel.saveNotText', { filePath: tab.filePath })
  void requestAppAlert({ title: t('core:editor.panel.saveFailed.title'), message: error })
  return { ...result, error, alerted: true }
}

export function createEditorSaveActions({ set, get }) {
  const pending = new Map()
  async function save(projectFolder, id, options) {
    const tab = get().tabs.find((candidate) => candidate.id === String(id || '').trim())
    if (!tab || tab.loading) return { ok: false, error: 'Tab not ready.' }
    if (tab.readOnly) return { ok: false, reason: 'read_only' }
    if (buildCanonicalFileUri(projectFolder, tab.filePath) !== tab.modelUri) return { ok: false, reason: 'project_changed' }
    if (tab.deletedOnDisk && options.automatic) return { ok: false, reason: 'deleted_on_disk' }
    // An unmodified buffer is never written back, so loading and saving cannot rewrite encodings or line endings.
    // Save with encoding is the one exception: the user asked for the bytes to change.
    if (!tab.deletedOnDisk && !options.rewriteEncoding && !isModelRegistryDirty(tab.modelUri)) return { ok: true, unchanged: true, reason: 'clean_buffer' }
    const content = readModelRegistryContent(tab.modelUri)
    const diskContent = readModelRegistrySaveContent(tab.modelUri)
    const isCurrent = () => get().tabs.some((current) => current.id === tab.id && current.modelUri === tab.modelUri)
      && readModelRegistryContent(tab.modelUri) === content
    // With Compare open the user is looking at the version on disk, so saving over that one asks nothing.
    let expected = (!options.automatic && tab.diskCompare?.diskRevision) || tab.diskRevision || ''
    let changedAgain = false
    let result
    while (true) {
      result = await window.addom.file.saveFile(projectFolder, tab.filePath, diskContent, tab.fileEncoding || 'utf8', expected)
      if (result?.reason !== 'external_file_changed') break
      set((state) => ({ tabs: state.tabs.map((current) => current.id !== tab.id ? current : { ...current, externalChanged: true }) }))
      if (options.automatic || !isCurrent()) return result
      const choice = await (options.chooseConflict || chooseSaveConflict)(tab, { changedAgain })
      if (!isCurrent()) return { ok: false, reason: 'tab_changed_during_save' }
      if (choice === 'reload') {
        const reloaded = await get().reloadTab(projectFolder, tab.filePath, { force: true })
        return { ...reloaded, ok: false, reason: reloaded?.ok ? 'reloaded_from_disk' : reloaded?.reason || 'reload_failed' }
      }
      if (choice === 'compare') {
        const compared = await get().compareWithDisk(projectFolder, tab.id)
        return { ok: false, reason: compared.ok ? 'compare_opened' : compared.reason || 'compare_failed' }
      }
      if (choice !== 'overwrite') return { ok: false, reason: 'save_cancelled' }
      expected = result.diskRevision
      changedAgain = true
    }
    if (result?.reason === 'file_not_text' && !options.automatic) return notifyNotTextFile(tab, result)
    if (result?.ok && get().tabs.some((current) => current.id === tab.id && current.modelUri === tab.modelUri)) {
      setModelRegistrySavedContent(tab.modelUri, diskContent, content)
      syncEditorServiceDocument('save', { projectFolder, filePath: tab.filePath, uri: tab.modelUri, language: tab.language, content })
      set((state) => ({ tabs: state.tabs.map((current) => current.id !== tab.id ? current : {
        ...current, diskRevision: result.diskRevision, dirty: isModelRegistryDirty(tab.modelUri), deletedOnDisk: false,
        externalChanged: false, externalChangedAt: 0, externalChangedSource: '', diskCompare: null,
      }) }))
      void get().refreshTabGitDiff(projectFolder, tab.id)
    }
    return result
  }
  return { saveTab(projectFolder, id, options = {}) {
    if (pending.has(id)) return pending.get(id)
    const promise = save(projectFolder, id, options).finally(() => pending.delete(id))
    pending.set(id, promise)
    return promise
  } }
}
