import { create } from 'zustand'
import {
  buildCanonicalFileUri,
  getModelRegistryEntry,
  getModelRegistrySnapshot,
  isModelRegistryDirty,
  normalizeEditorFilePath,
  normalizeEditorProjectFolder,
  readModelRegistryContent,
  clearModelRegistry,
  ensureModelRegistryEntry,
  removeModelRegistryEntry,
  resolveWorkspaceRelativeFilePath,
  setModelRegistryContent,
  setModelRegistryModel,
  setModelRegistrySavedContent,
  syncModelRegistryLanguage,
} from './editor-model-registry.js'
import { createEditorGitDiffActions, createInitialEditorGitDiffState } from './editor-git-diff-store.js'
import { createEditorSaveActions } from './editor-save-store.js'
import { createEditorFileFormatActions } from './editor-file-format-store.js'
import { createEditorExternalFileActions } from './editor-external-file-store.js'
import { createOpenReadOnlyContentAction } from './editor-read-only-content-store.js'
import { detectEditorLanguage as detectLanguage, isEditorPdfPreview } from '../../common/editor/file-languages.mjs'
import { resolveAbsoluteEvidenceFileReference } from '../components/chat/evidence-file-navigation.mjs'
import { createEditorDeferredTreeActions } from './editor-deferred-tree-store.js'
import {
  createInitialEditorGroups,
  detachTabFromGroup,
  moveTabToGroup,
  normalizeEditorGroups,
  otherEditorGroup,
  reorderTabInGroup,
  showTabInGroup,
} from './editor-groups.mjs'
import {
  normalizeEditorLocation,
  sameEditorFilePath,
  serviceStateFingerprint,
  syncEditorServiceDocument,
} from './editor-store-helpers.mjs'

/**
 * useEditorStore - state for the Editor panel.
 *
 * Tabs: array of { id, filePath, label, modelUri, language }
 *   dirty state is derived from the URI-keyed model registry
 *
 * Tree: set of expanded dir paths
 */

let nextTabSequence = 1
function nextTabId() { return `tab_${nextTabSequence++}` }
let treeRequestSequence = 0
// The latest open request per model URI; a read that resolves for an older one must not touch the model.
let openRequestSequence = 0
const openRequestByUri = new Map()
// How many editor views show each git preview model. One file can show in both editor groups, and
// both then show its one preview model, so the model goes only when its last view lets go.
const gitPreviewViewsByUri = new Map()

function bumpModelRegistryVersion(set) {
  set((state) => ({ modelRegistryVersion: state.modelRegistryVersion + 1 }))
}

function buildTabSnapshot(tab) {
  if (!tab) return null
  return {
    ...tab,
    dirty: typeof tab.dirty === 'boolean'
      ? tab.dirty
      : (tab.modelUri ? isModelRegistryDirty(tab.modelUri) : false),
    savedContent: tab.modelUri ? getTabSavedContentByUri(tab.modelUri) : '',
    content: tab.modelUri ? readModelRegistryContent(tab.modelUri) : '',
  }
}

function getTabSavedContentByUri(modelUri = '') {
  const entry = getModelRegistryEntry(modelUri)
  return String(entry?.savedContent || '')
}

const useEditorStore = create((rawSet, get) => {
  // Every change re-checks the editor groups, so actions that open, close or activate tabs need
  // not know about the split.
  const set = (partial, replace) => {
    rawSet(partial, replace)
    const patch = normalizeEditorGroups(get())
    if (patch) rawSet(patch)
  }
  return ({

  // Tabs
  tabs: [], // { id, filePath, label, modelUri, language, fileEncoding, loading, error, dirty, externalChanged, externalChangedAt, externalChangedSource }
  activeTab: null, // id string: the focused group's active tab
  ...createInitialEditorGroups(),
  pendingReveal: null, // { filePath, line, column, requestId }
  modelRegistryVersion: 0,
  serviceStateByTab: {},
  ...createInitialEditorGitDiffState(),

  getTabSnapshot: (tabId) => {
    const normalizedId = String(tabId || '').trim()
    if (!normalizedId) return null
    const tab = get().tabs.find((candidate) => candidate.id === normalizedId)
    return buildTabSnapshot(tab)
  },

  ...createEditorGitDiffActions({ set, get }),

  setTabServiceState: (tabId, serviceState) => {
    const normalizedId = String(tabId || '').trim()
    if (!normalizedId) return
    set((state) => {
      if (serviceStateFingerprint(state.serviceStateByTab[normalizedId]) === serviceStateFingerprint(serviceState)) {
        return state
      }
      return {
      serviceStateByTab: {
        ...state.serviceStateByTab,
        [normalizedId]: serviceState ?? null,
      },
      }
    })
  },

  getDirtyTabs: () => get().tabs
    .filter((tab) => !tab.loading && !tab.error && tab.modelUri && isModelRegistryDirty(tab.modelUri))
    .map((tab) => buildTabSnapshot(tab))
    .filter(Boolean),

  getTabContent: (tabId) => {
    const tab = get().tabs.find((candidate) => candidate.id === String(tabId || '').trim())
    if (!tab?.modelUri) return ''
    return readModelRegistryContent(tab.modelUri)
  },

  isTabDirty: (tabId) => {
    const tab = get().tabs.find((candidate) => candidate.id === String(tabId || '').trim())
    if (!tab?.modelUri) return false
    return isModelRegistryDirty(tab.modelUri)
  },

  attachTabModel: (tabId, model) => {
    const tab = get().tabs.find((candidate) => candidate.id === String(tabId || '').trim())
    if (!tab?.modelUri) return null
    const entry = setModelRegistryModel(tab.modelUri, model)
    if (entry) {
      syncModelRegistryLanguage(tab.modelUri, tab.language)
      bumpModelRegistryVersion(set)
    }
    return entry?.model || null
  },

  attachGitPreviewModel: (payload = {}, model) => {
    const modelUri = String(payload?.modelUri || '').trim()
    if (!modelUri) return null
    ensureModelRegistryEntry({
      projectFolder: payload?.projectFolder || '',
      filePath: payload?.filePath || '',
      uri: modelUri,
      language: payload?.language || 'plaintext',
    })
    const entry = setModelRegistryModel(modelUri, model)
    setModelRegistrySavedContent(modelUri, payload?.previewContent || '')
    setModelRegistryContent(modelUri, payload?.previewContent || '')
    if (entry) {
      syncModelRegistryLanguage(modelUri, payload?.language || 'plaintext')
      bumpModelRegistryVersion(set)
    }
    return entry?.model || null
  },

  syncGitPreviewModelContent: (payload = {}) => {
    const modelUri = String(payload?.modelUri || '').trim()
    if (!modelUri) return
    ensureModelRegistryEntry({
      projectFolder: payload?.projectFolder || '',
      filePath: payload?.filePath || '',
      uri: modelUri,
      language: payload?.language || 'plaintext',
    })
    setModelRegistrySavedContent(modelUri, payload?.previewContent || '')
    setModelRegistryContent(modelUri, payload?.previewContent || '')
  },

  // A view starts showing a git preview model; `disposeGitPreviewModel` is its release.
  retainGitPreviewModel: (modelUri = '') => {
    const normalizedUri = String(modelUri || '').trim()
    if (normalizedUri) gitPreviewViewsByUri.set(normalizedUri, (gitPreviewViewsByUri.get(normalizedUri) || 0) + 1)
  },

  disposeGitPreviewModel: (modelUri = '') => {
    const normalizedUri = String(modelUri || '').trim()
    if (!normalizedUri) return false
    const views = (gitPreviewViewsByUri.get(normalizedUri) || 0) - 1
    if (views > 0) {
      gitPreviewViewsByUri.set(normalizedUri, views)
      return false
    }
    gitPreviewViewsByUri.delete(normalizedUri)
    const activeTab = get().tabs.find((tab) => tab.modelUri === normalizedUri)
    if (activeTab) return false
    const removed = removeModelRegistryEntry(normalizedUri)
    if (removed) bumpModelRegistryVersion(set)
    return removed
  },

  openFile: async (projectFolder, filePath, metadata = {}) => {
    const readOnly = metadata?.readOnly === true
    const normalizedProjectFolder = normalizeEditorProjectFolder(projectFolder)
    const normalizedPath = resolveWorkspaceRelativeFilePath(normalizedProjectFolder, filePath)
    const modelUri = buildCanonicalFileUri(normalizedProjectFolder, normalizedPath)
    if (!normalizedProjectFolder) return { ok: false, reason: 'missing_project_folder' }
    if (!normalizedPath) return { ok: false, reason: 'missing_file_path' }
    if (!modelUri) return { ok: false, reason: 'invalid_file_uri' }

    const { tabs, activeTab: previousActiveTab } = get()
    const existing = tabs.find((tab) => tab.modelUri === modelUri)
    if (existing && !existing.error) {
      set({ activeTab: existing.id })
      return { ok: true, existing: true, tabId: existing.id, modelUri: existing.modelUri }
    }

    const id = existing?.id || nextTabId()
    const label = normalizedPath.split('/').pop()
    const language = detectLanguage(normalizedPath)
    ensureModelRegistryEntry({
      projectFolder: normalizedProjectFolder,
      filePath: normalizedPath,
      uri: modelUri,
      language,
    })

    if (existing) {
      set((state) => ({
        tabs: state.tabs.map((tab) => tab.id !== id ? tab : {
          ...tab,
          filePath: normalizedPath,
          label,
          modelUri,
          language,
          readOnly,
          fileEncoding: tab.fileEncoding || 'utf8',
          loading: true,
          error: null,
          errorReason: '',
          dirty: false,
          deletedOnDisk: false,
          externalChanged: false,
          externalChangedAt: 0,
          externalChangedSource: '',
        }),
        activeTab: id,
      }))
    } else {
      set((state) => ({
        tabs: [...state.tabs, {
          id,
          filePath: normalizedPath,
          label,
          modelUri,
          language,
          readOnly,
          fileEncoding: 'utf8',
          loading: true,
          error: null,
          errorReason: '',
          dirty: false,
          externalChanged: false,
          externalChangedAt: 0,
          externalChangedSource: '',
        }],
        activeTab: id,
      }))
    }

    const openRequest = ++openRequestSequence
    openRequestByUri.set(modelUri, openRequest)
    const isCurrentOpen = () => (
      openRequestByUri.get(modelUri) === openRequest
      && get().tabs.some((tab) => tab.id === id && tab.modelUri === modelUri)
    )
    const staleOpenResult = { ok: false, cancelled: true, reason: 'stale_open', tabId: id, modelUri }

    // PDFs always open in the PDF preview, even when their bytes happen to be plain text.
    if (isEditorPdfPreview(normalizedPath)) {
      openRequestByUri.delete(modelUri)
      set((state) => ({
        tabs: state.tabs.map((tab) => tab.id !== id ? tab : { ...tab, loading: false, error: null, errorReason: 'file_not_text' }),
      }))
      return { ok: false, reason: 'file_not_text', errorReason: 'file_not_text', tabId: id, modelUri }
    }

    let result
    try {
      result = await window.addom.file.readFile(normalizedProjectFolder, normalizedPath)
    } catch (error) {
      if (!isCurrentOpen()) return staleOpenResult
      const errorMessage = String(error?.message || 'Failed to read file.')
      set((state) => ({
        tabs: state.tabs.map((tab) => tab.id !== id ? tab : { ...tab, loading: false, error: errorMessage }),
      }))
      return { ok: false, reason: errorMessage, tabId: id, modelUri }
    }

    if (!isCurrentOpen()) return staleOpenResult
    openRequestByUri.delete(modelUri)

    if (result?.ok) {
      setModelRegistrySavedContent(modelUri, result.content)
      setModelRegistryContent(modelUri, result.content)
      if (!readOnly) {
        syncEditorServiceDocument('open', {
          projectFolder: normalizedProjectFolder,
          filePath: normalizedPath,
          uri: modelUri,
          language,
          content: result.content,
        })
      }
      set((state) => ({
        tabs: state.tabs.map((tab) => tab.id !== id ? tab : {
          ...tab,
          fileEncoding: String(result.encoding || 'utf8'),
          diskRevision: result.diskRevision || '',
          loading: false,
          error: null,
          errorReason: '',
          dirty: false,
          externalChanged: false,
          externalChangedAt: 0,
          externalChangedSource: '',
        }),
      }))
      bumpModelRegistryVersion(set)
      if (!readOnly) void get().refreshTabGitDiff(normalizedProjectFolder, id)
      return { ok: true, tabId: id, modelUri }
    }

    const errorMessage = String(result?.error || 'Failed to read file.')
    // A chat reference can name a file that never existed (a domain like "Amazon.es"); leave no tab behind for it.
    if (metadata?.discardIfMissing === true && !existing && result?.reason === 'file_not_found') {
      get().closeTab(id, { force: true })
      if (get().tabs.some((tab) => tab.id === previousActiveTab)) set({ activeTab: previousActiveTab })
      return { ok: false, reason: errorMessage, errorReason: 'file_not_found', missing: true }
    }
    set((state) => ({
      tabs: state.tabs.map((tab) => tab.id !== id ? tab : { ...tab, loading: false, error: errorMessage, errorReason: String(result?.reason || '') }),
    }))
    get().clearTabGitDiff(id)
    return { ok: false, reason: errorMessage, errorReason: String(result?.reason || ''), tabId: id, modelUri }
  },

  openReadOnlyContent: createOpenReadOnlyContentAction({
    set,
    get,
    nextTabId,
    onRegistryChange: () => bumpModelRegistryVersion(set),
  }),

  openFileAtLocation: async (projectFolder, filePath, line, column, metadata = {}) => {
    const normalizedPath = resolveWorkspaceRelativeFilePath(projectFolder, filePath)
    if (!projectFolder) return { ok: false, reason: 'missing_project_folder' }
    if (!normalizedPath) return { ok: false, reason: 'missing_file_path' }

    const location = normalizeEditorLocation(line, column)
    if (!location) {
      return get().openFile(projectFolder, normalizedPath, metadata)
    }

    const requestId = `reveal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    set({
      pendingReveal: {
        filePath: normalizedPath,
        line: location.line,
        column: location.column,
        requestId,
      },
    })

    const openResult = await get().openFile(projectFolder, normalizedPath, {
      ...metadata,
      line: location.line,
      column: location.column,
    })
    if (openResult?.ok === false) {
      const currentPendingReveal = get().pendingReveal
      if (currentPendingReveal?.requestId === requestId) {
        set({ pendingReveal: null })
      }
    }
    return openResult
  },

  openEvidenceFileAtLocation: async (absolutePath, line, column) => {
    const resolved = resolveAbsoluteEvidenceFileReference(absolutePath)
    if (!resolved.ok) return resolved
    return get().openFileAtLocation(
      resolved.directoryPath,
      resolved.filePath,
      line ?? resolved.line,
      column ?? resolved.column,
      { source: 'tool_evidence', readOnly: true },
    )
  },

  consumePendingReveal: (filePath) => {
    const normalizedPath = normalizeEditorFilePath(filePath)
    const pendingReveal = get().pendingReveal
    if (!normalizedPath || !pendingReveal || !sameEditorFilePath(pendingReveal.filePath, normalizedPath)) {
      return null
    }
    set({ pendingReveal: null })
    return pendingReveal
  },

  closeTab: (id, options = {}) => {
    const normalizedId = String(id || '').trim()
    if (!normalizedId) return
    const closingTab = get().tabs.find((tab) => tab.id === normalizedId)
    if (!closingTab) return
    // Shown in both groups, the tab only leaves this one: the file stays open in the other.
    const group = options?.group
    if (group && (get().groupTabs?.[otherEditorGroup(group)] || []).includes(normalizedId)) {
      set((state) => detachTabFromGroup(state, normalizedId, group))
      return { ok: true, tabId: normalizedId, detached: true }
    }
    const forceClose = options?.force === true
    if (!forceClose && closingTab.modelUri && isModelRegistryDirty(closingTab.modelUri)) {
      return {
        ok: false,
        reason: 'dirty_tab',
        tabId: normalizedId,
      }
    }

    syncEditorServiceDocument('close', {
      projectFolder: getModelRegistryEntry(closingTab.modelUri)?.projectFolder || '',
      filePath: closingTab.filePath,
      uri: closingTab.modelUri,
      language: closingTab.language,
    })

    set((state) => {
      const tabs = state.tabs.filter((tab) => tab.id !== normalizedId)
      // The groups pick the next tab within the same group.
      const activeTab = state.activeTab === normalizedId ? null : state.activeTab
      const nextServiceStateByTab = { ...state.serviceStateByTab }
      delete nextServiceStateByTab[normalizedId]
      return { tabs, activeTab, serviceStateByTab: nextServiceStateByTab }
    })

    if (!get().tabs.some((tab) => tab.modelUri === closingTab.modelUri)) {
      openRequestByUri.delete(closingTab.modelUri)
      removeModelRegistryEntry(closingTab.modelUri)
      bumpModelRegistryVersion(set)
    }
    get().clearTabGitDiff(normalizedId)
    return {
      ok: true,
      tabId: normalizedId,
    }
  },

  setActiveTab: (id, group = '') => {
    if (group) set((state) => showTabInGroup(state, id, group))
    else set({ activeTab: id })
  },

  focusEditorGroup: (group) => {
    const state = get()
    if (state.focusedGroup === group || !(state.groupTabs?.[group] || []).length) return
    set({ focusedGroup: group, activeTab: state.groupActive[group] })
  },

  // Shows the tab in the other group too (Open to the side, Ctrl+).
  openTabInOtherGroup: (tabId, fromGroup = '') => {
    const state = get()
    const from = fromGroup || state.focusedGroup
    if (!state.tabs.some((tab) => tab.id === tabId)) return
    set((current) => showTabInGroup(current, tabId, otherEditorGroup(from)))
  },

  // A tab dragged onto the other group leaves its own.
  moveTabToGroup: (tabId, from, to) => {
    if (!tabId || from === to || !get().tabs.some((tab) => tab.id === tabId)) return
    set((state) => moveTabToGroup(state, tabId, from, to))
  },

  moveTab: (tabId, targetIndex, group = '') => {
    const normalizedId = String(tabId || '').trim()
    const requestedIndex = Number(targetIndex)
    if (!normalizedId || !Number.isFinite(requestedIndex)) return { ok: false, reason: 'invalid_move' }
    const groupState = get()
    const inGroup = group || (groupState.groupTabs.side.includes(normalizedId) && !groupState.groupTabs.main.includes(normalizedId) ? 'side' : 'main')
    const groupList = groupState.groupTabs?.[inGroup] || []
    if (groupList.includes(normalizedId)) {
      // The index is the tab's place in its group's bar, which is what the user sees.
      const index = Math.max(0, Math.min(groupList.length - 1, Math.round(requestedIndex)))
      const reordered = reorderTabInGroup(groupState, inGroup, normalizedId, index)
      if (!reordered) return { ok: false, reason: 'no_change', tabId: normalizedId, index }
      rawSet(reordered)
      // The shared tab list follows: the tab moves next to its new neighbour in the group.
      const nextList = reordered.groupTabs[inGroup]
      set((state) => {
        const rest = state.tabs.filter((tab) => tab.id !== normalizedId)
        const movedTab = state.tabs.find((tab) => tab.id === normalizedId)
        if (!movedTab) return state
        const after = nextList[index + 1]
        const before = nextList[index - 1]
        const at = after ? rest.findIndex((tab) => tab.id === after) : before ? rest.findIndex((tab) => tab.id === before) + 1 : 0
        rest.splice(at < 0 ? rest.length : at, 0, movedTab)
        return { tabs: rest }
      })
      return { ok: true, tabId: normalizedId, index }
    }

    let moved = false
    let finalIndex = -1
    set((state) => {
      const currentIndex = state.tabs.findIndex((tab) => tab.id === normalizedId)
      if (currentIndex < 0) return state
      const clampedIndex = Math.max(0, Math.min(state.tabs.length - 1, Math.round(requestedIndex)))
      finalIndex = clampedIndex
      if (clampedIndex === currentIndex) return state

      const nextTabs = [...state.tabs]
      const [movedTab] = nextTabs.splice(currentIndex, 1)
      nextTabs.splice(clampedIndex, 0, movedTab)
      moved = true
      return { tabs: nextTabs }
    })

    return moved
      ? { ok: true, tabId: normalizedId, index: finalIndex }
      : { ok: false, reason: 'no_change', tabId: normalizedId, index: finalIndex }
  },

  updateContent: (id, content) => {
    const tab = get().tabs.find((candidate) => candidate.id === String(id || '').trim())
    if (!tab?.modelUri || tab.readOnly) return
    const nextContent = String(content ?? '')
    setModelRegistryContent(tab.modelUri, nextContent)
    const nextDirty = isModelRegistryDirty(tab.modelUri)
    syncEditorServiceDocument('change', {
      projectFolder: getModelRegistryEntry(tab.modelUri)?.projectFolder || '',
      filePath: tab.filePath,
      uri: tab.modelUri,
      language: tab.language,
      content: nextContent,
    })
    if (!!tab.dirty !== nextDirty) {
      set((state) => ({
        tabs: state.tabs.map((candidate) => candidate.id !== tab.id ? candidate : {
          ...candidate,
          dirty: nextDirty,
        }),
      }))
      const projectFolder = getModelRegistryEntry(tab.modelUri)?.projectFolder || ''
      if (projectFolder) {
        void get().refreshTabGitDiff(projectFolder, tab.id)
      }
    }
  },

  ...createEditorSaveActions({ set, get }),

  ...createEditorFileFormatActions({ set, get, onRegistryChange: () => bumpModelRegistryVersion(set) }),

  saveAllDirtyTabs: async (projectFolder) => {
    const dirtyTabs = get().getDirtyTabs()
    const results = []
    for (const tab of dirtyTabs) {
      let result
      try { result = await get().saveTab(projectFolder, tab.id) }
      catch (error) { result = { ok: false, error: String(error?.message || error || 'Save failed.') } }
      results.push({ tabId: tab.id, filePath: tab.filePath, ...result })
    }
    return results
  },

  discardAllDirtyTabs: () => {
    const dirtyTabs = get().getDirtyTabs()
    if (dirtyTabs.length === 0) return
    for (const tab of dirtyTabs) {
      if (!tab.modelUri) continue
      setModelRegistryContent(tab.modelUri, tab.savedContent)
      set((state) => ({
        tabs: state.tabs.map((candidate) => candidate.id !== tab.id ? candidate : {
          ...candidate,
          dirty: false,
          externalChanged: false,
          externalChangedAt: 0,
          externalChangedSource: '',
        }),
      }))
    }
  },

  clearAllTabs: () => {
    const tabs = get().tabs
    for (const tab of tabs) {
      if (!tab?.modelUri) continue
      syncEditorServiceDocument('close', {
        projectFolder: getModelRegistryEntry(tab.modelUri)?.projectFolder || '',
        filePath: tab.filePath,
        uri: tab.modelUri,
        language: tab.language,
      })
    }
    openRequestByUri.clear()
    clearModelRegistry()
    set({
      tabs: [],
      activeTab: null,
      ...createInitialEditorGroups(),
      pendingReveal: null,
      modelRegistryVersion: 0,
      serviceStateByTab: {},
      gitDiffByTab: {},
      gitDiffLoadingByTab: {},
      gitDiffErrorByTab: {},
      gitDiffScopeByTab: {},
      gitDiffUiByTab: {},
      gitDiffRequestByTab: {},
    })
  },

  ...createEditorExternalFileActions({ set, get, getTabSavedContentByUri }),

  getModelRegistrySnapshot: () => getModelRegistrySnapshot(),

  // File tree
  tree: [],
  expandedDirs: new Set(),
  treeLoading: false,
  treeProjectFolder: '',
  treeError: '',

  resetTree: () => {
    treeRequestSequence += 1
    set({
      tree: [],
      treeLoading: false,
      treeProjectFolder: '',
      treeError: '',
    })
  },

  loadTree: async (projectFolder, options = {}) => {
    const project = String(projectFolder || '').trim()
    if (!project) {
      get().resetTree()
      return []
    }
    const throwOnError = options?.throwOnError === true
    const currentProject = String(get().treeProjectFolder || '').trim()
    const isProjectSwitch = currentProject !== project
    const requestId = ++treeRequestSequence
    set({
      ...(isProjectSwitch ? { tree: [] } : {}),
      treeLoading: true,
      treeProjectFolder: project,
      treeError: '',
    })
    try {
      const tree = await window.addom.file.listTree(project)
      if (requestId !== treeRequestSequence) return Array.isArray(tree) ? tree : []
      const nextTree = Array.isArray(tree) ? tree : []
      set({
        tree: nextTree,
        treeLoading: false,
        treeProjectFolder: project,
        treeError: '',
      })
      void get().restoreExpandedDeferredDirs()
      return nextTree
    } catch (error) {
      if (requestId === treeRequestSequence) {
        set({
          ...(isProjectSwitch ? { tree: [] } : {}),
          treeLoading: false,
          treeProjectFolder: project,
          treeError: String(error?.message || error || 'Failed to load file tree.'),
        })
      }
      if (throwOnError) throw error
      return []
    }
  },

  ...createEditorDeferredTreeActions({ set, get }),
  })
})

export { detectLanguage }

export default useEditorStore
