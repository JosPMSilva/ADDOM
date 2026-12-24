import { createRequire } from 'node:module'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import {
  deleteTerminalSessionArchive,
  getTerminalSessionArchiveBySessionId,
  listTerminalSessionArchives,
} from '../terminal/terminal-session-archive-store.mjs'

const requireForRuntime = createRequire(import.meta.url)

function asTrimmedString(value = '') {
  return String(value || '').trim()
}

function createArchiveError(code = 'terminal_archive_failed', message = code) {
  const error = new Error(asTrimmedString(message) || code)
  error.code = asTrimmedString(code) || 'terminal_archive_failed'
  return error
}

function createIpcErrorPayload(error, fallback = 'terminal_archive_failed') {
  return {
    ok: false,
    error: asTrimmedString(error?.code) || fallback,
    message: asTrimmedString(error?.message || error || fallback),
  }
}

function resolveProjectFolder(payload = {}) {
  return asTrimmedString(payload.projectFolder || payload.projectRoot || '')
}

function ensureArchiveVisible(sessionId = '', projectFolder = '') {
  const archive = getTerminalSessionArchiveBySessionId(sessionId)
  if (!archive) {
    throw createArchiveError(
      'terminal_archive_not_found',
      `Archived terminal session "${asTrimmedString(sessionId)}" was not found.`,
    )
  }
  const normalizedProjectFolder = asTrimmedString(projectFolder)
  if (normalizedProjectFolder && archive.project !== normalizedProjectFolder) {
    throw createArchiveError(
      'terminal_archive_not_found',
      `Archived terminal session "${asTrimmedString(sessionId)}" was not found in this project.`,
    )
  }
  return archive
}

export function registerTerminalSessionArchiveHandlers({
  ipcMainImpl = requireForRuntime('electron').ipcMain,
} = {}) {
  handleVersioned(ipcMainImpl, 'terminal:archive:list', async (_event, payload = {}) => {
    try {
      return {
        ok: true,
        archives: listTerminalSessionArchives(resolveProjectFolder(payload), {
          threadId: asTrimmedString(payload.threadId),
          limit: payload.limit,
          includeOutputTail: payload.includeOutputTail !== false,
        }),
        serverTime: Date.now(),
      }
    } catch (error) {
      return createIpcErrorPayload(error)
    }
  })

  handleVersioned(ipcMainImpl, 'terminal:archive:get', async (_event, payload = {}) => {
    try {
      return {
        ok: true,
        archive: ensureArchiveVisible(payload.sessionId, resolveProjectFolder(payload)),
      }
    } catch (error) {
      return createIpcErrorPayload(error)
    }
  })

  handleVersioned(ipcMainImpl, 'terminal:archive:delete', async (_event, payload = {}) => {
    try {
      const existing = ensureArchiveVisible(payload.sessionId, resolveProjectFolder(payload))
      return {
        ok: true,
        sessionId: existing.sessionId,
        deletedArchive: deleteTerminalSessionArchive(existing.sessionId),
      }
    } catch (error) {
      return createIpcErrorPayload(error)
    }
  })
}
