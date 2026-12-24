import fs from 'node:fs'
import path from 'node:path'
import { resolveRealPathFromNearestExistingAncestor } from './path-guards.mjs'

const within = (root, target) => {
  const relative = path.relative(root, target)
  return !relative || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

// Include linked worktrees and separate gitdirs without executing Git or trusting
// a model-provided path. Both the written spelling and its resolved target count.
export function isGitMetadataPath(projectRoot, access) {
  const targets = [access.absolutePath, access.realTargetPath].filter(Boolean)
  if (targets.some(target => target.split(/[\\/]/).some(segment => segment.toLowerCase() === '.git'))) return true
  let current = path.resolve(projectRoot)
  while (true) {
    const entry = path.join(current, '.git')
    try {
      const stat = fs.statSync(entry)
      if (stat.isDirectory()) {
        const gitdir = resolveRealPathFromNearestExistingAncestor(entry)
        if (targets.some(target => within(gitdir, target))) return true
      }
      if (stat.isFile() && stat.size < 16_384) {
        const pointer = fs.readFileSync(entry, 'utf8').match(/^gitdir:\s*([^\r\n]+)\s*$/i)
        if (pointer) {
          const gitdir = resolveRealPathFromNearestExistingAncestor(path.resolve(current, pointer[1].trim()))
          const roots = [gitdir]
          const commonFile = path.join(gitdir, 'commondir')
          if (fs.existsSync(commonFile) && fs.statSync(commonFile).size < 16_384) {
            const common = fs.readFileSync(commonFile, 'utf8').trim()
            if (common) roots.push(resolveRealPathFromNearestExistingAncestor(path.resolve(gitdir, common)))
          }
          if (roots.some(root => targets.some(target => within(root, target)))) return true
        }
      }
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error?.code)) throw error
    }
    const parent = path.dirname(current)
    if (parent === current) return false
    current = parent
  }
}
