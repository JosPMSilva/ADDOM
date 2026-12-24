import fs from 'node:fs'
import path from 'node:path'
import { resolveRealPathFromNearestExistingAncestor, resolvePathSpelling } from '../tools/path-guards.mjs'

// Read-only file tools that may open a skill's instructions and the files beside them.
export const SKILL_READ_TOOL_NAMES = Object.freeze(['read_file', 'file_outline', 'grep_file', 'list_directory'])

function realOrResolved(target = '') {
  const resolved = path.resolve(String(target || ''))
  // A file that does not exist yet still resolves through its existing folders, so a root and a
  // target spelled with different forms of the same folder (such as a Windows 8.3 name) compare equal.
  try { return resolveRealPathFromNearestExistingAncestor(resolved) } catch { return resolved }
}

function isWithin(root, target) {
  const relative = path.relative(root, target)
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative))
}

// True only when the target, after resolving links, stays inside one of the roots.
export function isPathWithinSkillReadRoots(absolutePath = '', roots = []) {
  const target = String(absolutePath || '').trim()
  if (!target || !Array.isArray(roots) || roots.length === 0) return false
  const realTarget = realOrResolved(target)
  // The path as written must also be inside, except for its folder spelling (see classifyPathAccess).
  const writtenTarget = resolvePathSpelling(target)
  return roots.some((root) => {
    const value = String(root || '').trim()
    if (!value) return false
    const realRoot = realOrResolved(value)
    return (isWithin(path.resolve(value), path.resolve(target)) || isWithin(realRoot, path.resolve(target))
      || isWithin(resolvePathSpelling(value), writtenTarget) || isWithin(realRoot, writtenTarget)) && isWithin(realRoot, realTarget)
  })
}

// A <name>/SKILL.md that does not exist, right beside an installed skill: the model placed a listed
// skill in the wrong folder. The read can only fail, and its error names the right path, so there is
// nothing to ask the user.
export function isMissingSkillBesideReadRoots(absolutePath = '', roots = []) {
  const target = String(absolutePath || '').trim()
  if (!target || path.basename(target).toLowerCase() !== 'skill.md') return false
  try {
    fs.lstatSync(target)
    return false
  } catch (error) {
    if (error?.code !== 'ENOENT') return false
  }
  const folders = (Array.isArray(roots) ? roots : []).map((root) => String(root || '').trim()).filter(Boolean)
    .map((root) => realOrResolved(path.dirname(root)))
  return folders.includes(path.dirname(path.dirname(realOrResolved(target))))
}
