export const DEFAULT_VISIBLE_PROJECT_THREAD_COUNT = 3
export const MAX_PROJECT_THREAD_SEARCH_CONCURRENCY = 4

function normalizeSearchValue(value) {
  return String(value || '').trim().toLowerCase()
}

// Threads past the cutoff still show when they need attention, so the project's status mark always points at a visible row.
export function resolveVisibleProjectThreads(threads = [], visibleCount, needsAttention = null) {
  const cachedThreads = Array.isArray(threads) ? threads : []
  const count = Number.isFinite(Number(visibleCount))
    ? Math.max(0, Math.floor(Number(visibleCount)))
    : DEFAULT_VISIBLE_PROJECT_THREAD_COUNT
  const total = cachedThreads.length
  const visible = typeof needsAttention === 'function'
    ? cachedThreads.filter((thread, index) => index < count || needsAttention(thread))
    : cachedThreads.slice(0, Math.min(count, total))
  return { visible, total, remaining: Math.max(0, total - visible.length) }
}

// A project's unused thread holds the composer's draft; it is listed once it is named or a prompt is sent.
export function isUnusedThread(thread) {
  return thread?.titleSource === 'default' && thread.hasPrompt !== true
}

export function resolveProjectThreadLoadState(rows, error, cachedRows = []) {
  if (error) {
    return {
      status: 'failed',
      threads: Array.isArray(cachedRows) ? cachedRows : [],
      error: String(error?.message || error || 'Failed to load threads.'),
    }
  }
  const used = (Array.isArray(rows) ? rows : []).filter((thread) => !isUnusedThread(thread))
  const threads = used.filter((thread) => thread.quietAutomationRun !== true)
  // Chats of automations that ask nothing are not in the list, but a search finds them.
  const quietThreads = used.filter((thread) => thread.quietAutomationRun === true)
  return {
    status: threads.length > 0 ? 'loaded' : 'empty',
    threads,
    ...(quietThreads.length > 0 ? { quietThreads } : {}),
    error: '',
  }
}

export function resolveArchiveDisclosure(archiveExpanded, query = '') {
  return Boolean(archiveExpanded || String(query || '').trim())
}

export function resolveArchiveDisclosureToggle(archiveExpanded, query = '') {
  return String(query || '').trim() ? Boolean(archiveExpanded) : !archiveExpanded
}

// `textMatches` maps a thread id to the excerpt of a message that contains the query. Name matches come first.
export function filterWorkspaceProjectTree(projects = [], threadStateByProject = {}, query = '', textMatches = {}) {
  const needle = normalizeSearchValue(query)
  if (!needle) {
    return projects.map((project) => ({ project, matchingThreads: [] }))
  }

  return projects.flatMap((project) => {
    const projectHaystack = [
      project?.name,
      project?.path,
      project?.lastProvider,
      project?.lastModel,
    ].map(normalizeSearchValue).join(' ')
    const state = threadStateByProject?.[project?.id]
    const threads = [...(state?.threads || []), ...(state?.quietThreads || [])]
    const nameMatches = (thread) => normalizeSearchValue(thread?.title).includes(needle)
    const matchingThreads = [
      ...threads.filter(nameMatches),
      ...threads.filter((thread) => !nameMatches(thread) && textMatches[thread?.id]),
    ]
    return projectHaystack.includes(needle) || matchingThreads.length > 0
      ? [{ project, matchingThreads }]
      : []
  })
}

export async function runBoundedProjectThreadLoads(
  projectIds = [],
  loadProjectThreads,
  concurrency = MAX_PROJECT_THREAD_SEARCH_CONCURRENCY,
) {
  const ids = Array.isArray(projectIds) ? projectIds : []
  const workerCount = Math.min(
    ids.length,
    Math.max(1, Math.floor(Number(concurrency) || MAX_PROJECT_THREAD_SEARCH_CONCURRENCY)),
  )
  const results = new Array(ids.length)
  let nextIndex = 0

  const worker = async () => {
    while (nextIndex < ids.length) {
      const index = nextIndex
      nextIndex += 1
      try {
        results[index] = { status: 'fulfilled', value: await loadProjectThreads(ids[index]) }
      } catch (reason) {
        results[index] = { status: 'rejected', reason }
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return results
}

function pathSegments(value) {
  return String(value || '').replace(/[\\]/g, '/').split('/').map((part) => part.trim()).filter(Boolean)
}

/**
 * Projects whose names collide in the list ("app" in two places) get the name of their parent
 * folder so the rows can be told apart; unique names get nothing. Returns a map of project id to
 * suffix. If the parent folder names collide as well, more of the path is added until they differ.
 */
export function resolveProjectNameSuffixes(projects = []) {
  const groups = new Map()
  for (const project of Array.isArray(projects) ? projects : []) {
    const name = String(project?.name || '').trim()
    if (!name || !project?.id) continue
    const key = name.toLowerCase()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(project)
  }
  const suffixes = new Map()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const parents = group.map((project) => pathSegments(project.path).slice(0, -1))
    const longest = Math.max(...parents.map((segments) => segments.length), 1)
    let depth = 1
    const suffixAt = (segments, at) => segments.slice(-at).join('/')
    while (depth < Math.min(longest, 4)
      && new Set(parents.map((segments) => suffixAt(segments, depth).toLowerCase())).size < group.length) depth += 1
    group.forEach((project, index) => {
      const suffix = suffixAt(parents[index], depth)
      if (suffix) suffixes.set(project.id, suffix)
    })
  }
  return suffixes
}

// Sidebar state keeps its identity when a refreshed list says nothing new: a new Set or object
// re-renders the tree and, for the open projects, queues their thread lists again.
export function keepSameIdSet(current, next) {
  if (current instanceof Set && current.size === next.size && [...next].every((id) => current.has(id))) return current
  return next
}

export function pruneRecordToIds(current, validIds) {
  const keys = Object.keys(current || {})
  if (keys.every((id) => validIds.has(id))) return current
  return Object.fromEntries(keys.filter((id) => validIds.has(id)).map((id) => [id, current[id]]))
}

function shallowEqualRow(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]))
}

export function sameThreadLoadState(a, b) {
  if (a === b) return true
  if (!a || !b || a.status !== b.status || a.error !== b.error) return false
  const rowsA = [...(a.threads || []), ...(a.quietThreads || [])]
  const rowsB = [...(b.threads || []), ...(b.quietThreads || [])]
  return rowsA.length === rowsB.length && rowsA.every((row, index) => shallowEqualRow(row, rowsB[index]))
}
