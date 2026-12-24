// A name such as "Amazon.es" reads like a file but is often a site, and an answer can name a
// file that was never created. A link to a file the project does not have promises a file that
// will not open, so a project file reference stays a link only when the project has it.
const PRESENT_TTL_MS = 60_000
// A file the agent may be about to create is checked again soon.
const ABSENT_TTL_MS = 10_000
const INDEX_TTL_MS = 10_000
const MAX_ENTRIES = 500
const MAX_INDEX_PROJECTS = 24

// Folders the project file finder does not walk (main/ipc-handlers/file-project-browser.mjs); a
// reference inside one cannot be checked, so it keeps its link.
export const UNSEARCHED_FOLDERS = Object.freeze([
  'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', '.nuxt', 'out', 'target',
  '.git', '.cache', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache', 'coverage',
])
const UNSEARCHED = new Set(UNSEARCHED_FOLDERS)

const UNKNOWN = Object.freeze({ present: true, paths: Object.freeze([]) })
const ABSENT = Object.freeze({ present: false, paths: Object.freeze([]) })

const cache = new Map()
const projectIndexCache = new Map()

function normalizePath(filePath = '') {
  return String(filePath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

function basename(filePath = '') {
  return normalizePath(filePath).split('/').pop() || ''
}

// A bare name matches a file of that name anywhere in the project; a path matches only itself.
function matchesReference(candidate, wanted) {
  return wanted.includes('/') ? normalizePath(candidate) === wanted : basename(candidate) === wanted
}

// Where the reference leads: the file at the path as written, else every file of that bare name.
function matchingPaths(candidates, wanted) {
  const paths = candidates.map((candidate) => String(candidate).replace(/\\/g, '/'))
  const exact = paths.find((candidate) => normalizePath(candidate) === wanted)
  return exact ? [exact] : paths
}

function readSharedProjectIndex(project, finder, now) {
  const existing = projectIndexCache.get(project)
  if (existing && existing.expiresAt > now()) return existing.promise
  const promise = Promise.resolve()
    .then(() => finder(project, ''))
    .then((result) => {
      if (!result?.ok) return { ok: false, truncated: false, byPath: null, byName: null }
      const byPath = new Map()
      const byName = new Map()
      for (const candidate of result.files || []) {
        const normalized = normalizePath(candidate)
        if (!normalized) continue
        byPath.set(normalized, [candidate])
        const base = normalized.split('/').pop()
        if (base) byName.set(base, [...(byName.get(base) || []), candidate])
      }
      return { ok: true, truncated: result.truncated === true, byPath, byName }
    })
    .catch(() => ({ ok: false, truncated: false, byPath: null, byName: null }))
  if (projectIndexCache.size >= MAX_INDEX_PROJECTS) {
    projectIndexCache.delete(projectIndexCache.keys().next().value)
  }
  projectIndexCache.set(project, { promise, expiresAt: now() + INDEX_TTL_MS })
  return promise
}

// `present` is true when the project has the file (case-insensitive), and also when it cannot tell:
// no finder, an error, or a listing cut short. Only a complete listing without it hides the link.
// `paths` are the project files the reference can mean; empty when it cannot tell.
export function findProjectFileMatches(project = '', filePath = '', options = {}) {
  const hasCustomFinder = Object.prototype.hasOwnProperty.call(options, 'findProjectFiles')
  const findProjectFiles = hasCustomFinder
    ? options.findProjectFiles
    : globalThis.window?.addom?.file?.findProjectFiles
  const now = options.now || Date.now
  const useSharedIndex = options.sharedIndex ?? !hasCustomFinder

  const wanted = normalizePath(filePath)
  if (!project || !wanted || wanted.endsWith('/') || typeof findProjectFiles !== 'function') return Promise.resolve(UNKNOWN)
  if (wanted.split('/').slice(0, -1).some((folder) => UNSEARCHED.has(folder))) return Promise.resolve(UNKNOWN)
  const key = `${project}\n${wanted}`
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now()) return cached.promise

  const queryDirect = () => Promise.resolve()
    .then(() => findProjectFiles(project, wanted))
    .then((result) => {
      if (!result?.ok) return UNKNOWN
      const found = (result.files || []).filter((candidate) => matchesReference(candidate, wanted))
      if (found.length) return { present: true, paths: matchingPaths(found, wanted) }
      return result.truncated === true ? UNKNOWN : ABSENT
    })
    .catch(() => UNKNOWN)

  const promise = useSharedIndex
    ? readSharedProjectIndex(project, findProjectFiles, now).then((index) => {
        if (!index?.ok) return UNKNOWN
        const found = wanted.includes('/') ? index.byPath.get(wanted) : index.byName.get(wanted)
        if (found) return { present: true, paths: matchingPaths(found, wanted) }
        if (!index.truncated) return ABSENT
        return queryDirect()
      })
    : queryDirect()

  const entry = { promise, expiresAt: now() + PRESENT_TTL_MS }
  promise.then(({ present }) => {
    if (!present) entry.expiresAt = now() + ABSENT_TTL_MS
  })
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value)
  cache.set(key, entry)
  return promise
}

export function projectHasFile(project = '', filePath = '', options = {}) {
  return findProjectFileMatches(project, filePath, options).then(({ present }) => present)
}

export function clearProjectFilePresence() {
  cache.clear()
  projectIndexCache.clear()
}
