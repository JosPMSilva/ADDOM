import { mapLatestRevisionRows } from './turn-file-changes-card-helpers.mjs'

// Every turn row with file changes asks for its files' latest revisions. Rows that ask in the
// same tick share one artifacts:getLatestForFiles call per project; answers stay cached until a
// file changes, so rows that mount later (scrolling, a revisit) read the cache without a call.
const PATH_CACHE_LIMIT = 400

const PROJECT_CACHE_LIMIT = 4
const projects = new Map() // folder -> { cache, queued, flush, inflight }; most recent last
const listeners = new Set()
let unsubscribeUpdates = null
let artifactsApi = null

function readArtifactsApi() {
  return typeof window !== 'undefined' ? window.addom?.artifacts || null : null
}

function projectEntry(folder) {
  let entry = projects.get(folder)
  if (entry) projects.delete(folder)
  else entry = { cache: new Map(), queued: new Set(), flush: null, inflight: new Map() }
  projects.set(folder, entry)
  for (const [key, held] of projects) {
    if (projects.size <= PROJECT_CACHE_LIMIT) break
    if (!held.flush && held.inflight.size === 0) projects.delete(key)
  }
  return entry
}

function trimCache(cache) {
  while (cache.size > PATH_CACHE_LIMIT) cache.delete(cache.keys().next().value)
}

function watchUpdates(api) {
  if (unsubscribeUpdates || typeof api?.onUpdated !== 'function') return
  unsubscribeUpdates = api.onUpdated((payload = {}) => {
    const changedPath = String(payload?.filePath || '').trim()
    // A read already on its way may predate the change: drop it too so the next read asks again.
    for (const entry of projects.values()) {
      if (changedPath) {
        entry.cache.delete(changedPath)
        entry.inflight.delete(changedPath)
      } else {
        entry.cache.clear()
        entry.inflight.clear()
      }
    }
    for (const listener of [...listeners]) listener(changedPath)
  })
}

// Paths queued in one tick go out in one call; a path already on its way is not asked again.
function queuePaths(folder, entry, api, paths) {
  for (const filePath of paths) entry.queued.add(filePath)
  if (!entry.flush) {
    entry.flush = Promise.resolve().then(() => {
      const batch = [...entry.queued]
      entry.queued.clear()
      entry.flush = null
      const call = Promise.resolve(api.getLatestForFiles(folder, batch)).then((response) => {
        const byPath = mapLatestRevisionRows(response?.rows)
        for (const filePath of batch) {
          if (entry.inflight.get(filePath) === call) {
            entry.inflight.delete(filePath)
            entry.cache.set(filePath, byPath[filePath] || null)
          }
        }
        trimCache(entry.cache)
      }, (error) => {
        for (const filePath of batch) if (entry.inflight.get(filePath) === call) entry.inflight.delete(filePath)
        throw error
      })
      for (const filePath of batch) entry.inflight.set(filePath, call)
      return call
    })
  }
  return entry.flush
}

/** The latest revision of each path, keyed by path; one batched call per project for what is not cached. */
export async function readLatestRevisions(projectFolder, paths = []) {
  const api = readArtifactsApi()
  const folder = String(projectFolder || '').trim()
  const wanted = Array.from(new Set((Array.isArray(paths) ? paths : []).map((p) => String(p || '').trim()).filter(Boolean)))
  if (!folder || wanted.length === 0 || typeof api?.getLatestForFiles !== 'function') return {}
  if (api !== artifactsApi) {
    resetLatestRevisions()
    artifactsApi = api
  }
  watchUpdates(api)
  const entry = projectEntry(folder)
  const waits = new Set()
  const missing = []
  for (const filePath of wanted) {
    if (entry.cache.has(filePath)) continue
    const pending = entry.inflight.get(filePath)
    if (pending) waits.add(pending)
    else missing.push(filePath)
  }
  if (missing.length > 0) waits.add(queuePaths(folder, entry, api, missing))
  if (waits.size > 0) await Promise.all(waits)
  const result = {}
  for (const filePath of wanted) {
    const row = entry.cache.get(filePath)
    if (row) result[filePath] = row
  }
  return result
}

/** Called with the changed path ('' when unknown) whenever a file revision changes. */
export function subscribeLatestRevisions(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetLatestRevisions() {
  if (typeof unsubscribeUpdates === 'function') unsubscribeUpdates()
  unsubscribeUpdates = null
  artifactsApi = null
  projects.clear()
}
