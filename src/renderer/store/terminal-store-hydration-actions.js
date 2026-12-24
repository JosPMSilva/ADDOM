import useAppStore from './useAppStore.js'
import useChatStore from './useChatStore.js'
import {
  asTrimmedString,
  connectionPromiseBySessionId,
  DEFAULT_MODEL_SESSION_ACTIVITY,
  DEFAULT_RUNTIME_HEALTH,
  disconnectAllSessionSubscriptions,
  disconnectSessionSubscription,
  filterOutputStateByVisibleSessions,
  getHydrateSequence,
  getTerminalApi,
  incrementHydrateSequence,
  isSessionVisibleForProject,
  lastRequestedResizeBySessionId,
  normalizeExpandedArchiveSessionIds,
  normalizeRuntimeHealth,
  normalizeTerminalSession,
  replaceArchivedSessions,
  resetTerminalConnectionState,
  selectNextActiveSessionId,
  subscriptionCleanupBySessionId,
} from './terminal-store-shared.js'
import {
  cacheTerminalRuntimeHealth,
  getPrimedTerminalProjectFolder,
  readCachedTerminalRuntimeHealth,
  readTerminalProjectSnapshot,
  saveTerminalProjectSnapshot,
  setPrimedTerminalProjectFolder,
} from './terminal-project-cache.mjs'

// After a renderer reload each thread's terminal state is back to its default (nothing selected,
// no panel view) while its shells still run in the main process, so nothing offered them again.
// Show them: the shown thread's panel opens its terminal, another thread gets it when shown. A
// terminal the user closed keeps its selected tab and stays closed.
function restoreLiveThreadDocks(sessions = []) {
  const chatStore = useChatStore.getState?.()
  if (typeof chatStore?.setTerminalDockState !== 'function') return
  const sessionsByThreadId = new Map()
  for (const session of sessions) {
    const threadId = asTrimmedString(session?.threadId)
    if (threadId) sessionsByThreadId.set(threadId, [...(sessionsByThreadId.get(threadId) || []), session])
  }
  for (const [threadId, threadSessions] of sessionsByThreadId) {
    const dock = chatStore.getThreadState?.(threadId)?.terminalDock
    if (dock && (asTrimmedString(dock.selectedTabId) || dock.browserOpen === true)) continue
    const sessionId = selectNextActiveSessionId(threadSessions, '')
    if (!sessionId) continue
    chatStore.setTerminalDockState({ selectedTabId: sessionId }, { threadId })
    useAppStore.getState?.().openChatCompanionTerminal?.(threadId)
  }
}

// Until Terminal is shown or a shell runs, the runtime probe (which spawns a shell) waits.
export const DEFERRED_RUNTIME_HEALTH = Object.freeze({ status: 'deferred', reason: 'terminal_not_opened' })

export function createTerminalHydrationActions({ set, get }) {
  let latestHydration = null
  // Once Terminal needs the probe, a later hydration (another project or permission) runs it too
  // instead of deferring it again; nothing would ask a second time.
  let runtimeProbeRequested = false

  const loadPanel = async ({ projectFolder = '', permissionMode = '' } = {}) => {
    const normalizedProjectFolder = asTrimmedString(projectFolder)
    const normalizedPermissionMode = asTrimmedString(permissionMode)
    const terminalApi = getTerminalApi()
    const currentHydrateId = incrementHydrateSequence()
    const currentState = get()
    const alreadyPrimed = Boolean(normalizedProjectFolder) && getPrimedTerminalProjectFolder() === normalizedProjectFolder
    setPrimedTerminalProjectFolder('')

    const sameProjectFolder = currentState.hydratedProjectFolder === normalizedProjectFolder
    const shouldPreserveVisibleState = alreadyPrimed || (
      sameProjectFolder && currentState.hydratedPermissionMode === normalizedPermissionMode
    )

    // Snapshot the outgoing project before replacing state so returning to it paints on frame 1.
    if (
      !alreadyPrimed
      && currentState.hydratedProjectFolder
      && currentState.hydratedProjectFolder !== normalizedProjectFolder
      && !currentState.sessionsPending
    ) {
      saveTerminalProjectSnapshot(currentState.hydratedProjectFolder, currentState)
    }

    if (!terminalApi) {
      resetTerminalConnectionState()
      await disconnectAllSessionSubscriptions()
      set({
        runtimeHealth: normalizeRuntimeHealth({
          status: 'failed',
          reason: 'renderer_api_unavailable',
          error: 'Terminal preload API is unavailable.',
        }),
        runtimeHealthPending: false,
        sessionsPending: false,
        archivedSessionsPending: false,
        sessions: [],
        archivedSessions: [],
        activeSessionId: '',
        activeArchivedSessionId: '',
        expandedArchivedSessionIds: [],
        rawOutputBySessionId: {},
        hydratedPermissionMode: normalizedPermissionMode,
        hydratedProjectFolder: normalizedProjectFolder,
        primedForReconcile: false,
      })
      return
    }

    const cachedRuntimeHealth = readCachedTerminalRuntimeHealth(terminalApi)
    const cachedSnapshot = shouldPreserveVisibleState ? null : readTerminalProjectSnapshot(normalizedProjectFolder)
    // Switching projects immediately disposes live event batchers (synchronously inside cleanup)
    // while IPC unsubscribe finishes in parallel, never blocking cached frame-1 paint.
    const disconnectPromise = sameProjectFolder && !alreadyPrimed
      ? Promise.resolve()
      : (() => {
          resetTerminalConnectionState()
          return disconnectAllSessionSubscriptions()
        })()

    if (cachedSnapshot) {
      set({
        ...(cachedRuntimeHealth ? { runtimeHealth: cachedRuntimeHealth } : {}),
        runtimeHealthPending: !cachedRuntimeHealth,
        sessionsPending: false,
        archivedSessionsPending: false,
        actionError: '',
        hydratedPermissionMode: normalizedPermissionMode,
        hydratedProjectFolder: normalizedProjectFolder,
        primedForReconcile: false,
        sessions: cachedSnapshot.sessions,
        archivedSessions: cachedSnapshot.archivedSessions,
        activeSessionId: cachedSnapshot.activeSessionId,
        activeArchivedSessionId: cachedSnapshot.activeArchivedSessionId,
        expandedArchivedSessionIds: cachedSnapshot.expandedArchivedSessionIds,
        rawOutputBySessionId: cachedSnapshot.rawOutputBySessionId,
      })
    } else {
      set({
        ...(cachedRuntimeHealth ? { runtimeHealth: cachedRuntimeHealth } : {}),
        runtimeHealthPending: !cachedRuntimeHealth,
        sessionsPending: !alreadyPrimed,
        archivedSessionsPending: !alreadyPrimed,
        actionError: '',
        hydratedPermissionMode: normalizedPermissionMode,
        hydratedProjectFolder: normalizedProjectFolder,
        primedForReconcile: false,
        ...(shouldPreserveVisibleState
          ? {}
          : {
              sessions: [],
              archivedSessions: [],
              activeSessionId: '',
              activeArchivedSessionId: '',
              expandedArchivedSessionIds: [],
              rawOutputBySessionId: {},
            }),
      })
    }

    // Deferred only when runtime health is not yet known and no shell runs; a failed list takes
    // the full path, which reports the error. Reuse a non-empty list so we never list twice.
    let prefetchedList = null
    if (!runtimeProbeRequested && !cachedRuntimeHealth && typeof terminalApi.listSessions === 'function') {
      const listed = await Promise.resolve().then(() => terminalApi.listSessions({ projectFolder: normalizedProjectFolder })).catch(() => null)
      if (currentHydrateId !== getHydrateSequence()) return
      if (listed?.ok !== false && Array.isArray(listed?.sessions)) {
        if (listed.sessions.length === 0) {
          const archiveResult = terminalApi.listArchivedSessions
            ? await terminalApi.listArchivedSessions({ projectFolder: normalizedProjectFolder }).catch(() => null)
            : null
          if (currentHydrateId !== getHydrateSequence()) return
          const archivedSessions = Array.isArray(archiveResult?.archives) ? replaceArchivedSessions(archiveResult.archives) : []
          set((state) => ({
            runtimeHealth: DEFERRED_RUNTIME_HEALTH,
            runtimeHealthPending: false,
            sessionsPending: false,
            archivedSessionsPending: false,
            sessions: [],
            archivedSessions,
            activeSessionId: '',
            activeArchivedSessionId: archivedSessions.some((entry) => entry.sessionId === state.activeArchivedSessionId)
              ? state.activeArchivedSessionId
              : '',
            rawOutputBySessionId: {},
            modelSessionActivity: DEFAULT_MODEL_SESSION_ACTIVITY,
          }))
          saveTerminalProjectSnapshot(normalizedProjectFolder, get())
          await disconnectPromise
          return { connections: Promise.resolve([]) }
        }
        prefetchedList = listed
      }
    }

    let runtimeHealth = cachedRuntimeHealth || DEFAULT_RUNTIME_HEALTH
    let runtimeHealthError = ''
    if (!cachedRuntimeHealth) {
      try {
        runtimeHealth = normalizeRuntimeHealth(await terminalApi.getRuntimeHealth())
      } catch (error) {
        runtimeHealthError = asTrimmedString(error?.message || error || 'Failed to probe terminal runtime.')
        runtimeHealth = normalizeRuntimeHealth({
          status: 'failed',
          reason: 'chat_terminal_hydration_failed',
          error: runtimeHealthError,
        })
      }
    }

    if (currentHydrateId !== getHydrateSequence()) return
    cacheTerminalRuntimeHealth(terminalApi, runtimeHealth)

    try {
      const archiveResultPromise = terminalApi.listArchivedSessions
        ? terminalApi.listArchivedSessions({
            projectFolder: normalizedProjectFolder,
          })
        : Promise.resolve({ ok: true, archives: [] })

      if (runtimeHealth.status !== 'supported') {
        const archiveResult = await archiveResultPromise
        if (currentHydrateId !== getHydrateSequence()) return
        const archivedSessions = Array.isArray(archiveResult?.archives)
          ? replaceArchivedSessions(archiveResult.archives)
          : []
        set((state) => ({
          runtimeHealth,
          runtimeHealthPending: false,
          sessionsPending: false,
          archivedSessionsPending: false,
          sessions: [],
          archivedSessions,
          activeSessionId: '',
          activeArchivedSessionId: archivedSessions.some((entry) => entry.sessionId === state.activeArchivedSessionId)
            ? state.activeArchivedSessionId
            : '',
          expandedArchivedSessionIds: normalizeExpandedArchiveSessionIds(state.expandedArchivedSessionIds)
            .filter((sessionId) => archivedSessions.some((entry) => entry.sessionId === sessionId)),
          rawOutputBySessionId: {},
          modelSessionActivity: DEFAULT_MODEL_SESSION_ACTIVITY,
          actionError: runtimeHealthError,
        }))
        await disconnectPromise
        return
      }

      const [listResult, archiveResult] = await Promise.all([
        prefetchedList
          ? Promise.resolve(prefetchedList)
          : terminalApi.listSessions({
              projectFolder: normalizedProjectFolder,
            }),
        archiveResultPromise,
      ])
      if (currentHydrateId !== getHydrateSequence()) return
      if (listResult?.ok === false || !Array.isArray(listResult?.sessions)) {
        throw new Error(asTrimmedString(listResult?.message || listResult?.error || 'Failed to load chat terminal.'))
      }
      const comparisonPlatform = runtimeHealth.platform
      const visibleSessions = Array.isArray(listResult?.sessions)
        ? listResult.sessions
          .map((session) => normalizeTerminalSession(session))
          .filter((session) => session.id && isSessionVisibleForProject(session, normalizedProjectFolder, comparisonPlatform))
        : []
      const archivedSessions = Array.isArray(archiveResult?.archives)
        ? replaceArchivedSessions(archiveResult.archives)
        : []
      const activeSessionId = selectNextActiveSessionId(visibleSessions, get().activeSessionId)
      const rawOutputBySessionId = filterOutputStateByVisibleSessions(
        get().rawOutputBySessionId,
        visibleSessions,
      )

      set((state) => ({
        runtimeHealth,
        runtimeHealthPending: false,
        sessionsPending: false,
        archivedSessionsPending: false,
        sessions: visibleSessions,
        archivedSessions,
        activeSessionId,
        activeArchivedSessionId: archivedSessions.some((entry) => entry.sessionId === state.activeArchivedSessionId)
          ? state.activeArchivedSessionId
          : '',
        expandedArchivedSessionIds: normalizeExpandedArchiveSessionIds(state.expandedArchivedSessionIds)
          .filter((sessionId) => archivedSessions.some((entry) => entry.sessionId === sessionId)),
        rawOutputBySessionId,
        modelSessionActivity: visibleSessions.some((session) => session.id === state.modelSessionActivity?.sessionId)
          ? state.modelSessionActivity
          : DEFAULT_MODEL_SESSION_ACTIVITY,
        actionError: runtimeHealthError,
      }))
      saveTerminalProjectSnapshot(normalizedProjectFolder, get())

      await disconnectPromise
      const visibleIds = new Set(visibleSessions.map((session) => session.id))
      const staleIds = Array.from(subscriptionCleanupBySessionId.keys()).filter((id) => !visibleIds.has(id))
      if (staleIds.length > 0) {
        await Promise.allSettled(staleIds.map((id) => disconnectSessionSubscription(id)))
      }
      if (currentHydrateId !== getHydrateSequence()) return

      restoreLiveThreadDocks(visibleSessions)
      // Session identity is ready now; restoring output must not block reuse of the shell.
      return { connections: Promise.allSettled(visibleSessions.map((session) => get().ensureSessionConnected(session.id))) }
    } catch (error) {
      if (currentHydrateId !== getHydrateSequence()) return
      set({
        runtimeHealth,
        runtimeHealthPending: false,
        sessionsPending: false,
        archivedSessionsPending: false,
        sessions: [],
        archivedSessions: [],
        activeSessionId: '',
        activeArchivedSessionId: '',
        expandedArchivedSessionIds: [],
        rawOutputBySessionId: {},
        modelSessionActivity: DEFAULT_MODEL_SESSION_ACTIVITY,
        actionError: asTrimmedString(error?.message || error || 'Failed to load chat terminal.'),
      })
      await disconnectPromise
    }
  }

  return {
    // Synchronously hydrates a returning project's cached shells before React commits a switch,
    // keeping hydratedProjectFolder aligned for immediate attach while flagging reconciliation.
    primeCachedProject: (projectFolder = '') => {
      const normalizedProjectFolder = asTrimmedString(projectFolder)
      if (!normalizedProjectFolder) return false
      const currentState = get()
      if (currentState.hydratedProjectFolder === normalizedProjectFolder && !currentState.primedForReconcile) return false
      if (currentState.hydratedProjectFolder && currentState.hydratedProjectFolder !== normalizedProjectFolder && !currentState.sessionsPending) {
        saveTerminalProjectSnapshot(currentState.hydratedProjectFolder, currentState)
      }
      const terminalApi = getTerminalApi()
      const cachedRuntimeHealth = readCachedTerminalRuntimeHealth(terminalApi)
      const cachedSnapshot = readTerminalProjectSnapshot(normalizedProjectFolder)
      if (!cachedSnapshot) return false
      resetTerminalConnectionState()
      void disconnectAllSessionSubscriptions()
      setPrimedTerminalProjectFolder(normalizedProjectFolder)
      set({
        ...(cachedRuntimeHealth ? { runtimeHealth: cachedRuntimeHealth } : {}),
        runtimeHealthPending: !cachedRuntimeHealth,
        sessionsPending: false,
        archivedSessionsPending: false,
        actionError: '',
        hydratedProjectFolder: normalizedProjectFolder,
        primedForReconcile: true,
        sessions: cachedSnapshot.sessions,
        archivedSessions: cachedSnapshot.archivedSessions,
        activeSessionId: cachedSnapshot.activeSessionId,
        activeArchivedSessionId: cachedSnapshot.activeArchivedSessionId,
        expandedArchivedSessionIds: cachedSnapshot.expandedArchivedSessionIds,
        rawOutputBySessionId: cachedSnapshot.rawOutputBySessionId,
      })
      return true
    },

    hydratePanel: (options = {}) => {
      latestHydration?.supersede()
      let supersede
      const superseded = new Promise((resolve) => { supersede = resolve })
      const hydration = { supersede, superseded, ready: loadPanel(options) }
      latestHydration = hydration
      return hydration.ready.then((result) => result?.connections)
    },

    // Runs the deferred probe for the hydrated project before a shell starts or Terminal shows.
    ensureRuntimeProbed: async () => {
      if ((await get().whenPanelHydrated()) === false) return false
      if (asTrimmedString(get().runtimeHealth?.status).toLowerCase() !== DEFERRED_RUNTIME_HEALTH.status) return true
      const { hydratedProjectFolder: projectFolder, hydratedPermissionMode: permissionMode } = get()
      runtimeProbeRequested = true
      await get().hydratePanel({ projectFolder, permissionMode })
      return get().whenPanelHydrated()
    },

    whenPanelHydrated: async () => {
      let hydration
      let result
      do {
        hydration = latestHydration
        if (!hydration) return true
        result = await Promise.race([hydration.ready, hydration.superseded]).catch(() => null)
      } while (hydration !== latestHydration)
      return Boolean(result)
    },

    disposeSubscriptions: async () => {
      latestHydration?.supersede()
      incrementHydrateSequence()
      connectionPromiseBySessionId.clear()
      lastRequestedResizeBySessionId.clear()
      await disconnectAllSessionSubscriptions()
    },
  }
}
