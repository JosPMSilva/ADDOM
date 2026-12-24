import fs from 'node:fs/promises'
import { safePath } from './path-guards.mjs'

const MAX_RESTORE_SNAPSHOT_BYTES = 2 * 1024 * 1024

/**
 * Text a Git restore is about to replace, so the turn's file changes can record the restore as a
 * revision. Returns '' for a proven missing file, null for oversized, unreadable or out-of-project paths; the restore itself
 * still decides whether the path is allowed.
 */
export async function readFileBeforeGitRestore(projectRoot, filePath) {
  try {
    const absPath = safePath(projectRoot, String(filePath || '').trim())
    const stat = await fs.stat(absPath)
    if (!stat.isFile() || stat.size > MAX_RESTORE_SNAPSHOT_BYTES) return null
    return await fs.readFile(absPath, 'utf8')
  } catch (error) {
    return error?.code === 'ENOENT' ? '' : null
  }
}
