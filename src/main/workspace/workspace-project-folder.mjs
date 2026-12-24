import fs from 'node:fs'
import path from 'node:path'
import { getDb } from '../memory/db.mjs'
import {
  getProjectByIdInternal,
  mapProjectRow,
  normalizeProjectPath,
  projectNameFromPath,
} from './workspace-store-utils.mjs'
import { relocatePlanStorage } from '../chat/managed-plan-relocate.mjs'
import { relocateToolResultSpillover } from '../tools/tool-result-spillover.mjs'
import { relocateBackgroundJobs } from '../tools/command-tools-background.mjs'

// A slow network drive must not read as a missing folder, or hold up the projects list.
const FOLDER_CHECK_TIMEOUT_MS = 2000
const GONE_CODES = new Set(['ENOENT', 'ENOTDIR'])

// Every stored copy of a project's path. A folder that moved keeps its history and agent work.
const PROJECT_PATH_COLUMNS = [
  ['artifacts', 'project'],
  ['terminal_session_archive', 'project'],
  ['terminal_session_archive', 'cwd'],
  ['agent_workspaces', 'source_root'],
  ['agent_workspaces', 'project_view_root'],
]

// Windows paths match whatever their letter case.
function pathKey(value) {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

function samePath(left, right) {
  return pathKey(left) === pathKey(right)
}

// A drive root already ends in its separator.
function withTrailingSeparator(folder) {
  return folder.endsWith(path.sep) ? folder : `${folder}${path.sep}`
}

function isInsideFolder(value, folder) {
  return pathKey(withTrailingSeparator(value)).startsWith(pathKey(withTrailingSeparator(folder)))
}

// The stored path's new spelling, or null when it is not under the moved folder
// or belongs to a separate project nested inside it.
function relocatedPath(value, previous, target, nestedFolders) {
  if (typeof value !== 'string' || !value) return null
  if (samePath(value, previous)) return target
  if (!isInsideFolder(value, previous)) return null
  if (nestedFolders.some((nested) => isInsideFolder(value, nested))) return null
  return `${withTrailingSeparator(target)}${value.slice(withTrailingSeparator(previous).length)}`
}

// SQLite compares text byte for byte, so the path rule runs in JS for every stored copy.
const RELOCATE_FUNCTION = 'addom_relocated_path'
const dbsWithRelocate = new WeakSet()
function ensureRelocateFunction(db) {
  if (dbsWithRelocate.has(db)) return
  db.function(RELOCATE_FUNCTION, { deterministic: true, varargs: true }, (value, previous, target, ...nested) => (
    relocatedPath(value, previous, target, nested)
  ))
  dbsWithRelocate.add(db)
}

/** True only when the path is known to be gone or not a folder; an unreadable or slow path is not. */
export async function isProjectFolderMissing(projectPath, { timeoutMs = FOLDER_CHECK_TIMEOUT_MS } = {}) {
  let timer = null
  const timedOut = new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs) })
  const checked = fs.promises.stat(projectPath).then(
    (stat) => !stat.isDirectory(),
    (error) => GONE_CODES.has(error?.code),
  )
  try {
    return await Promise.race([checked, timedOut])
  } finally {
    clearTimeout(timer)
  }
}

export async function listMissingProjectIds() {
  const rows = getDb().prepare('SELECT id, path FROM workspace_projects').all()
  const checks = await Promise.all(rows.map(async (row) => (await isProjectFolderMissing(row.path) ? row.id : '')))
  return checks.filter(Boolean)
}

/** Points a project at the folder it now lives in, in one transaction. */
export function relocateProject(projectId, nextPath) {
  const db = getDb()
  const id = String(projectId ?? '').trim()
  const target = normalizeProjectPath(nextPath)
  const project = getProjectByIdInternal(db, id)
  if (!project) return { ok: false, error: 'project_not_found' }
  let isFolder = false
  try { isFolder = fs.statSync(target).isDirectory() } catch { isFolder = false }
  if (!isFolder) return { ok: false, error: 'not_a_folder' }
  const others = db.prepare('SELECT path FROM workspace_projects WHERE id != ?').all(id)
  if (others.some((row) => samePath(row.path, target))) return { ok: false, error: 'folder_in_use' }

  const previous = project.path
  // A separate project inside this folder stays where it is, with its own rows.
  const nestedFolders = others
    .map((row) => row.path)
    .filter((nested) => !samePath(nested, previous) && isInsideFolder(nested, previous))
  const args = [previous, target, ...nestedFolders]
  const placeholders = args.map(() => '?').join(', ')
  ensureRelocateFunction(db)
  const tx = db.transaction(() => {
    // Some of these tables are created the first time their feature runs.
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all())
    for (const [table, column] of PROJECT_PATH_COLUMNS) {
      if (!tables.has(table)) continue
      const relocated = `${RELOCATE_FUNCTION}(${column}, ${placeholders})`
      // A working folder inside the project keeps its place under the new root.
      db.prepare(`UPDATE ${table} SET ${column} = ${relocated} WHERE ${relocated} IS NOT NULL`).run(...args, ...args)
    }
    db.prepare('UPDATE workspace_projects SET path = ?, name = ? WHERE id = ?')
      .run(target, projectNameFromPath(target), id)
    return mapProjectRow(getProjectByIdInternal(db, id))
  })
  const relocated = tx()
  // Plans, task lists, notes, spilled tool results and background jobs are stored under the project's path; they
  // follow it. The project has moved either way, so a failure here is reported, not undone.
  // Each part moves on its own, so one that fails does not keep the other behind.
  const failures = []
  try {
    failures.push(...relocatePlanStorage(previous, target).failed.map((name) => `plan folder ${name}`))
  } catch (error) {
    failures.push(`plans: ${error?.message || error}`)
  }
  try {
    relocateToolResultSpillover(previous, target)
  } catch (error) {
    failures.push(`tool results: ${error?.message || error}`)
  }
  try {
    relocateBackgroundJobs(previous, target)
  } catch (error) {
    failures.push(`background jobs: ${error?.message || error}`)
  }
  const stateMoveError = failures.join('; ')
  if (stateMoveError) console.error('[workspace] project state did not follow the moved folder:', stateMoveError)
  return { ok: true, project: relocated, previousPath: previous, ...(stateMoveError ? { stateMoveError } : {}) }
}
