import {
  asTrimmedString,
  findArchivedSessionBySessionId,
  getTerminalApi,
  normalizeExpandedArchiveSessionIds,
  normalizeTerminalArchiveSession,
  removeArchivedSession,
  removeBooleanMapEntry,
  replaceArchivedSessions,
  upsertArchivedSession,
  upsertBooleanMapEntry,
} from './terminal-store-shared.js'

export function createTerminalArchiveActions({ set, get }) {
  return {
    refreshArchivedSessions: async ({
      projectFolder = '',
      threadId = '',
      preserveSelection = true,
    } = {}) => {
      const terminalApi = getTerminalApi()
      if (!terminalApi?.listArchivedSessions) {
        set({
          archivedSessionsPending: false,
          archivedSessions: [],
          activeArchivedSessionId: '',
          expandedArchivedSessionIds: [],
        })
        return []
      }

      const resolvedProjectFolder = asTrimmedString(projectFolder || get().hydratedProjectFolder)
      if (!resolvedProjectFolder) {
        set({
          archivedSessionsPending: false,
          archivedSessions: [],
          activeArchivedSessionId: '',
          expandedArchivedSessionIds: [],
        })
        return []
      }

      set({ archivedSessionsPending: true })
      try {
        const result = await terminalApi.listArchivedSessions({
          projectFolder: resolvedProjectFolder,
          threadId: asTrimmedString(threadId),
        })
        if (!result?.ok) {
          throw new Error(asTrimmedString(result?.message || result?.error || 'terminal_archive_list_failed'))
        }
        const archivedSessions = replaceArchivedSessions(result.archives)
        set((state) => {
          const activeArchivedSessionId = preserveSelection
            && archivedSessions.some((entry) => entry.sessionId === state.activeArchivedSessionId)
            ? state.activeArchivedSessionId
            : ''
          const expandedArchivedSessionIds = normalizeExpandedArchiveSessionIds(state.expandedArchivedSessionIds)
            .filter((sessionId) => archivedSessions.some((entry) => entry.sessionId === sessionId))
          return {
            archivedSessionsPending: false,
            archivedSessions,
            activeArchivedSessionId,
            expandedArchivedSessionIds,
            actionError: state.actionError,
          }
        })
        return archivedSessions
      } catch (error) {
        set({
          archivedSessionsPending: false,
          actionError: asTrimmedString(error?.message || error || 'Failed to load archived terminal sessions.'),
        })
        return []
      }
    },

    selectArchivedSession: async (sessionId = '') => {
      const normalizedSessionId = asTrimmedString(sessionId)
      if (!normalizedSessionId) {
        set({ activeArchivedSessionId: '' })
        return null
      }
      const terminalApi = getTerminalApi()
      const existingArchive = findArchivedSessionBySessionId({
        archivedSessions: get().archivedSessions,
        sessionId: normalizedSessionId,
      })
      if (existingArchive && !terminalApi?.getArchivedSession) {
        set((state) => ({
          archivedSessions: upsertArchivedSession(state.archivedSessions, existingArchive),
          activeArchivedSessionId: existingArchive.sessionId,
          actionError: '',
        }))
        return existingArchive
      }
      if (!terminalApi?.getArchivedSession) {
        set({ actionError: 'Archived terminal session detail is unavailable.' })
        return null
      }

      set({ archivedSessionsPending: true, actionError: '' })
      try {
        const result = await terminalApi.getArchivedSession(normalizedSessionId, {
          projectFolder: get().hydratedProjectFolder,
        })
        if (!result?.ok) {
          throw new Error(asTrimmedString(result?.message || result?.error || 'terminal_archive_get_failed'))
        }
        const archive = normalizeTerminalArchiveSession(result.archive)
        set((state) => ({
          archivedSessionsPending: false,
          archivedSessions: upsertArchivedSession(state.archivedSessions, archive),
          activeArchivedSessionId: archive.sessionId,
          actionError: '',
        }))
        return archive
      } catch (error) {
        set({
          archivedSessionsPending: false,
          actionError: asTrimmedString(error?.message || error || 'Failed to load archived terminal session.'),
        })
        return null
      }
    },

    deleteArchivedSession: async (sessionId = '') => {
      const normalizedSessionId = asTrimmedString(sessionId)
      if (!normalizedSessionId) return false
      const terminalApi = getTerminalApi()
      if (!terminalApi?.deleteArchivedSession) return false
      set((state) => ({
        archiveDeletePendingBySessionId: upsertBooleanMapEntry(
          state.archiveDeletePendingBySessionId,
          normalizedSessionId,
          true,
        ),
      }))
      try {
        const result = await terminalApi.deleteArchivedSession(normalizedSessionId, {
          projectFolder: get().hydratedProjectFolder,
        })
        if (!result?.ok) {
          throw new Error(asTrimmedString(result?.message || result?.error || 'terminal_archive_delete_failed'))
        }
        set((state) => ({
          archivedSessions: removeArchivedSession(state.archivedSessions, normalizedSessionId),
          activeArchivedSessionId: state.activeArchivedSessionId === normalizedSessionId
            ? ''
            : state.activeArchivedSessionId,
          expandedArchivedSessionIds: normalizeExpandedArchiveSessionIds(state.expandedArchivedSessionIds)
            .filter((entry) => entry !== normalizedSessionId),
          archiveDeletePendingBySessionId: removeBooleanMapEntry(
            state.archiveDeletePendingBySessionId,
            normalizedSessionId,
          ),
          actionError: '',
        }))
        return true
      } catch (error) {
        set((state) => ({
          archiveDeletePendingBySessionId: removeBooleanMapEntry(
            state.archiveDeletePendingBySessionId,
            normalizedSessionId,
          ),
          actionError: asTrimmedString(error?.message || error || 'Failed to delete archived terminal session.'),
        }))
        return false
      }
    },
  }
}
