import {
  buildCanonicalFileUri,
  normalizeEditorProjectFolder,
  isModelRegistryDirty,
  readModelRegistryContent,
  resolveWorkspaceRelativeFilePath,
  setModelRegistryContent,
  setModelRegistrySavedContent,
} from './editor-model-registry.js'
import { syncEditorServiceDocument } from './editor-store-helpers.mjs'

function readComparedFile(result) {
  return { content: String(result.content ?? ''), diskRevision: result.diskRevision || '' }
}

export function createEditorExternalFileActions({ set, get, getTabSavedContentByUri }) {
  return {
    // Reload a tab from disk (e.g. after AI writes the file).
    // By default, dirty tabs are not overwritten unless force=true.
    reloadTab: async (projectFolder, filePath, options = {}) => {
      const normalizedProjectFolder = normalizeEditorProjectFolder(projectFolder)
      const normalizedPath = resolveWorkspaceRelativeFilePath(normalizedProjectFolder, filePath)
      if (!normalizedProjectFolder || !normalizedPath) return { ok: false, skipped: true, reason: 'invalid_file_path' }
      const modelUri = buildCanonicalFileUri(normalizedProjectFolder, normalizedPath)
      const tab = get().tabs.find((candidate) => candidate.modelUri === modelUri)
      if (!tab?.modelUri) return { ok: false, skipped: true, reason: 'tab_not_open' }

      const force = !!options?.force
      const markExternalOnDirty = !!options?.markExternalOnDirty
      const initialContent = readModelRegistryContent(tab.modelUri)
      const initialSavedContent = getTabSavedContentByUri(tab.modelUri)

      // Watcher reads must detect deletion even when the buffer has unsaved edits.
      const result = await window.addom.file.readFile(normalizedProjectFolder, normalizedPath)

      // Preview tabs (PDF, image, binary card) hold no text: redraw them from disk, or mark them deleted.
      if (tab.errorReason === 'file_too_large' || tab.errorReason === 'file_not_text') {
        const deleted = result?.reason === 'file_not_found' || result?.error === 'File not found.'
        set((state) => ({
          tabs: state.tabs.map((candidate) => {
            if (candidate.id !== tab.id) return candidate
            if (deleted) return { ...candidate, deletedOnDisk: true }
            return { ...candidate, deletedOnDisk: false, previewRevision: Number(candidate.previewRevision || 0) + 1 }
          }),
        }))
        return deleted ? result : { ok: true, preview: true }
      }

      if (!result?.ok) {
        // Only a file that was open can be deleted on disk; a tab that never loaded keeps its "not found" state.
        if ((result?.reason === 'file_not_found' || result?.error === 'File not found.') && !tab.error) {
          set((state) => ({
            tabs: state.tabs.map((candidate) =>
              candidate.id !== tab.id
                ? candidate
                : {
                    ...candidate,
                    deletedOnDisk: true,
                    externalChanged: false,
                    diskCompare: null,
                  },
            ),
          }))
        }
        return result
      }
      set((state) => ({
        tabs: state.tabs.map((candidate) =>
          candidate.id !== tab.id || !candidate.deletedOnDisk ? candidate : { ...candidate, deletedOnDisk: false },
        ),
      }))

      // Read again now: a save that ended while the file was read is not an external change.
      const dirty = isModelRegistryDirty(tab.modelUri)
      if (!force && dirty) {
        const comparing = Boolean(get().tabs.find((candidate) => candidate.id === tab.id)?.diskCompare)
        if (markExternalOnDirty && (comparing || result.content !== getTabSavedContentByUri(tab.modelUri))) {
          const changedAt = Number(options?.changedAt || Date.now()) || Date.now()
          const source = String(options?.source || 'watcher')
            .trim()
            .toLowerCase()
          set((state) => ({
            tabs: state.tabs.map((candidate) =>
              candidate.id !== tab.id
                ? candidate
                : {
                    ...candidate,
                    externalChanged: true,
                    externalChangedAt: changedAt,
                    externalChangedSource: source || 'watcher',
                    // An open comparison follows the file.
                    diskCompare: candidate.diskCompare ? readComparedFile(result) : null,
                  },
            ),
          }))
        }
        return { ok: false, skipped: true, reason: 'dirty_tab' }
      }

      const currentTab = get().tabs.find((candidate) => candidate.id === tab.id)
      if (!currentTab?.modelUri) {
        return { ok: false, skipped: true, reason: 'tab_closed' }
      }
      const currentContent = readModelRegistryContent(currentTab.modelUri)
      const currentSavedContent = getTabSavedContentByUri(currentTab.modelUri)
      if (currentContent !== initialContent || currentSavedContent !== initialSavedContent) {
        return { ok: false, skipped: true, reason: 'tab_changed_during_reload' }
      }

      // The text already shown stays as it is, so the cursor and undo history do too.
      if (dirty || result.content !== currentSavedContent) {
        setModelRegistrySavedContent(currentTab.modelUri, result.content)
        setModelRegistryContent(currentTab.modelUri, result.content)
      }
      syncEditorServiceDocument('change', {
        projectFolder: normalizedProjectFolder,
        filePath: normalizedPath,
        uri: currentTab.modelUri,
        language: currentTab.language,
        content: result.content,
      })
      set((state) => ({
        tabs: state.tabs.map((candidate) =>
          candidate.id !== currentTab.id
            ? candidate
            : {
                ...candidate,
                diskRevision: result.diskRevision || '',
                fileEncoding: String(result.encoding || currentTab.fileEncoding || 'utf8'),
                error: null,
                dirty: false,
                externalChanged: false,
                externalChangedAt: 0,
                externalChangedSource: '',
                diskCompare: null,
              },
        ),
      }))
      void get().refreshTabGitDiff(normalizedProjectFolder, currentTab.id)
      return result
    },

    // Handle watcher-driven file changes: reload clean tabs, flag dirty tabs.
    handleExternalFileChange: async (projectFolder, filePath, payload = {}) => {
      const normalizedProjectFolder = normalizeEditorProjectFolder(projectFolder)
      const normalizedPath = resolveWorkspaceRelativeFilePath(normalizedProjectFolder, filePath)
      if (!normalizedProjectFolder || !normalizedPath) {
        return { handled: false, reloaded: false, reason: 'invalid_input' }
      }

      const modelUri = buildCanonicalFileUri(normalizedProjectFolder, normalizedPath)
      const hasOpenTab = get().tabs.some((tab) => tab.modelUri === modelUri)
      if (!hasOpenTab) return { handled: false, reloaded: false, reason: 'tab_not_open' }

      const changedAt = Number(payload?.changedAt || Date.now()) || Date.now()
      const source = String(payload?.source || payload?.eventType || 'watcher')
        .trim()
        .toLowerCase()
      const reloadResult = await get().reloadTab(normalizedProjectFolder, normalizedPath, {
        force: false,
        markExternalOnDirty: true,
        changedAt,
        source,
      })

      return {
        handled: true,
        reloaded: !!reloadResult?.ok,
        dirty: reloadResult?.reason === 'dirty_tab',
        reason: String(reloadResult?.reason || ''),
      }
    },

    // Show the file on disk beside the unsaved text.
    compareWithDisk: async (projectFolder, tabId) => {
      const tab = get().tabs.find((candidate) => candidate.id === tabId)
      if (!tab?.modelUri) return { ok: false, reason: 'tab_not_open' }
      const result = await window.addom.file.readFile(normalizeEditorProjectFolder(projectFolder), tab.filePath)
      if (!result?.ok) return { ok: false, reason: result?.reason || 'read_failed' }
      set((state) => ({
        tabs: state.tabs.map((candidate) => candidate.id !== tab.id || candidate.modelUri !== tab.modelUri
          ? candidate
          : { ...candidate, diskCompare: readComparedFile(result) }),
      }))
      // Saving every file can ask about one that is not on screen.
      if (get().activeTab !== tab.id) get().setActiveTab(tab.id)
      return { ok: true }
    },

    // The version on disk has been seen: it becomes the one the next save replaces.
    finishDiskCompare: (projectFolder, tabId) => {
      const tab = get().tabs.find((candidate) => candidate.id === tabId)
      if (!tab?.diskCompare) return
      const { content, diskRevision } = tab.diskCompare
      setModelRegistrySavedContent(tab.modelUri, content)
      set((state) => ({
        tabs: state.tabs.map((candidate) => candidate.id !== tab.id ? candidate : {
          ...candidate,
          diskRevision,
          dirty: isModelRegistryDirty(tab.modelUri),
          externalChanged: false,
          externalChangedAt: 0,
          externalChangedSource: '',
          diskCompare: null,
        }),
      }))
      void get().refreshTabGitDiff(projectFolder, tab.id)
    },

    dismissExternalChangeFlag: (tabId) => {
      const normalizedId = String(tabId || '').trim()
      if (!normalizedId) return
      set((state) => ({
        tabs: state.tabs.map((tab) =>
          tab.id !== normalizedId
            ? tab
            : {
                ...tab,
                externalChanged: false,
                externalChangedAt: 0,
                externalChangedSource: '',
              },
        ),
      }))
    },
  }
}
