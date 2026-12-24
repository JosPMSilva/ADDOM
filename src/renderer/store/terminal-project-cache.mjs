// Bounded per-project snapshot and runtime-health cache for the terminal store.
// Switching between projects paints the returning project's shells and scrollback on frame 1
// while live reconciliation and incremental attach (sinceSequence) run in the background.

const TERMINAL_PROJECT_CACHE_LIMIT = 8

let runtimeHealthByApi = new WeakMap()
const snapshotsByFolder = new Map()
let primedProjectFolder = ''

function normalizeFolderKey(projectFolder = '') {
  return String(projectFolder || '').trim()
}

export function readCachedTerminalRuntimeHealth(terminalApi) {
  if (!terminalApi || typeof terminalApi !== 'object') return null
  return runtimeHealthByApi.get(terminalApi) || null
}

export function cacheTerminalRuntimeHealth(terminalApi, runtimeHealth) {
  if (!terminalApi || typeof terminalApi !== 'object') return
  if (runtimeHealth?.status !== 'supported') return
  runtimeHealthByApi.set(terminalApi, runtimeHealth)
}

export function saveTerminalProjectSnapshot(projectFolder = '', state = null) {
  const key = normalizeFolderKey(projectFolder)
  if (!key || !state || typeof state !== 'object') return
  const snapshot = {
    sessions: Array.isArray(state.sessions) ? state.sessions : [],
    archivedSessions: Array.isArray(state.archivedSessions) ? state.archivedSessions : [],
    activeSessionId: String(state.activeSessionId || ''),
    activeArchivedSessionId: String(state.activeArchivedSessionId || ''),
    expandedArchivedSessionIds: Array.isArray(state.expandedArchivedSessionIds) ? state.expandedArchivedSessionIds : [],
    rawOutputBySessionId: state.rawOutputBySessionId && typeof state.rawOutputBySessionId === 'object'
      ? { ...state.rawOutputBySessionId }
      : {},
  }
  snapshotsByFolder.delete(key)
  snapshotsByFolder.set(key, snapshot)
  while (snapshotsByFolder.size > TERMINAL_PROJECT_CACHE_LIMIT) {
    const oldestKey = snapshotsByFolder.keys().next().value
    snapshotsByFolder.delete(oldestKey)
  }
}

export function readTerminalProjectSnapshot(projectFolder = '') {
  const key = normalizeFolderKey(projectFolder)
  if (!key || !snapshotsByFolder.has(key)) return null
  const snapshot = snapshotsByFolder.get(key)
  // Touch LRU order.
  snapshotsByFolder.delete(key)
  snapshotsByFolder.set(key, snapshot)
  return snapshot
}

export function getPrimedTerminalProjectFolder() {
  return primedProjectFolder
}

export function setPrimedTerminalProjectFolder(projectFolder = '') {
  primedProjectFolder = normalizeFolderKey(projectFolder)
}

export function clearTerminalProjectCache() {
  runtimeHealthByApi = new WeakMap()
  snapshotsByFolder.clear()
  primedProjectFolder = ''
}
