// Bounded per-project thread-list cache scoped to the active workspace bridge instance.
// Switching back to a visited project populates `threads` and `threadsProjectId` on frame 1
// while live listThreads refreshes quietly in the background.

const WORKSPACE_THREAD_CACHE_LIMIT = 12

let cacheByWorkspaceApi = new WeakMap()

function getWorkspaceApi() {
  if (typeof window === 'undefined') return null
  return window?.addom?.workspace || null
}

function getBucket(api = getWorkspaceApi(), create = false) {
  if (!api || typeof api !== 'object') return null
  let bucket = cacheByWorkspaceApi.get(api)
  if (!bucket && create) {
    bucket = new Map()
    cacheByWorkspaceApi.set(api, bucket)
  }
  return bucket || null
}

export function readCachedProjectThreads(projectId = '') {
  const key = String(projectId || '').trim()
  if (!key) return null
  const bucket = getBucket()
  if (!bucket || !bucket.has(key)) return null
  const list = bucket.get(key)
  bucket.delete(key)
  bucket.set(key, list)
  return list
}

export function writeCachedProjectThreads(projectId = '', threads = []) {
  const key = String(projectId || '').trim()
  if (!key || !Array.isArray(threads)) return
  const bucket = getBucket(getWorkspaceApi(), true)
  if (!bucket) return
  bucket.delete(key)
  bucket.set(key, threads)
  while (bucket.size > WORKSPACE_THREAD_CACHE_LIMIT) {
    bucket.delete(bucket.keys().next().value)
  }
}

export function clearCachedProjectThreads() {
  cacheByWorkspaceApi = new WeakMap()
}
