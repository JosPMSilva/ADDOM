import { create } from 'zustand'
import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import {
  areModelCatalogVisibilityEqual,
  DEFAULT_MODEL_CATALOG_VISIBILITY,
  normalizeModelCatalogVisibility,
} from '../../common/api-clients/model-catalog-visibility-settings.mjs'
import {
  createSingletonChatCompanionView,
  CHAT_COMPANION_MODE_FOCUSED,
  CHAT_COMPANION_MODE_SPLIT,
  CHAT_COMPANION_PREVIEW,
  activateChatCompanionView,
  clampChatCompanionSplitRatio,
  clampChatCompanionWidth,
  closeChatCompanionView,
  createChangesCompanionView,
  createNotesCompanionView,
  createPreviewCompanionView,
  createTerminalCompanionView,
  filterChatCompanionViews,
  hideChatCompanionDock,
  moveChatCompanionView,
  moveChatCompanionViewToArea,
  normalizeChatCompanion,
  openChatCompanionView,
  parkChatCompanionView,
  showChatCompanionDock,
  unparkChatCompanionView,
} from '../components/chat/chat-companion-state.mjs'
import {
  createBrowserTabOrderSync,
  reconcileBrowserPageViews,
  resolveBrowserPageMove,
  revealBrowserCompanionView,
} from '../components/chat/browser-page-views.mjs'
import { browserPreviewErrorMessage } from '../components/chat/browser-preview-view-model.mjs'
import useBrowserPreviewStore from './useBrowserPreviewStore.js'
import rendererI18n from '../i18n/init.mjs'
import { createRendererTranslator } from '../i18n/index.mjs'
import {
  openDocumentCompanionInStore,
  persistChatCompanionSplitRatio,
  persistChatCompanionWidth,
  readStoredChatCompanionSplitRatio,
  readStoredChatCompanionWidth,
  switchThreadCompanionDock,
} from './app-store-companion-helpers.mjs'

const pendingConfirmResolvers = new Map()
const confirmQueue = []
const browserTabOrderSync = createBrowserTabOrderSync()
let confirmSequence = 0
let chatDraftInjectionSequence = 0
let managedPlanTurnSequence = 0
let commandPaletteEventSequence = 0
const SUPPORTED_WORKSPACE_PANELS = new Set(['chat', 'editor', 'artifacts', 'automations', 'memory', 'settings'])

function readChatCompanionDock(state) {
  return {
    views: state.chatCompanionViews,
    activeKey: state.activeChatCompanion,
    areaKeys: state.chatCompanionAreaKeys,
  }
}

/** The side panel is open: a tab is in front, or it has no tabs and shows what it can open. */
export function selectChatCompanionPanelOpen(state) {
  return Boolean(state?.activeChatCompanion)
    || (state?.chatCompanionEmptyOpen === true && (state?.chatCompanionViews?.length || 0) === 0)
}

// An open panel whose last tab goes (closed, or left with its thread) stays open on its empty state;
// an open panel arriving at a thread with tabs never collapses behind an empty activeKey.
function writeChatCompanionDockKeepingOpen(state, dock) {
  const wasOpen = selectChatCompanionPanelOpen(state)
  const openDock = wasOpen && !dock.activeKey && dock.views.length > 0
    ? showChatCompanionDock(dock, state.chatCompanionHiddenFocus)
    : dock
  return {
    ...writeChatCompanionDock(openDock),
    chatCompanionEmptyOpen: wasOpen && !openDock.activeKey && openDock.views.length === 0,
  }
}

// A hidden panel always reopens beside the chat, never expanded.
function writeChatCompanionDock(dock) {
  return {
    chatCompanionViews: dock.views,
    activeChatCompanion: dock.activeKey,
    chatCompanionAreaKeys: dock.areaKeys,
    ...(dock.activeKey ? { chatCompanionEmptyOpen: false } : { chatCompanionMode: CHAT_COMPANION_MODE_SPLIT }),
  }
}

function syncMovedBrowserTab(before, after, viewKey) {
  const move = resolveBrowserPageMove(before, after, viewKey)
  if (!move) return
  void browserTabOrderSync.syncMove(move, {
    getBrowserApi: () => (typeof window !== 'undefined' ? window.addom?.browserPreview : null),
    receivePreviewState: (nextState) => useBrowserPreviewStore.getState().receivePreviewState(nextState),
    restoreOrder: (threadId, nextState) => {
      const fallback = nextState || useBrowserPreviewStore.getState().statesByThreadId[threadId]
      if (!fallback) return
      const activeId = (fallback.tabs || []).find((tab) => tab.active)?.id || 0
      useAppStore.getState().reconcileBrowserPageViews(threadId, fallback, activeId, { syncOrder: true })
    },
    onError: (errorMessage) => {
      const t = createRendererTranslator({ locale: rendererI18n.resolvedLanguage || rendererI18n.language || 'en' })
      void requestAppAlert({
        title: t('core:browserPreview.title', { defaultValue: 'Browser' }),
        message: browserPreviewErrorMessage(t, errorMessage),
      })
    },
  })
}

function normalizeSettingsTargetPayload(payload = {}) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const categoryId = String(source.categoryId || '').trim()
  const sectionId = String(source.sectionId || '').trim()
  if (!categoryId || !sectionId) return null
  return {
    categoryId,
    sectionId,
    itemId: String(source.itemId || '').trim(),
    requestedAt: Date.now(),
  }
}

function normalizeConfirmRequest(request = {}) {
  const title = String(request.title || 'Confirm Action').trim() || 'Confirm Action'
  const message = String(request.message || request.body || '').trim()
  const confirmLabel = String(request.confirmLabel || 'Confirm').trim() || 'Confirm'
  const cancelLabel = String(request.cancelLabel || 'Cancel').trim() || 'Cancel'
  const toneValue = String(request.tone || '').trim().toLowerCase()
  const tone = ['danger', 'warning', 'neutral'].includes(toneValue) ? toneValue : 'warning'
  const showCancel = request.showCancel !== false
  const detailSections = Array.isArray(request.detailSections) ? request.detailSections.map((section) => ({
    heading: typeof section?.heading === 'string' ? section.heading : '',
    // A group heading names where its commands come from (a thread and its project).
    ...(section?.group === true ? { group: true } : {}),
    // A string is literal command text (monospace); { text, plain: true } is prose, such as a command's stated
    // reason, with the literal command it names under it when given; a note is a quieter aside.
    items: Array.isArray(section?.items) ? section.items.flatMap((item) => {
      if (typeof item === 'string') return item.length > 0 ? [item] : []
      const text = typeof item?.text === 'string' ? item.text : ''
      const command = typeof item?.command === 'string' ? item.command : ''
      if (item?.plain !== true || !text) return []
      if (item.note === true) return [{ text, plain: true, note: true }]
      return [command ? { text, plain: true, command } : { text, plain: true }]
    }) : [],
  })).filter((section) => section.items.length > 0) : []
  return { title, message, confirmLabel, cancelLabel, tone, showCancel, detailSections }
}

function normalizeChatDraftInjection(payload = {}) {
  const text = String(payload.text || '').trim()
  const guardVisibleText = String(payload.guardVisibleText || '').trim()
  const modeValue = String(payload.mode || '').trim().toLowerCase()
  // 'once' appends too, unless the draft already has the text.
  const mode = ['replace', 'snippet', 'once'].includes(modeValue) ? modeValue : 'append'
  const source = String(payload.source || 'editor_selection').trim() || 'editor_selection'
  const composerBlocks = Array.isArray(payload.composerBlocks)
    ? payload.composerBlocks
      .filter((block) => block && typeof block === 'object')
      .map((block) => {
        const typeValue = String(block.type || 'text').trim().toLowerCase()
        if (typeValue === 'code') {
          return {
            type: 'code',
            language: String(block.language || 'plaintext').trim() || 'plaintext',
            code: String(block.code || ''),
            ...(block.label ? { label: String(block.label) } : {}),
          }
        }
        return {
          type: 'text',
          text: String(block.text || ''),
          ...(block.label ? { label: String(block.label) } : {}),
        }
      })
      .filter((block) => (
        block.type === 'code'
          ? block.code.length > 0 || block.language.length > 0
          : block.text.length > 0
      ))
    : null
  const composerSegments = Array.isArray(payload.composerSegments)
    ? payload.composerSegments
      .filter((segment) => segment && typeof segment === 'object')
      .map((segment) => {
        const typeValue = String(segment.type || 'text').trim().toLowerCase()
        if (typeValue === 'code') {
          return {
            type: 'code',
            language: String(segment.language || 'plaintext').trim() || 'plaintext',
            code: String(segment.code || ''),
            ...(segment.label ? { label: String(segment.label) } : {}),
          }
        }
        return {
          type: 'text',
          text: String(segment.text || ''),
          ...(segment.label ? { label: String(segment.label) } : {}),
        }
      })
      .filter((segment) => (
        segment.type === 'code'
          ? segment.code.length > 0 || segment.language.length > 0
          : segment.text.length > 0
      ))
    : null
  const hiddenPrefix = payload.hiddenPrefix
    && typeof payload.hiddenPrefix === 'object'
    ? {
        kind: String(payload.hiddenPrefix.kind || '').trim() || 'editor_selection_prelude',
        text: String(payload.hiddenPrefix.text || '').trim(),
      }
    : null
  return {
    id: `chat_draft_${Date.now()}_${(++chatDraftInjectionSequence).toString(36)}`,
    text,
    // The request that goes into the input next to the injected chips (text alone becomes the draft).
    draftText: String(payload.draftText || '').trim(),
    guardVisibleText,
    mode,
    source,
    composerBlocks: Array.isArray(composerBlocks) && composerBlocks.length > 0 ? composerBlocks : null,
    composerSegments: Array.isArray(composerSegments) && composerSegments.length > 0 ? composerSegments : null,
    hiddenPrefix: hiddenPrefix && hiddenPrefix.text ? hiddenPrefix : null,
    focusComposer: payload.focusComposer !== false,
    // Sends as soon as it lands in the thread's composer.
    autoSend: payload.autoSend === true,
    threadId: String(payload.threadId || '').trim(),
    requestedAt: Date.now(),
  }
}

function normalizeManagedPlanTurnRequest(payload = {}) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const kind = String(source.kind || '').trim().toLowerCase()
  const threadId = String(source.threadId || '').trim()
  if (!threadId || (kind !== 'revise_plan' && kind !== 'implement_plan' && kind !== 'terminate_plan')) return null
  return {
    id: `managed_plan_turn_${Date.now()}_${(++managedPlanTurnSequence).toString(36)}`,
    kind,
    threadId,
    planAction: source.planAction && typeof source.planAction === 'object'
      ? { ...source.planAction }
      : null,
    handoff: source.handoff && typeof source.handoff === 'object'
      ? { ...source.handoff }
      : null,
    content: String(source.content || ''),
    projectRoot: String(source.projectRoot || '').trim(),
  }
}

function normalizeActivePanel(panel = '') {
  const normalized = String(panel || '').trim().toLowerCase()
  return SUPPORTED_WORKSPACE_PANELS.has(normalized) ? normalized : 'chat'
}

function settleConfirmDialog(id, result) {
  const key = String(id || '').trim()
  if (!key) return
  const resolver = pendingConfirmResolvers.get(key)
  pendingConfirmResolvers.delete(key)
  try {
    resolver?.(result)
  } catch {
    // Non-fatal resolver error.
  }
}

function activateNextQueuedConfirm() {
  const state = useAppStore.getState?.()
  if (!state || typeof state._setActiveConfirmDialog !== 'function') return
  if (state.confirmDialog?.id) return
  const next = confirmQueue.shift() || null
  if (!next) return
  state._setActiveConfirmDialog(next)
}

export function requestAppConfirm(request = {}) {
  const dialog = {
    id: `confirm_${Date.now()}_${(++confirmSequence).toString(36)}`,
    ...normalizeConfirmRequest(request),
  }
  return new Promise((resolve) => {
    pendingConfirmResolvers.set(dialog.id, (value) => resolve(value === true))
    confirmQueue.push(dialog)
    activateNextQueuedConfirm()
  })
}

export function requestAppChoice(request = {}) {
  const choices = (request.choices || []).filter((choice) => typeof choice?.value === 'string' && typeof choice?.label === 'string').slice(0, 5)
  const dialog = { id: 'choice_' + (++confirmSequence), ...normalizeConfirmRequest(request), choices }
  return new Promise((resolve) => {
    pendingConfirmResolvers.set(dialog.id, (value) => resolve(choices.some((choice) => choice.value === value) ? value : 'cancel'))
    confirmQueue.push(dialog)
    activateNextQueuedConfirm()
  })
}

export function requestAppAlert(request = {}) {
  return requestAppConfirm({
    tone: 'neutral',
    confirmLabel: 'OK',
    showCancel: false,
    ...request,
  })
}

/**
 * useAppStore - global renderer state.
 */
const useAppStore = create((set) => ({
  projectFolder: null,
  setProjectFolder: (folder) => set({ projectFolder: folder }),

  activeProjectId: null,
  setActiveProjectId: (id) => set((state) => {
    const activeProjectId = id || null
    if (state.activeProjectId === activeProjectId) return { activeProjectId }
    const scoped = filterChatCompanionViews(readChatCompanionDock(state), (view) => (
      view.type !== 'document' || view.sourceKind === 'managed_plan' || view.projectId === activeProjectId
    ))
    return {
      activeProjectId,
      ...writeChatCompanionDockKeepingOpen(state, scoped),
      chatCompanionMode: CHAT_COMPANION_MODE_SPLIT,
    }
  }),

  activeThreadId: null,
  setActiveThreadId: (id) => set((state) => {
    const activeThreadId = id || null
    if (state.activeThreadId === activeThreadId) return { activeThreadId }
    // The thread left keeps its browser and plans parked; the one shown gets its own back.
    const { dock, parked, focusByThread } = switchThreadCompanionDock(state, readChatCompanionDock(state), activeThreadId)
    return {
      activeThreadId,
      chatCompanionParkedByThread: parked,
      chatCompanionFocusByThread: focusByThread,
      ...writeChatCompanionDockKeepingOpen(state, dock),
    }
  }),
  // Applies project, folder, thread, and workspace mode in one commit so switching projects
  // parks thread-owned views cleanly without intermediate renders or dropping managed plans.
  setActiveWorkspaceTarget: ({ projectId, projectFolder, threadId, workspaceViewMode } = {}) => set((state) => {
    const nextProjectId = projectId === undefined ? state.activeProjectId : (projectId || null)
    const nextProjectFolder = projectFolder === undefined ? state.projectFolder : (projectFolder || null)
    const nextThreadId = threadId === undefined ? state.activeThreadId : (threadId || null)
    const nextWorkspaceViewMode = workspaceViewMode === undefined
      ? state.workspaceViewMode
      : (workspaceViewMode === 'workspace' ? 'workspace' : 'project-entry')

    const projectChanged = state.activeProjectId !== nextProjectId
    const threadChanged = state.activeThreadId !== nextThreadId
    let dock = readChatCompanionDock(state)
    let parked = state.chatCompanionParkedByThread
    let focusByThread = state.chatCompanionFocusByThread

    if (projectChanged) {
      dock = filterChatCompanionViews(dock, (view) => (
        view.type !== 'document' || view.sourceKind === 'managed_plan' || view.projectId === nextProjectId
      ))
    }
    if (threadChanged) {
      const switched = switchThreadCompanionDock(state, dock, nextThreadId)
      dock = switched.dock
      parked = switched.parked
      focusByThread = switched.focusByThread
    }

    const patch = {
      projectFolder: nextProjectFolder,
      activeProjectId: nextProjectId,
      activeThreadId: nextThreadId,
      workspaceViewMode: nextWorkspaceViewMode,
    }
    if (threadChanged) {
      patch.chatCompanionParkedByThread = parked
      patch.chatCompanionFocusByThread = focusByThread
      Object.assign(patch, writeChatCompanionDockKeepingOpen(state, dock))
    } else if (projectChanged) {
      Object.assign(patch, writeChatCompanionDockKeepingOpen(state, dock))
    }
    if (projectChanged) patch.chatCompanionMode = CHAT_COMPANION_MODE_SPLIT
    return patch
  }),
  // A deleted thread's parked views go with it.
  forgetChatCompanionThread: (id) => set((state) => {
    const key = String(id || '')
    const hasParked = key && Object.hasOwn(state.chatCompanionParkedByThread, key)
    const hasFocus = key && Object.hasOwn(state.chatCompanionFocusByThread, key)
    if (!hasParked && !hasFocus) return {}
    const patch = {}
    if (hasParked) {
      const parked = { ...state.chatCompanionParkedByThread }
      delete parked[key]
      patch.chatCompanionParkedByThread = parked
    }
    if (hasFocus) {
      const focusByThread = { ...state.chatCompanionFocusByThread }
      delete focusByThread[key]
      patch.chatCompanionFocusByThread = focusByThread
    }
    return patch
  }),

  // 'project-entry' | 'workspace'
  workspaceViewMode: 'project-entry',
  setWorkspaceViewMode: (mode) => {
    const next = mode === 'workspace' ? mode : 'project-entry'
    set({ workspaceViewMode: next })
  },

  // 'chat' | 'editor' | 'artifacts' | 'automations' | 'memory' | 'settings'
  activePanel: 'chat',
  setActivePanel: (panel) => set({ activePanel: normalizeActivePanel(panel) }),
  // A thread another page asks to open (the Memory panel's "last change" link). App takes it, opens the
  // thread through the workspace target flow and shows the chat.
  pendingThreadTarget: null,
  requestOpenThread: ({ projectId = '', threadId = '' } = {}) => {
    if (!threadId) return
    set({ pendingThreadTarget: { projectId: String(projectId || ''), threadId: String(threadId) } })
  },
  clearPendingThreadTarget: () => set({ pendingThreadTarget: null }),
  activeChatCompanion: '',
  chatCompanionViews: [],
  chatCompanionParkedByThread: {},
  chatCompanionFocusByThread: {},
  chatCompanionAreaKeys: { top: '', bottom: '' },
  chatCompanionMode: CHAT_COMPANION_MODE_SPLIT,
  chatCompanionWidth: readStoredChatCompanionWidth(),
  // Top area's share of the panel height; null follows the top view (a preview fits its page).
  chatCompanionSplitRatio: readStoredChatCompanionSplitRatio(),
  setActiveChatCompanion: (value) => set((state) => {
    const requested = normalizeChatCompanion(value)
    if (!requested) return { activeChatCompanion: '', chatCompanionMode: CHAT_COMPANION_MODE_SPLIT }
    const singleton = createSingletonChatCompanionView(requested)
    if (!singleton) return writeChatCompanionDock(activateChatCompanionView(readChatCompanionDock(state), requested))
    return writeChatCompanionDock(openChatCompanionView(readChatCompanionDock(state), singleton))
  }),
  // The header's panel toggle. Hiding keeps every tab and remembers the focused one for showing
  // again; a panel without tabs opens on its empty state, which lists what it can open.
  chatCompanionHiddenFocus: '',
  chatCompanionEmptyOpen: false,
  toggleChatCompanionPanel: () => set((state) => {
    const dock = readChatCompanionDock(state)
    if (selectChatCompanionPanelOpen(state)) {
      return {
        chatCompanionEmptyOpen: false,
        chatCompanionHiddenFocus: state.activeChatCompanion || state.chatCompanionHiddenFocus,
        ...writeChatCompanionDock(hideChatCompanionDock(dock)),
      }
    }
    if (dock.views.length > 0) return writeChatCompanionDock(showChatCompanionDock(dock, state.chatCompanionHiddenFocus))
    return { activePanel: 'chat', chatCompanionEmptyOpen: true }
  }),
  openChatCompanionNotes: () => set((state) => {
    const view = createNotesCompanionView({ threadId: state.activeThreadId })
    if (!view) return {}
    return { activePanel: 'chat', ...writeChatCompanionDock(openChatCompanionView(readChatCompanionDock(state), view)) }
  }),
  // The composer's Notes chip: a Notes tab on screen closes (and the panel with it when it was the
  // last tab, as the chip opened it); one behind another tab or in a hidden panel comes to the front.
  toggleChatCompanionNotes: () => set((state) => {
    const view = createNotesCompanionView({ threadId: state.activeThreadId })
    if (!view) return {}
    const dock = readChatCompanionDock(state)
    const open = dock.views.find((entry) => entry.key === view.key)
    const onScreen = open && selectChatCompanionPanelOpen(state)
      && (dock.activeKey === view.key || dock.areaKeys?.[open.area] === view.key)
    if (!onScreen) return { activePanel: 'chat', ...writeChatCompanionDock(openChatCompanionView(dock, view)) }
    const closed = closeChatCompanionView(dock, view.key)
    return closed.views.length > 0
      ? writeChatCompanionDockKeepingOpen(state, closed)
      : { ...writeChatCompanionDock(closed), chatCompanionEmptyOpen: false }
  }),
  openChatCompanionPreview: (threadId = '') => set((state) => {
    const view = createPreviewCompanionView({ threadId })
    if (!view || view.threadId !== state.activeThreadId) return {}
    const previewState = useBrowserPreviewStore.getState().statesByThreadId[view.threadId]
    const next = revealBrowserCompanionView(readChatCompanionDock(state), view.threadId, previewState)
    return next ? { activePanel: 'chat', ...writeChatCompanionDock(next) } : {}
  }),
  // The terminal belongs to its thread. Opening it for a thread that is not shown parks it as
  // shown, so a shell opened in the background is there when that thread is shown.
  openChatCompanionTerminal: (threadId = '') => set((state) => {
    const view = createTerminalCompanionView({ threadId: threadId || state.activeThreadId })
    if (!view) return {}
    if (view.threadId === state.activeThreadId) return writeChatCompanionDock(openChatCompanionView(readChatCompanionDock(state), view))
    const parked = parkChatCompanionView(state.chatCompanionParkedByThread, view)
    return parked === state.chatCompanionParkedByThread ? {} : { chatCompanionParkedByThread: parked }
  }),
  // Closing the view never ends a shell; the sessions keep running and the view can come back.
  closeChatCompanionTerminal: (threadId = '') => set((state) => {
    const view = createTerminalCompanionView({ threadId: threadId || state.activeThreadId })
    if (!view) return {}
    if (view.threadId === state.activeThreadId) {
      const dock = readChatCompanionDock(state)
      return dock.views.some((entry) => entry.key === view.key) ? writeChatCompanionDock(closeChatCompanionView(dock, view.key)) : {}
    }
    const parked = unparkChatCompanionView(state.chatCompanionParkedByThread, view.threadId, view.key)
    return parked === state.chatCompanionParkedByThread ? {} : { chatCompanionParkedByThread: parked }
  }),
  openChatCompanionChanges: ({ turnId = '', scope = '' } = {}) => set((state) => {
    const view = createChangesCompanionView({ threadId: state.activeThreadId, turnId, scope })
    if (!view) return {}
    return { activePanel: 'chat', ...writeChatCompanionDock(openChatCompanionView(readChatCompanionDock(state), view)) }
  }),
  activateChatCompanionView: (viewKey) => set((state) => (
    writeChatCompanionDock(activateChatCompanionView(readChatCompanionDock(state), viewKey))
  )),
  moveChatCompanionView: (viewKey, targetIndex) => {
    let before = null
    let after = null
    set((state) => {
      before = readChatCompanionDock(state)
      after = moveChatCompanionView(before, viewKey, targetIndex)
      return writeChatCompanionDock(after)
    })
    syncMovedBrowserTab(before, after, viewKey)
  },
  moveChatCompanionViewToArea: (viewKey, area, targetIndex) => {
    let before = null
    let after = null
    set((state) => {
      before = readChatCompanionDock(state)
      after = moveChatCompanionViewToArea(before, viewKey, area, targetIndex)
      return writeChatCompanionDock(after)
    })
    syncMovedBrowserTab(before, after, viewKey)
  },
  closeChatCompanionView: (viewKey = '') => {
    // A browser page's tab is the page: closing the tab closes the page, and the tab goes when the
    // browser's state no longer lists the page. Dropping the tab first would only see it put back
    // by the state, which still lists the page until the close lands.
    const page = readChatCompanionDock(useAppStore.getState()).views.find((view) => view.key === viewKey && view.tabId)
    const browser = page ? window.addom?.browserPreview : null
    if (browser?.tab) {
      void browser.tab(page.threadId, 'close', page.tabId)
        .then((result) => { if (result?.state) useBrowserPreviewStore.getState().receivePreviewState(result.state) })
        .catch(() => {})
      return
    }
    set((state) => writeChatCompanionDockKeepingOpen(state, closeChatCompanionView(readChatCompanionDock(state), viewKey)))
  },
  // The panel's browser page tabs follow the thread's browser pages.
  reconcileBrowserPageViews: (threadId = '', previewState = null, previousActiveId = 0, options = {}) => set((state) => {
    if (!threadId || threadId !== state.activeThreadId) return {}
    const dock = readChatCompanionDock(state)
    const syncOrder = options?.syncOrder !== false && !browserTabOrderSync.isPending(threadId)
    const next = reconcileBrowserPageViews(dock, { threadId, state: previewState, previousActiveId, syncOrder })
    if (next === dock) return {}
    // A last page closed from inside the browser leaves the empty panel, as closing its tab does.
    if (dock.activeKey || !next.activeKey) return writeChatCompanionDockKeepingOpen(state, next)
    // A background page switch while hidden must not pop the panel open; remember its replacement if hidden from the browser.
    const previous = dock.views.find((view) => view.key === state.chatCompanionHiddenFocus)
    const wasBrowser = previous?.type === CHAT_COMPANION_PREVIEW && previous.threadId === threadId
    return {
      ...writeChatCompanionDock(hideChatCompanionDock(next)),
      chatCompanionHiddenFocus: wasBrowser ? next.activeKey : state.chatCompanionHiddenFocus,
    }
  }),
  openDocumentCompanion: (payload = {}) => openDocumentCompanionInStore(payload, {
    set,
    readDock: readChatCompanionDock,
    writeDock: writeChatCompanionDock,
  }),
  // Expanding names the view whose area fills the workspace; restoring brings both areas back.
  toggleChatCompanionMode: (viewKey = '') => set((state) => {
    if (state.chatCompanionMode === CHAT_COMPANION_MODE_FOCUSED) return { chatCompanionMode: CHAT_COMPANION_MODE_SPLIT }
    const dock = viewKey ? activateChatCompanionView(readChatCompanionDock(state), viewKey) : readChatCompanionDock(state)
    return { ...writeChatCompanionDock(dock), chatCompanionMode: CHAT_COMPANION_MODE_FOCUSED }
  }),
  setChatCompanionSplitRatio: (value) => {
    const ratio = clampChatCompanionSplitRatio(value)
    persistChatCompanionSplitRatio(ratio)
    set({ chatCompanionSplitRatio: ratio })
  },
  setChatCompanionWidth: (value, viewportWidth = 0) => {
    const width = clampChatCompanionWidth(value, viewportWidth)
    persistChatCompanionWidth(width)
    set({ chatCompanionWidth: width })
  },
  settingsTarget: null,
  openSettingsTarget: (payload = {}) => {
    const target = normalizeSettingsTargetPayload(payload)
    set({
      activePanel: 'settings',
      ...(target ? { settingsTarget: target } : {}),
    })
  },
  clearSettingsTarget: () => set({ settingsTarget: null }),

  pendingChatDraftInjection: null,
  queueChatDraftInjection: (payload) => set({
    pendingChatDraftInjection: normalizeChatDraftInjection(payload),
  }),
  clearPendingChatDraftInjection: () => set({ pendingChatDraftInjection: null }),

  pendingManagedPlanTurnRequest: null,
  queueManagedPlanTurnRequest: (payload) => set({
    pendingManagedPlanTurnRequest: normalizeManagedPlanTurnRequest(payload),
  }),
  clearPendingManagedPlanTurnRequest: (requestId = '') => set((state) => (
    requestId && state.pendingManagedPlanTurnRequest?.id !== requestId
      ? state
      : { pendingManagedPlanTurnRequest: null }
  )),

  // The keyboard shortcuts dialog: Ctrl+/, /shortcuts and the command palette open it.
  shortcutsDialogOpen: false,
  setShortcutsDialogOpen: (open) => set({ shortcutsDialogOpen: open === true }),

  commandPaletteEvent: null,
  emitCommandPaletteEvent: (type, payload = {}) => set({
    commandPaletteEvent: {
      id: `cmd_palette_evt_${Date.now()}_${(++commandPaletteEventSequence).toString(36)}`,
      type: String(type || '').trim(),
      payload: payload && typeof payload === 'object' ? { ...payload } : {},
      emittedAt: Date.now(),
    },
  }),


  uiScale: 1,
  setUiScale: (value) => {
    const nextValue = Number(value)
    if (!Number.isFinite(nextValue) || nextValue <= 0) return
    set((state) => (
      state.uiScale === nextValue
        ? state
        : { uiScale: nextValue }
    ))
  },
  permissionMode: 'ask',
  setPermissionMode: (value) => {
    const nextPermissionMode = normalizePermissionMode(value)
    set((state) => (
      state.permissionMode === nextPermissionMode
        ? state
        : { permissionMode: nextPermissionMode }
    ))
  },

  inlineCompletionEnabled: true,
  setInlineCompletionEnabled: (v) => {
    const nextValue = !!v
    set((state) => (
      state.inlineCompletionEnabled === nextValue
        ? state
        : { inlineCompletionEnabled: nextValue }
    ))
  },

  attachmentTextExtractionEnabled: false,
  setAttachmentTextExtractionEnabled: (v) => {
    const nextValue = !!v
    set((state) => (
      state.attachmentTextExtractionEnabled === nextValue
        ? state
        : { attachmentTextExtractionEnabled: nextValue }
    ))
  },

  liveExecutionStreamEnabled: true,
  setLiveExecutionStreamEnabled: (v) => {
    const nextValue = !!v
    set((state) => (
      state.liveExecutionStreamEnabled === nextValue
        ? state
        : { liveExecutionStreamEnabled: nextValue }
    ))
  },

  modelCatalogVisibility: normalizeModelCatalogVisibility(DEFAULT_MODEL_CATALOG_VISIBILITY),
  setModelCatalogVisibility: (value) => {
    const nextValue = normalizeModelCatalogVisibility(value)
    set((state) => (
      areModelCatalogVisibilityEqual(state.modelCatalogVisibility, nextValue)
        ? state
        : { modelCatalogVisibility: nextValue }
    ))
  },

  confirmDialog: null,
  _setActiveConfirmDialog: (dialog) => set({
    confirmDialog: dialog && typeof dialog === 'object' ? { ...dialog } : null,
  }),
  resolveConfirmDialog: (result) => {
    const state = useAppStore.getState?.()
    const currentId = String(state?.confirmDialog?.id || '').trim()
    set({ confirmDialog: null })
    if (currentId) settleConfirmDialog(currentId, result)
    activateNextQueuedConfirm()
  },
  clearConfirmDialog: () => {
    const state = useAppStore.getState?.()
    const currentId = String(state?.confirmDialog?.id || '').trim()
    set({ confirmDialog: null })
    if (currentId) settleConfirmDialog(currentId, false)
    activateNextQueuedConfirm()
  },
}))

export default useAppStore
