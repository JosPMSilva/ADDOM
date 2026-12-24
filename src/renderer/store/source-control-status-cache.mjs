// Bounded per-project status cache for SourceControlStore so switching projects shows
// the returning repository's file list on frame 1 while live git status reconciles quietly.

const SOURCE_CONTROL_CACHE_LIMIT = 8
const cacheByFolder = new Map()
const inFlightPrimeByFolder = new Map()

// The Git operation in progress (merge, rebase, cherry-pick, revert), as main reads it.
export const NO_GIT_OPERATION = Object.freeze({ kind: 'none' })

export function normalizeGitOperation(operation) {
  return operation && typeof operation === 'object' && operation.kind ? operation : NO_GIT_OPERATION
}

function normalizeFolder(projectFolder = '') {
  return String(projectFolder || '').trim()
}

export function normalizeStatusSnapshot(result = {}, emptyTotals = {}) {
  const entries = Array.isArray(result.entries) ? result.entries : []
  const totals = result.totals && typeof result.totals === 'object' ? result.totals : { ...emptyTotals }
  return {
    status: String(result.status || 'ok'),
    commitIdentity: result.commitIdentity || null,
    repoRoot: String(result.repoRoot || ''),
    branch: String(result.branch || ''),
    detached: result.detached === true,
    operation: normalizeGitOperation(result.operation),
    entries,
    totals,
  }
}

export function buildCachedStatusState(projectFolder = '', snapshot = {}, emptyTotals = {}) {
  return {
    projectFolder,
    status: String(snapshot.status || 'ok'),
    commitIdentity: snapshot.commitIdentity || null,
    repoRoot: String(snapshot.repoRoot || ''),
    branch: String(snapshot.branch || ''),
    detached: snapshot.detached === true,
    operation: normalizeGitOperation(snapshot.operation),
    entries: Array.isArray(snapshot.entries) ? snapshot.entries : [],
    totals: snapshot.totals && typeof snapshot.totals === 'object' ? snapshot.totals : { ...emptyTotals },
    loading: false,
    error: '',
  }
}

export function buildStatusErrorState(state, projectFolder = '', projectChanged = false, error = '', emptyTotals = {}) {
  return {
    projectFolder,
    status: 'error',
    commitIdentity: null,
    repoRoot: '',
    branch: '',
    detached: false,
    operation: NO_GIT_OPERATION,
    entries: [],
    totals: { ...emptyTotals },
    loading: false,
    error,
    indexActionPending: projectChanged ? '' : state.indexActionPending,
    indexActionError: projectChanged ? '' : state.indexActionError,
  }
}

export function canHydratePrimedStatus(state, projectFolder = '', activeProjectFolder = '') {
  if (!state || state.loading) return false
  if (!state.projectFolder && state.status === 'idle') return true
  return Boolean(activeProjectFolder)
    && activeProjectFolder === projectFolder
    && state.projectFolder !== projectFolder
}

export function getInFlightPrime(projectFolder = '') {
  const key = normalizeFolder(projectFolder)
  return key ? (inFlightPrimeByFolder.get(key) || null) : null
}

export function setInFlightPrime(projectFolder = '', promise = null) {
  const key = normalizeFolder(projectFolder)
  if (!key) return null
  if (!promise) {
    inFlightPrimeByFolder.delete(key)
    return null
  }
  inFlightPrimeByFolder.set(key, promise)
  Promise.resolve(promise).finally(() => {
    if (inFlightPrimeByFolder.get(key) === promise) inFlightPrimeByFolder.delete(key)
  })
  return promise
}

export function startInFlightPrime(projectFolder = '', invoke) {
  const key = normalizeFolder(projectFolder)
  if (!key || typeof invoke !== 'function') return null
  let promise
  try {
    promise = Promise.resolve(invoke())
  } catch (error) {
    promise = Promise.reject(error)
  }
  return setInFlightPrime(key, promise)
}

export function takeInFlightPrime(projectFolder = '') {
  const key = normalizeFolder(projectFolder)
  if (!key || !inFlightPrimeByFolder.has(key)) return null
  const promise = inFlightPrimeByFolder.get(key)
  inFlightPrimeByFolder.delete(key)
  return promise
}

export function readSourceControlCache(projectFolder = '') {
  const key = normalizeFolder(projectFolder)
  if (!key || !cacheByFolder.has(key)) return null
  const entry = cacheByFolder.get(key)
  cacheByFolder.delete(key)
  cacheByFolder.set(key, entry)
  return entry
}

export function writeSourceControlCache(projectFolder = '', snapshot = null) {
  const key = normalizeFolder(projectFolder)
  if (!key || !snapshot || typeof snapshot !== 'object') return
  cacheByFolder.delete(key)
  cacheByFolder.set(key, normalizeStatusSnapshot(snapshot))
  while (cacheByFolder.size > SOURCE_CONTROL_CACHE_LIMIT) {
    cacheByFolder.delete(cacheByFolder.keys().next().value)
  }
}

export function deleteSourceControlCache(projectFolder = '') {
  const key = normalizeFolder(projectFolder)
  if (key) {
    cacheByFolder.delete(key)
    inFlightPrimeByFolder.delete(key)
  }
}

export function clearSourceControlCache() {
  cacheByFolder.clear()
  inFlightPrimeByFolder.clear()
}
