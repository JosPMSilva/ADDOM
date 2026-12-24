import fs from 'node:fs'
import path from 'node:path'
import { isKnownBinaryFileName } from '../../common/editor/file-languages.mjs'
import { isFileSaveTempName } from '../../common/file-save-temp.mjs'

/** Never listed: repository internals the editor must not browse. */
const HIDDEN_DIRS = new Set(['.git'])
/**
 * Dependency, cache, and build-output folders. They stay visible (projects often track
 * files such as build/ assets) but are not expanded until the user opens them.
 */
export const DEFERRED_DIRS = new Set([
  'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', '.nuxt', 'out', 'target',
])
const HIDDEN_FILES = new Set(['.DS_Store', 'Thumbs.db'])

export const MAX_TREE_DEPTH = 12
/** Upper bound on eagerly listed entries; deeper folders load on demand once reached. */
export const MAX_TREE_NODES = 20_000
/** Upper bound on entries listed from one folder, so a single very wide folder stays bounded too. */
export const MAX_DIR_ENTRIES = 2_000
/** Node type for the trailing "more items not shown" marker of a truncated folder. */
export const OMITTED_ENTRIES_NODE_TYPE = 'omitted'

function isTextFile(name = '') {
  return { ext: path.extname(name).toLowerCase() || null, isText: !isKnownBinaryFileName(name) }
}

function deferredDirNode(name, relPath, reason) {
  return { name, path: relPath, type: 'dir', children: [], deferred: true, deferredReason: reason }
}

function omittedEntriesNode(relBase, count) {
  // NUL cannot appear in a file name, so this path never collides with a real entry.
  return { name: '', path: `${relBase}\u0000omitted`, type: OMITTED_ENTRIES_NODE_TYPE, omittedCount: count }
}

async function listLevel(dirAbs, relBase, depth, budget) {
  let entries
  try {
    entries = await fs.promises.readdir(dirAbs, { withFileTypes: true })
  } catch {
    return []
  }

  // Folders first, then files, each alphabetical; a very wide folder keeps only the first entries.
  const visible = entries
    .filter((entry) => !HIDDEN_FILES.has(entry.name) && !isFileSaveTempName(entry.name) && !(entry.isDirectory() && HIDDEN_DIRS.has(entry.name)))
    .sort((a, b) => (Number(b.isDirectory()) - Number(a.isDirectory())) || a.name.localeCompare(b.name))
  const omittedCount = Math.max(0, visible.length - budget.maxDirEntries)

  const dirs = []
  const files = []
  for (const entry of visible.slice(0, budget.maxDirEntries)) {
    const relPath = relBase ? `${relBase}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      budget.count += 1
      if (DEFERRED_DIRS.has(entry.name)) {
        dirs.push(deferredDirNode(entry.name, relPath, 'generated'))
      } else if (depth + 1 >= budget.maxDepth || budget.count >= budget.max) {
        dirs.push(deferredDirNode(entry.name, relPath, 'limit'))
      } else {
        dirs.push({ name: entry.name, path: relPath, type: 'dir', children: [], _abs: path.join(dirAbs, entry.name) })
      }
      continue
    }
    budget.count += 1
    files.push({ name: entry.name, path: relPath, type: 'file', ...isTextFile(entry.name) })
  }

  // A folder's own listed entries are kept; only descent stops when the budget runs out.
  for (const dir of dirs) {
    if (!dir._abs) continue
    const abs = dir._abs
    delete dir._abs
    if (budget.count >= budget.max) {
      Object.assign(dir, { deferred: true, deferredReason: 'limit' })
      continue
    }
    dir.children = await listLevel(abs, dir.path, depth + 1, budget)
  }
  return omittedCount > 0 ? [...dirs, ...files, omittedEntriesNode(relBase, omittedCount)] : [...dirs, ...files]
}

/**
 * Lists a project folder (or one of its subfolders) without blocking the main process.
 * `relDir` is the project-relative folder to list; its entries keep project-relative paths.
 */
export async function listProjectTree(projectRoot, {
  relDir = '',
  levels = MAX_TREE_DEPTH,
  maxNodes = MAX_TREE_NODES,
  maxDirEntries = MAX_DIR_ENTRIES,
} = {}) {
  const normalizedRel = String(relDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const dirAbs = normalizedRel ? path.join(projectRoot, ...normalizedRel.split('/')) : projectRoot
  const maxDepth = Math.max(1, Math.min(Number(levels) || 1, MAX_TREE_DEPTH))
  return listLevel(dirAbs, normalizedRel, 0, { count: 0, max: maxNodes, maxDepth, maxDirEntries })
}
