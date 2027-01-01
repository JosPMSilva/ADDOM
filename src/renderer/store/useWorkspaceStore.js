import { keepsLiveThreadSession, loadStartOfTurnFromMain, threadHistoryLoaded } from './chat/live-turn-reattach.mjs'
import useAutomationsStore from './useAutomationsStore.js'
import { buildThreadHistoryCursor } from './chat/thread-history-cursor.mjs'
import {
  beginTimelineRequest,
  checkHeldHistory,
  finishTimelineRequest,
  isCurrentTimelineRequest,
  latestTimelineRequestByThread,
  loadWholeTimeline,
} from './workspace-timeline-loading.mjs'
import { applyNewThreadRoute } from './chat/new-thread-route.mjs'
import { createThreadToShow, focusComposerOfNewThread } from './workspace-new-thread.mjs'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createCoalescedPersistStorage } from './coalesced-persist-storage.mjs'
import useAppStore from './useAppStore.js'
import useChatStore from './useChatStore.js'
import useTerminalStore from './useTerminalStore.js'
import {
  clearDeletedThreadRendererState,
  normalizeThreadTerminalNavigationOptions,
} from './workspace-thread-renderer-state.mjs'
import { captureChatRouteState } from './chat/thread-session-store-utils.mjs'
import {
  normalizeProjectArchiveOverrides,
  normalizeProjectRestorePriorities,
  pruneProjectArchiveOverrides,
  pruneProjectRestorePriorities,
  withThisSessionRanks,
} from '../components/workspace-project-entry-state.mjs'
import { createWorkspaceProjectLifecycleActions } from './workspace-project-lifecycle-actions.js'
import {
  clampWorkspaceRailWidth,
  WORKSPACE_RAIL_DEFAULT_WIDTH,
} from '../components/workspace/workspace-rail-state.mjs'
import {
  captureWorkspaceTargetRoute,
  resolveProjectActivationThreadId,
  resolveWorkspaceTargetIntent,
} from './workspace-target-activation.mjs'
import {
  clearCachedProjectThreads,
  readCachedProjectThreads,
  writeCachedProjectThreads,
} from './workspace-thread-cache.mjs'

const WORKSPACE_STORAGE_KEY = 'addom-workspace-ui-v1'
let workspaceSelectionRequestSequence = 0
let projectsLoadPromise = null
let threadListRequestSequence = 0

function normalizeId(value) {
  const id = String(value ?? '').trim()
  return id || null
}

function normalizeWorkspaceViewMode(value) {
  const mode = String(value ?? '').trim().toLowerCase()
  if (mode === 'workspace') return mode
  return 'project-entry'
}

function beginWorkspaceSelectionRequest() {
  workspaceSelectionRequestSequence += 1
  return workspaceSelectionRequestSequence
}

const threadsAwaitingHistory = new Set()

// A turn already running when the window reloaded holds only its own messages: the stored history comes in
// once it ends, if its thread is still open (another loads when opened). A session with every message is left.
function reloadHistoryAfterLiveTurn(threadId, events, reload) {
  if (threadsAwaitingHistory.has(threadId)) return
  const session = useChatStore.getState().getThreadState(threadId)
  const heldUsers = (session?.messages || []).filter((message) => message?.role === 'user').length
  const storedUsers = events.filter((event) => event?.kind === 'user_message').length
  if (heldUsers >= storedUsers) return
  threadsAwaitingHistory.add(threadId)
  const stop = useChatStore.subscribe((state) => {
    if (state.hasLiveThreadSession(threadId)) return
    stop()
    threadsAwaitingHistory.delete(threadId)
    if (useChatStore.getState().activeThreadId === threadId) void reload(threadId)
  })
}

function isCurrentWorkspaceSelectionRequest(token) {
  return token === workspaceSelectionRequestSequence
}

function applyThreadSessionSelection(thread) {
  const source = thread && typeof thread === 'object' ? thread : {}
  const threadId = normalizeId(source.id)
  const provider = String(source.lastProvider || '').trim()
  const model = String(source.lastModel || '').trim()
  if (!provider && !model) return
  const chat = useChatStore.getState()
  // Persisted metadata can describe the previous completed turn while this
  // thread is running with a newly selected route. Preserve the live session.
  if (threadId && chat.hasLiveThreadSession(threadId)) return
  chat.setThreadRoute({ providerId: provider, model }, threadId ? { threadId } : undefined)
}

const useWorkspaceStore = create(persist((set, get) => ({
  projects: [],
  projectEntryArchivedAtById: {},
  projectEntryRestoredAtById: {},
  threads: [],
  // Project the `threads` list belongs to. The list is loaded while the active project changes
  // (at startup it is loaded before the project is activated), so consumers must not assume
  // it belongs to `activeProjectId`.
  threadsProjectId: null,
  loadingProjects: true,
  loadingThreads: false,
  loadingTimeline: false,
  failedTimelineThreadId: '',
  initialized: false,
  error: '',

  activeProjectId: null,
  activeThreadId: null,
  preferredProjectId: null,
  restoreWorkspaceViewMode: 'project-entry',
  workspaceRailOpen: true,
  workspaceRailWidth: WORKSPACE_RAIL_DEFAULT_WIDTH,
  // Width of the projects list while a browser drag keeps it folded; 0 when the user owns its state.
  workspaceRailFoldedWidth: 0,

  setWorkspaceRailOpen: (open) => set({ workspaceRailOpen: open === true, workspaceRailFoldedWidth: 0 }),
  setWorkspaceRailFolded: (folded, width = 0) => set({
    workspaceRailOpen: folded !== true,
    workspaceRailFoldedWidth: folded === true ? Math.max(0, Math.round(Number(width) || 0)) : 0,
  }),
  setWorkspaceRailWidth: (width) => set({
    workspaceRailWidth: clampWorkspaceRailWidth(width),
  }),

  ...createWorkspaceProjectLifecycleActions({ get, set }),

  applyProjectActivation: async (projectInfo, activeThread = null, { selectionToken = null, newThread = false, route = null } = {}) => {
    const normalizedProject = projectInfo && typeof projectInfo === 'object' ? projectInfo : null
    const projectId = normalizeId(normalizedProject?.id)
    if (!projectId) return null
    if (selectionToken !== null && !isCurrentWorkspaceSelectionRequest(selectionToken)) {
      return { project: normalizedProject, activeThread }
    }

    const provisionalThreadId = normalizeId(activeThread?.id) || normalizeId(normalizedProject?.activeThreadId)
    const cachedThreads = readCachedProjectThreads(projectId)
    useTerminalStore.getState().primeCachedProject?.(normalizedProject?.path || '')

    set({
      activeProjectId: projectId,
      activeThreadId: provisionalThreadId,
      preferredProjectId: projectId,
      restoreWorkspaceViewMode: 'workspace',
      threads: cachedThreads || [],
      threadsProjectId: cachedThreads ? projectId : null,
      error: '',
    })

    const app = useAppStore.getState()
    app.setActiveWorkspaceTarget({
      projectId,
      projectFolder: normalizedProject?.path || null,
      threadId: provisionalThreadId,
      workspaceViewMode: 'workspace',
    })
    applyThreadSessionSelection(activeThread)
    if (newThread) {
      applyNewThreadRoute(useChatStore.getState(), provisionalThreadId, route)
      useChatStore.getState().applyHomeChatMode(provisionalThreadId)
    }

    const provisionalTimelineLoad = provisionalThreadId
      ? get().loadTimeline(provisionalThreadId)
      : Promise.resolve([])

    // The project list and this project's threads load side by side, while the timeline already loads.
    const [, threads] = await Promise.all([
      get().loadProjects({ quiet: true }),
      get().loadThreads(projectId, { quiet: Boolean(cachedThreads) }),
    ])
    if (selectionToken !== null && !isCurrentWorkspaceSelectionRequest(selectionToken)) {
      return { project: normalizedProject, activeThread }
    }

    const resolvedThreadId = resolveProjectActivationThreadId(activeThread, normalizedProject, threads)
    if (resolvedThreadId !== normalizeId(get().activeThreadId)) {
      set({ activeThreadId: resolvedThreadId })
      app.setActiveThreadId(resolvedThreadId)
    }
    if (!normalizeId(activeThread?.id) && resolvedThreadId) {
      const resolvedThread = threads.find((thread) => normalizeId(thread?.id) === resolvedThreadId) || null
      applyThreadSessionSelection(resolvedThread)
    }
    if (resolvedThreadId === provisionalThreadId) {
      await provisionalTimelineLoad
    } else {
      await get().loadTimeline(resolvedThreadId)
    }
    return {
      project: normalizedProject,
      activeThread: activeThread && typeof activeThread === 'object'
        ? activeThread
        : (threads.find((thread) => normalizeId(thread?.id) === resolvedThreadId) || null),
    }
  },

  loadProjects: async (options = {}) => {
    const quiet = options?.quiet === true
    if (projectsLoadPromise) return projectsLoadPromise
    if (!quiet) set({ loadingProjects: true, error: '' })
    projectsLoadPromise = Promise.resolve()
      .then(async () => {
        const rows = await window.addom.workspace.listProjects()
        const safeRows = withThisSessionRanks(Array.isArray(rows) ? rows : [])
        set((state) => ({
          projects: safeRows,
          loadingProjects: false,
          projectEntryRestoredAtById: pruneProjectRestorePriorities(
            safeRows,
            state.projectEntryRestoredAtById,
          ),
          projectEntryArchivedAtById: pruneProjectArchiveOverrides(
            safeRows,
            state.projectEntryArchivedAtById,
          ),
        }))
        return safeRows
      })
      .catch((err) => {
        set({ loadingProjects: false, error: String(err?.message ?? 'Failed to load projects.') })
        return []
      })
      .finally(() => {
        projectsLoadPromise = null
      })
    return projectsLoadPromise
  },

  loadThreads: async (projectId, options = {}) => {
    const pid = normalizeId(projectId)
    const quiet = options?.quiet === true
    if (!pid) {
      set({ threads: [], threadsProjectId: null })
      return []
    }
    const request = ++threadListRequestSequence
    if (!quiet) set({ loadingThreads: true, error: '' })
    try {
      const rows = await window.addom.workspace.listThreads(pid)
      const list = Array.isArray(rows) ? rows : []
      writeCachedProjectThreads(pid, list)
      // A slower answer for a project the user has already left must not replace the newer list.
      if (request === threadListRequestSequence) set({ threads: list, threadsProjectId: pid, loadingThreads: false })
      return list
    } catch (err) {
      if (request === threadListRequestSequence) set({ loadingThreads: false, error: String(err?.message ?? 'Failed to load threads.') })
      return []
    }
  },

  loadTimeline: async (threadId) => {
    const tid = normalizeId(threadId)
    const chat = useChatStore.getState()
    chat.setActiveThread(tid)
    if (!tid) {
      chat.hydrateFromTimeline([], { threadId: tid })
      return []
    }

    if (useAutomationsStore.getState().automations?.some(({ openRun }) => openRun?.threadId === tid)) loadStartOfTurnFromMain(tid)
    const request = beginTimelineRequest(tid)
    set({ loadingTimeline: true, failedTimelineThreadId: '', error: '' })
    try {
      const heldCheck = checkHeldHistory(tid, chat, request)
      if (heldCheck) {
        if (await heldCheck) return []
        if (!isCurrentTimelineRequest(request)) return []
      }
      const events = await loadWholeTimeline(tid, request)
      const safeEvents = Array.isArray(events) ? events : []
      let finalEvents = safeEvents
      if (!isCurrentTimelineRequest(request)) return finalEvents
      const preserveLiveThreadSession = keepsLiveThreadSession(tid, chat)
      // An empty history is loaded too, so a live turn waiting on it is shown again.
      if (!preserveLiveThreadSession) {
        chat.hydrateFromTimeline(safeEvents, { threadId: tid })
        // Only a whole, current, hydrated load says where the held history ends.
        chat.setThreadHistoryCursor(tid, buildThreadHistoryCursor(safeEvents))
        threadHistoryLoaded(tid)
      } else if (safeEvents.length > 0) {
        reloadHistoryAfterLiveTurn(tid, safeEvents, get().loadTimeline)
      }
      return finalEvents
    } catch (err) {
      if (isCurrentTimelineRequest(request)) {
        set({ error: String(err?.message ?? 'Failed to load transcript timeline.') })
      }
      if (isCurrentTimelineRequest(request) && chat.hasLiveThreadSession?.(tid) !== true) {
        set({ failedTimelineThreadId: tid })
        chat.hydrateFromTimeline([], { threadId: tid })
        chat.setThreadHistoryCursor(tid, null)
      }
      return []
    } finally {
      const loadingTimeline = finishTimelineRequest()
      if (isCurrentTimelineRequest(request)) {
        // The newest load of a thread finished: nothing checks its token any more, so the entry
        // leaves rather than staying for every thread opened in the session.
        latestTimelineRequestByThread.delete(request.key)
        set({ loadingTimeline })
      } else {
        set((state) => (state.loadingTimeline === loadingTimeline ? {} : { loadingTimeline }))
      }
    }
  },
  openProjectPath: async (projectPath) => {
    const project = String(projectPath ?? '').trim()
    if (!project) return null
    const selectionToken = beginWorkspaceSelectionRequest()
    try {
      const opened = await window.addom.workspace.openProject(project, { notifyRenderer: false })
      const projectInfo = opened?.project || null
      const activeThread = opened?.activeThread || null
      if (!projectInfo?.id) return null
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return null
      // The first thread of a new project has run on nothing yet, so it starts like any new thread.
      await get().applyProjectActivation(projectInfo, activeThread, { selectionToken, newThread: Boolean(activeThread?.id) && !activeThread.lastProvider })
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return null
      return opened
    } catch (err) {
      if (isCurrentWorkspaceSelectionRequest(selectionToken)) {
        set({ error: String(err?.message ?? 'Failed to open project.') })
      }
      return null
    }
  },

  // With a target thread, or a new one, the project opens on that thread: its previous thread is
  // never loaded, and the caller does not switch threads again afterwards.
  openProjectById: async (projectId, { targetThreadId = '', createThread = false, route = null } = {}) => {
    const pid = normalizeId(projectId)
    if (!pid) return null
    const selectionToken = beginWorkspaceSelectionRequest()
    try {
      const opened = await window.addom.workspace.setActiveProject(pid, { notifyRenderer: false })
      const projectInfo = opened?.project || null
      let activeThread = opened?.activeThread || null
      if (!projectInfo?.id) return null
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return null
      const targetId = normalizeId(targetThreadId)
      if (targetId && normalizeId(activeThread?.id) !== targetId) {
        // A target that cannot be opened hands back the project without a thread: the caller
        // restores the route it came from.
        const selected = await window.addom.workspace.setActiveThread(pid, targetId, { notifyRenderer: false })
          .catch((err) => ({ error: String(err?.message ?? '') }))
        if (!selected?.thread?.id) {
          set({ error: selected?.error || 'Failed to switch thread.' })
          return { ...opened, activeThread: null, targetFailed: true }
        }
        activeThread = selected.thread
        if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return null
      }
      if (createThread) {
        const created = await createThreadToShow(pid)
        if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return null
        if (!created.thread) {
          set({ error: created.error })
          return { ...opened, activeThread: null, targetFailed: true }
        }
        activeThread = created.thread
      }
      await get().applyProjectActivation(projectInfo, activeThread, { selectionToken, newThread: createThread, route })
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return null
      if (createThread) focusComposerOfNewThread(activeThread.id, () => get().activeThreadId)
      return { ...opened, activeThread }
    } catch (err) {
      if (isCurrentWorkspaceSelectionRequest(selectionToken)) {
        set({ error: String(err?.message ?? 'Failed to activate project.') })
      }
      return null
    }
  },

  syncExternalProjectActivation: async (payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {}
    const projectInfo = source.project && typeof source.project === 'object' ? source.project : null
    const activeThread = source.activeThread && typeof source.activeThread === 'object' ? source.activeThread : null
    if (String(source.action || '').trim() === 'clear-active-project') return get().leaveToProjectEntry()
    if (!projectInfo?.id) return null
    const selectionToken = beginWorkspaceSelectionRequest()
    try {
      return await get().applyProjectActivation(projectInfo, activeThread, { selectionToken })
    } catch (err) {
      if (isCurrentWorkspaceSelectionRequest(selectionToken)) {
        set({ error: String(err?.message ?? 'Failed to synchronize workspace selection.') })
      }
      return null
    }
  },

  createThread: async (title = 'New Thread', { titleSource, route = null } = {}) => {
    const { activeProjectId } = get()
    if (!activeProjectId) return null
    const selectionToken = beginWorkspaceSelectionRequest()
    try {
      const { thread, threads, error } = await createThreadToShow(activeProjectId, { title, titleSource })
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return thread
      if (!thread) {
        set({ error })
        return null
      }
      set({ activeThreadId: thread.id, ...(threads ? { threads, threadsProjectId: activeProjectId } : {}) })
      useAppStore.getState().setActiveThreadId(thread.id)
      applyThreadSessionSelection(thread)
      applyNewThreadRoute(useChatStore.getState(), thread.id, route)
      // Reading the list again drops an older read still under way, which does not have the thread.
      await Promise.all([
        get().loadTimeline(thread.id),
        get().loadProjects({ quiet: true }),
        get().loadThreads(activeProjectId, { quiet: true }),
      ])
      if (isCurrentWorkspaceSelectionRequest(selectionToken)) focusComposerOfNewThread(thread.id, () => get().activeThreadId)
      return thread
    } catch (err) {
      if (isCurrentWorkspaceSelectionRequest(selectionToken)) {
        set({ error: String(err?.message ?? 'Failed to create thread.') })
      }
      return null
    }
  },

  autoTitleThread: async ({ projectId, threadId, prompt } = {}) => {
    const [pid, tid] = [normalizeId(projectId), normalizeId(threadId)]
    const text = String(prompt ?? '').trim()
    if (!pid || !tid) return null
    // The first prompt lists the thread at once, also when it has no text to title it with. So does writing in an automation's chat.
    const isFirstPrompt = (row) => normalizeId(row?.id) === tid && (!row.hasPrompt || row.quietAutomationRun)
    if (normalizeId(get().activeProjectId) === pid && get().threads.some(isFirstPrompt)) {
      set((state) => ({ threads: state.threads.map((row) => (isFirstPrompt(row) ? { ...row, hasPrompt: true, quietAutomationRun: false, lastEventAt: Date.now() } : row)) }))
    }
    if (!text) return null
    try {
      const result = await window.addom.workspace.autoTitleThread(pid, tid, text)
      const thread = result?.thread || null
      if (!result?.updated || !thread || normalizeId(get().activeProjectId) !== pid) return thread
      set((state) => ({
        threads: state.threads.map((row) => (
          normalizeId(row?.id) === tid ? { ...row, ...thread } : row
        )),
      }))
      writeCachedProjectThreads(pid, get().threads)
      return thread
    } catch {
      return null
    }
  },

  // The click shows the thread at once: its timeline loads (or catches up from the thread cache)
  // while the selection is stored, and the sidebar lists refresh afterwards without holding it up.
  setActiveThread: async (threadId) => {
    const tid = normalizeId(threadId)
    const { activeProjectId } = get()
    if (!activeProjectId || !tid) return null
    const selectionToken = beginWorkspaceSelectionRequest()
    const previousThreadId = normalizeId(get().activeThreadId)
    const knownThread = get().threads.find((row) => normalizeId(row?.id) === tid) || { id: tid }
    set({ activeThreadId: tid })
    useAppStore.getState().setActiveThreadId(tid)
    applyThreadSessionSelection(knownThread)
    const timelineLoad = get().loadTimeline(tid)
    const restorePrevious = (error) => {
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return
      set({ activeThreadId: previousThreadId })
      useAppStore.getState().setActiveThreadId(previousThreadId)
      void get().loadTimeline(previousThreadId)
      // After the reload starts, which clears the error it shows.
      set({ error })
    }
    try {
      const result = await window.addom.workspace.setActiveThread(activeProjectId, tid, { notifyRenderer: false })
      const thread = result?.thread || null
      if (!thread?.id) {
        restorePrevious('Failed to switch thread.')
        return null
      }
      if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return thread
      if (thread.lastProvider !== knownThread.lastProvider || thread.lastModel !== knownThread.lastModel) {
        applyThreadSessionSelection(thread)
      }
      // Same-project selection must not flip loadingProjects — the rail treats that as a
      // full-tree skeleton refresh. Quiet refresh still updates project metadata.
      void Promise.all([get().loadProjects({ quiet: true }), get().loadThreads(activeProjectId, { quiet: true })])
      await timelineLoad
      return thread
    } catch (err) {
      restorePrevious(String(err?.message ?? 'Failed to switch thread.'))
      return null
    }
  },

  activateWorkspaceTarget: async ({ projectId, threadId = '', createThread = false, route = null } = {}) => {
    const intent = resolveWorkspaceTargetIntent({
      activeProjectId: get().activeProjectId,
      projectId,
      threadId,
      createThread,
      route,
    })
    if (!intent) return null

    const sourceRoute = captureWorkspaceTargetRoute(get(), useAppStore.getState())
    const sourceChatRoute = captureChatRouteState(useChatStore.getState())
    let project = get().projects.find((row) => normalizeId(row?.id) === intent.projectId) || null
    let thread = null
    let activatedDestination = false
    if (intent.kind === 'project_thread') {
      const opened = await get().openProjectById(intent.projectId, {
        targetThreadId: intent.threadId,
        createThread: intent.createThread,
        route: intent.route,
      })
      if (!opened?.project) return null
      activatedDestination = true
      project = opened.project
      thread = opened.activeThread || null
    }

    if (intent.kind === 'thread') {
      if (intent.createThread) thread = await get().createThread(undefined, { route: intent.route })
      else if (intent.threadId) thread = await get().setActiveThread(intent.threadId)
    }

    if (!thread && activatedDestination) {
      const activationError = get().error || (intent.createThread
        ? 'Failed to create thread.'
        : 'Failed to switch thread.')
      const sourceProjectId = normalizeId(sourceRoute.workspace.activeProjectId)
      const sourceThreadId = normalizeId(sourceRoute.workspace.activeThreadId)
      try {
        if (sourceProjectId) {
          await window.addom.workspace.setActiveProject(sourceProjectId, { notifyRenderer: false })
          if (sourceThreadId) {
            await window.addom.workspace.setActiveThread(sourceProjectId, sourceThreadId, { notifyRenderer: false })
          }
        } else {
          await window.addom.workspace.clearActiveProject({ notifyRenderer: false })
        }
      } catch {
        // Preserve the original target activation error and restore renderer selection below.
      }
      set({ ...sourceRoute.workspace, error: activationError })
      useAppStore.setState(sourceRoute.app)
      useChatStore.getState().restoreChatRoute(sourceChatRoute)
      return null
    }

    return project && thread
      ? { project, thread, created: intent.createThread }
      : null
  },

  openThreadInChat: async (threadId, options = {}) => {
    const thread = await get().setActiveThread(threadId)
    if (thread?.id) {
      useAppStore.getState().setActivePanel('chat')
      const normalizedOptions = normalizeThreadTerminalNavigationOptions(options)
      const terminalOptions = normalizedOptions.terminal
      if (
        terminalOptions.selectedTabId
        || terminalOptions.browserOpen
        || terminalOptions.browserSection
        || terminalOptions.browserSelectionSessionId
      ) {
        useChatStore.getState().setTerminalDockState?.({
          ...(terminalOptions.selectedTabId ? { selectedTabId: terminalOptions.selectedTabId } : {}),
          ...(terminalOptions.browserOpen ? { browserOpen: true } : {}),
          ...(terminalOptions.browserSection ? { browserSection: terminalOptions.browserSection } : {}),
          ...(terminalOptions.browserSelectionSessionId
            ? { browserSelectionSessionId: terminalOptions.browserSelectionSessionId }
            : {}),
        }, { threadId: thread.id })
        // The thread is shown by now, so its panel opens the terminal.
        useAppStore.getState().openChatCompanionTerminal?.(thread.id)
      }
      if (terminalOptions.activeSessionId) {
        useTerminalStore.getState().setActiveSessionId?.(terminalOptions.activeSessionId)
      }
      if (terminalOptions.archivedSessionId) {
        await useTerminalStore.getState().selectArchivedSession?.(terminalOptions.archivedSessionId)
      }
      if (terminalOptions.focusMode === 'compact') {
        await useTerminalStore.getState().focusChatDock?.({ threadId: thread.id })
      } else if (terminalOptions.focusMode === 'browser') {
        useTerminalStore.getState().requestViewportFocus?.('chat_terminal_expanded')
      }
    }
    return thread
  },

  renameThread: async ({ projectId, threadId, title, reportError = true, throwOnError = false } = {}) => {
    const [pid, tid] = [normalizeId(projectId), normalizeId(threadId)]
    const cleanTitle = String(title ?? '').trim()
    if (!pid || !tid || !cleanTitle) return null
    try {
      const result = await window.addom.workspace.renameThread(pid, tid, cleanTitle)
      const thread = result?.thread || null
      if (!thread) return null
      if (normalizeId(get().activeProjectId) === pid) {
        set((state) => ({
          threads: state.threads.map((row) => (
            normalizeId(row?.id) === tid ? { ...row, ...thread } : row
          )),
        }))
        writeCachedProjectThreads(pid, get().threads)
      }
      return thread
    } catch (err) { const error = err instanceof Error ? err : new Error(String(err || 'Failed to rename thread.')); if (reportError) set({ error: error.message }); if (throwOnError) throw error; return null }
  },
  renameCurrentThread: async (title) => {
    const { activeProjectId: pid, activeThreadId: tid } = get()
    const thread = await get().renameThread({ projectId: pid, threadId: tid, title })
    if (!thread) return null
    await get().loadProjects()
    if (normalizeId(get().activeProjectId) === pid) await get().loadThreads(pid)
    return thread
  },

  exportCurrentThread: async (options = {}) => {
    const tid = normalizeId(get().activeThreadId)
    if (!tid) throw new Error('No active thread selected.')
    return window.addom.workspace.exportThread(tid, options || {})
  },

  importThreadPayload: async (payload = {}, options = {}) => {
    const pid = normalizeId(get().activeProjectId)
    if (!pid) throw new Error('No active project selected.')
    const selectionToken = beginWorkspaceSelectionRequest()
    const result = await window.addom.workspace.importThread(pid, payload || {}, options)
    const threadId = normalizeId(result?.thread?.id)
    if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return result
    if (threadId) {
      set({ activeThreadId: threadId })
      useAppStore.getState().setActiveThreadId(threadId)
      applyThreadSessionSelection(result?.thread || null)
    }
    await get().loadProjects()
    if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return result
    await get().loadThreads(pid)
    if (!isCurrentWorkspaceSelectionRequest(selectionToken)) return result
    await get().loadTimeline(threadId)
    return result
  },

  deleteThread: async ({ projectId, threadId, stopActive = false, reportError = true, throwOnError = false } = {}) => {
    const [pid, tid] = [normalizeId(projectId), normalizeId(threadId)]
    if (!pid || !tid) return { ok: false }
    let result
    try {
      result = await window.addom.workspace.deleteThread(tid, { stopActive })
    } catch (err) { const error = err instanceof Error ? err : new Error(String(err || 'Failed to delete thread.')); if (reportError) set({ error: error.message }); if (throwOnError) throw error; return { ok: false } }
    if (!result?.ok) { const error = new Error(String(result?.error || 'Failed to delete thread.')); if (reportError) set({ error: error.message }); if (throwOnError) throw error; return result || { ok: false } }
    const resultProjectId = normalizeId(result?.projectId)
    if (resultProjectId && resultProjectId !== pid) { const error = new Error('Deleted thread did not belong to the requested project.'); if (reportError) set({ error: error.message }); if (throwOnError) throw error; return { ok: false } }
    const nextThreadId = result?.activeThread?.id || null
    clearDeletedThreadRendererState(tid, { successorThreadId: nextThreadId, timelineRequestIndex: latestTimelineRequestByThread })
    if (normalizeId(get().activeProjectId) !== pid || normalizeId(get().activeThreadId) !== tid) {
      useAppStore.getState().forgetChatCompanionThread(tid)
      return result
    }
    set({ activeThreadId: nextThreadId })
    // Leaving the deleted thread parks its views; they are dropped right after.
    useAppStore.getState().setActiveThreadId(nextThreadId)
    useAppStore.getState().forgetChatCompanionThread(tid)
    applyThreadSessionSelection(result?.activeThread || null)
    await get().loadThreads(pid)
    if (normalizeId(get().activeProjectId) !== pid || normalizeId(get().activeThreadId) !== normalizeId(nextThreadId)) return result
    await get().loadTimeline(nextThreadId)
    if (normalizeId(get().activeProjectId) !== pid || normalizeId(get().activeThreadId) !== normalizeId(nextThreadId)) return result
    await get().loadProjects()
    return result
  },
  deleteCurrentThread: async ({ stopActive = false, reportError = true } = {}) => get().deleteThread({ projectId: get().activeProjectId, threadId: get().activeThreadId, stopActive, reportError }),
  leaveToProjectEntry: () => {
    beginWorkspaceSelectionRequest()
    clearCachedProjectThreads()
    set({
      activeProjectId: null,
      activeThreadId: null,
      threads: [],
      threadsProjectId: null,
      restoreWorkspaceViewMode: 'project-entry',
    })
    const app = useAppStore.getState()
    app.setActiveWorkspaceTarget({ projectId: null, projectFolder: null, threadId: null, workspaceViewMode: 'project-entry' })
    app.setActivePanel('chat')
    const chat = useChatStore.getState()
    chat.restoreChatRoute({ activeThreadId: '' })
    chat.hydrateFromTimeline([], { threadId: '' })
    useTerminalStore.getState().resetState?.()
    return { project: null, activeThread: null }
  },
  bootstrap: async () => {
    if (get().initialized) return
    await get().loadProjects()
    const state = get()
    const app = useAppStore.getState()
    const requestedViewMode = normalizeWorkspaceViewMode(state.restoreWorkspaceViewMode)
    const projectRows = Array.isArray(state.projects) ? state.projects : []
    const restoreProjectId = normalizeId(state.activeProjectId) || normalizeId(state.preferredProjectId)
    const preferredProjectId = normalizeId(state.preferredProjectId)
    const restoredProject = restoreProjectId
      ? projectRows.find((project) => normalizeId(project?.id) === restoreProjectId) || null
      : null
    const validPreferredProjectId = preferredProjectId
      && projectRows.some((project) => normalizeId(project?.id) === preferredProjectId)
      ? preferredProjectId
      : null

    if (requestedViewMode === 'workspace' && restoredProject?.id) {
      await window.addom.workspace.setActiveProject(restoredProject.id, { notifyRenderer: false })
      const threads = await get().loadThreads(restoredProject.id)
      const persistedThreadId = normalizeId(state.activeThreadId)
      const projectThreadId = normalizeId(restoredProject.activeThreadId)
      const resolvedThread = (
        (persistedThreadId && threads.find((thread) => normalizeId(thread?.id) === persistedThreadId))
        || (projectThreadId && threads.find((thread) => normalizeId(thread?.id) === projectThreadId))
        || threads.find((thread) => !thread?.quietAutomationRun)
        || null
      )
      const resolvedThreadId = normalizeId(resolvedThread?.id)

      set({
        activeProjectId: restoredProject.id,
        activeThreadId: resolvedThreadId,
        preferredProjectId: restoredProject.id,
        restoreWorkspaceViewMode: 'workspace',
        error: '',
      })
      app.setActiveWorkspaceTarget({
        projectId: restoredProject.id,
        projectFolder: restoredProject.path || null,
        threadId: resolvedThreadId,
        workspaceViewMode: 'workspace',
      })
      applyThreadSessionSelection(resolvedThread)
      await get().loadTimeline(resolvedThreadId)
      set({ initialized: true })
      return
    }

    set({
      activeProjectId: null,
      activeThreadId: null,
      preferredProjectId: validPreferredProjectId,
      restoreWorkspaceViewMode: 'project-entry',
      threads: [],
      threadsProjectId: null,
      initialized: true,
    })
    app.setActiveWorkspaceTarget({ projectId: null, projectFolder: null, threadId: null, workspaceViewMode: 'project-entry' })
  },
}), {
  name: WORKSPACE_STORAGE_KEY,
  storage: createCoalescedPersistStorage(),
  partialize: (state) => ({
    activeProjectId: state.activeProjectId,
    activeThreadId: state.activeThreadId,
    preferredProjectId: state.preferredProjectId,
    projectEntryArchivedAtById: state.projectEntryArchivedAtById,
    projectEntryRestoredAtById: state.projectEntryRestoredAtById,
    restoreWorkspaceViewMode: normalizeWorkspaceViewMode(state.restoreWorkspaceViewMode),
    // A fold made by a browser drag ends with the browser, so a restart shows the list again.
    workspaceRailOpen: state.workspaceRailOpen || state.workspaceRailFoldedWidth > 0,
    workspaceRailWidth: clampWorkspaceRailWidth(state.workspaceRailWidth),
  }),
  merge: (persisted, current) => {
    const p = persisted && typeof persisted === 'object' ? persisted : {}
    return {
      ...current,
      activeProjectId: normalizeId(p.activeProjectId),
      activeThreadId: normalizeId(p.activeThreadId),
      preferredProjectId: normalizeId(p.preferredProjectId),
      projectEntryArchivedAtById: normalizeProjectArchiveOverrides(p.projectEntryArchivedAtById),
      projectEntryRestoredAtById: normalizeProjectRestorePriorities(p.projectEntryRestoredAtById),
      restoreWorkspaceViewMode: normalizeWorkspaceViewMode(p.restoreWorkspaceViewMode),
      workspaceRailOpen: p.workspaceRailOpen === false ? false : true,
      workspaceRailWidth: clampWorkspaceRailWidth(p.workspaceRailWidth),
    }
  },
}))

export default useWorkspaceStore
