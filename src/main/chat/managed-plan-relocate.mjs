import fs from 'node:fs'
import path from 'node:path'
import { resolveManagedPlanStorageRoot } from './managed-plan-storage-paths.mjs'
import { planProjectFolderPrefix } from './plan-runtime-state.mjs'
import { renameWithRetry } from '../tools/rename-with-retry.mjs'

// A project moved to another folder keeps its plans, task lists and notes: their folders are named
// by the project path, so each thread's folder takes the new path's name. A folder already there is
// left as it is. A folder that cannot move is named in `failed`; the others still move.
export function relocatePlanStorage(previousRoot = '', nextRoot = '', { userDataPath = '' } = {}) {
  const result = { moved: 0, failed: [] }
  if (!String(previousRoot || '').trim() || !String(nextRoot || '').trim()) return result
  const from = planProjectFolderPrefix(previousRoot)
  const to = planProjectFolderPrefix(nextRoot)
  if (from === to) return result
  const rootPath = resolveManagedPlanStorageRoot(userDataPath)
  let names = []
  try { names = fs.readdirSync(rootPath) } catch { return result }
  for (const name of names.filter((entry) => entry.startsWith(from))) {
    const target = path.join(rootPath, to + name.slice(from.length))
    if (fs.existsSync(target)) continue
    try {
      renameWithRetry(path.join(rootPath, name), target)
      result.moved += 1
    } catch (error) {
      result.failed.push(`${name}: ${error?.code || error?.message || error}`)
    }
  }
  return result
}
