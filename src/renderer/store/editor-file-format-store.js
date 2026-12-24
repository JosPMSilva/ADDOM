import { getModelRegistryEntry, readModelRegistryContent, syncModelRegistryLanguage } from './editor-model-registry.js'
import { syncEditorServiceDocument } from './editor-store-helpers.mjs'
import { detectEditorLanguage } from '../../common/editor/file-languages.mjs'

export const EDITOR_FILE_ENCODINGS = Object.freeze(['utf8', 'utf8-bom', 'utf16le', 'utf16be'])

/** Status bar actions that change how an open file is read or written: its language and its encoding. */
export function createEditorFileFormatActions({ set, get, onRegistryChange = () => {} }) {
  const findTab = (tabId) => get().tabs.find((tab) => tab.id === String(tabId || '').trim()) || null
  const patchTab = (tabId, patch) => set((state) => ({
    tabs: state.tabs.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)),
  }))

  return {
    // An empty language goes back to the one detected from the file name.
    setTabLanguage: (tabId, language = '') => {
      const tab = findTab(tabId)
      if (!tab?.modelUri) return false
      const chosen = String(language || '').trim()
      const nextLanguage = chosen || detectEditorLanguage(tab.filePath)
      if (nextLanguage === tab.language && !!tab.languageOverride === !!chosen) return false
      const projectFolder = getModelRegistryEntry(tab.modelUri)?.projectFolder || ''
      const document = { projectFolder, filePath: tab.filePath, uri: tab.modelUri }
      // Language services key documents by language, so the file reopens under the new one.
      if (!tab.readOnly) syncEditorServiceDocument('close', { ...document, language: tab.language })
      syncModelRegistryLanguage(tab.modelUri, nextLanguage)
      patchTab(tab.id, { language: nextLanguage, languageOverride: !!chosen })
      if (!tab.readOnly) {
        syncEditorServiceDocument('open', { ...document, language: nextLanguage, content: readModelRegistryContent(tab.modelUri) })
      }
      onRegistryChange()
      return true
    },

    // Writes the file now in another encoding, with any unsaved edits. A failed save keeps the old encoding.
    saveTabWithEncoding: async (projectFolder, tabId, encoding = 'utf8') => {
      const tab = findTab(tabId)
      if (!tab || tab.readOnly || tab.loading) return { ok: false, reason: 'tab_not_ready' }
      const nextEncoding = EDITOR_FILE_ENCODINGS.includes(encoding) ? encoding : 'utf8'
      const previousEncoding = tab.fileEncoding || 'utf8'
      if (nextEncoding === previousEncoding && !tab.dirty) return { ok: true, unchanged: true }
      patchTab(tab.id, { fileEncoding: nextEncoding })
      let result
      try {
        result = await get().saveTab(projectFolder, tab.id, { rewriteEncoding: true })
      } catch (error) {
        result = { ok: false, error: String(error?.message || error || 'Save failed.') }
      }
      if (!result?.ok && findTab(tab.id)) patchTab(tab.id, { fileEncoding: previousEncoding })
      return result
    },
  }
}
