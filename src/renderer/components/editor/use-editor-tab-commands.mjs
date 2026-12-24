import { useCallback, useEffect } from 'react'
import { create } from 'zustand'
import useEditorStore from '../../store/useEditorStore.js'
import { writeClipboardText } from '../../utils/clipboard-write.mjs'
import { matchesShortcut } from '../../utils/keyboard-shortcut-input.mjs'
import { resolveFileTreeAbsolutePath } from './editor-file-tree-menu.mjs'
import {
  editorTabIdsToClose,
  isEditorTabCloseAction,
  pushClosedTabPath,
  shouldRememberClosedTab,
  takeClosedTabPath,
} from './editor-tab-menu.mjs'

// Closed tabs per project. It outlives the editor panel, which unmounts when another panel opens.
const useClosedEditorTabs = create((set) => ({
  byProject: {},
  setHistory(projectFolder, history) {
    set((state) => ({ byProject: { ...state.byProject, [projectFolder]: history } }))
  },
}))

// Tab commands shared by the tab close button, the tab menu and Ctrl+Shift+T.
export function useEditorTabCommands({ projectFolder = '', handleCloseTab, openFile }) {
  const history = useClosedEditorTabs((state) => state.byProject[projectFolder] || null)
  const canReopenClosed = Array.isArray(history) && history.length > 0

  // In a split, closing a tab shown in both groups only takes it out of this one.
  const closeTab = useCallback(async (tabId, group = '') => {
    const tab = useEditorStore.getState().getTabSnapshot(tabId)
    const result = await handleCloseTab(tabId, group)
    if (result?.ok && !result.detached && projectFolder && shouldRememberClosedTab(tab)) {
      const store = useClosedEditorTabs.getState()
      store.setHistory(projectFolder, pushClosedTabPath(store.byProject[projectFolder], tab.filePath))
    }
    return result
  }, [handleCloseTab, projectFolder])

  const reopenClosedTab = useCallback(async () => {
    if (!projectFolder) return null
    const store = useClosedEditorTabs.getState()
    const openPaths = useEditorStore.getState().tabs.map((tab) => tab.filePath)
    const next = takeClosedTabPath(store.byProject[projectFolder], openPaths)
    store.setHistory(projectFolder, next.history)
    return next.path ? openFile(projectFolder, next.path, { source: 'editor_reopen_closed' }) : null
  }, [openFile, projectFolder])

  const runTabMenuAction = useCallback(async (action, tabId, group = '') => {
    const editor = useEditorStore.getState()
    const inGroup = group || editor.focusedGroup
    const order = editor.groupTabs?.[inGroup] || editor.tabs.map((tab) => tab.id)
    // Close actions apply to the tabs of the group the menu was opened in.
    const tabs = order
      .map((id) => editor.tabs.find((tab) => tab.id === id))
      .filter(Boolean)
      .map((tab) => ({ ...tab, dirty: editor.isTabDirty(tab.id) }))
    if (action === 'open_other_group') {
      editor.openTabInOtherGroup(tabId, inGroup)
      return
    }
    if (isEditorTabCloseAction(action)) {
      // One at a time: a tab with unsaved changes asks first, and Cancel stops the rest.
      for (const id of editorTabIdsToClose(tabs, tabId, action)) {
        const result = await closeTab(id, inGroup)
        if (result?.reason === 'close_cancelled' || (result && !result.ok && result.reason !== 'tab_not_found')) break
      }
      return
    }
    if (action === 'reopen_closed') {
      await reopenClosedTab()
      return
    }
    const filePath = String(tabs.find((tab) => tab.id === tabId)?.filePath || '')
    if (!filePath) return
    if (action === 'copy_path') await writeClipboardText(resolveFileTreeAbsolutePath(projectFolder, filePath))
    else if (action === 'copy_relative_path') await writeClipboardText(filePath)
    else if (action === 'reveal') await window.addom?.file?.revealEntry?.(projectFolder, filePath)
  }, [closeTab, projectFolder, reopenClosedTab])

  // Ctrl+\ (the key there on a US keyboard) shows the current file in the other group, opening the split.
  useEffect(() => {
    const handler = (event) => {
      if (!matchesShortcut('editor.openToSide', event)) return
      const editor = useEditorStore.getState()
      if (!editor.activeTab) return
      event.preventDefault()
      editor.openTabInOtherGroup(editor.activeTab)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    const handler = (event) => {
      if (!matchesShortcut('editor.reopenTab', event)) return
      event.preventDefault()
      void reopenClosedTab()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [reopenClosedTab])

  return { closeTab, reopenClosedTab, runTabMenuAction, canReopenClosed }
}
