import fs from 'node:fs'
import path from 'node:path'
import { fileToolError } from './file-tool-errors.mjs'

function assertNoNullBytes(input = '') {
  if (String(input ?? '').includes('\0')) {
    throw fileToolError('invalid_path', 'Path contains null bytes. Access denied.')
  }
}

function normalizeAbsolutePath(input = '') {
  assertNoNullBytes(input)
  return path.resolve(String(input ?? ''))
}

function normalizeForComparison(input = '') {
  const resolved = normalizeAbsolutePath(input)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function isWithinRoot(rootPath, candidatePath) {
  const rel = path.relative(rootPath, candidatePath)
  if (!rel) return true
  return !rel.startsWith('..') && !path.isAbsolute(rel)
}

function realpathIfExists(targetPath) {
  try {
    if (typeof fs.realpathSync.native === 'function') {
      return fs.realpathSync.native(targetPath)
    }
    return fs.realpathSync(targetPath)
  } catch (error) {
    const code = String(error?.code || '')
    if (code === 'ENOENT' || code === 'ENOTDIR') return ''
    throw error
  }
}

export function resolveRealPathFromNearestExistingAncestor(targetPath) {
  const requestedAbs = normalizeAbsolutePath(targetPath)
  let current = requestedAbs

  while (true) {
    const realCurrent = realpathIfExists(current)
    if (realCurrent) {
      const suffix = path.relative(current, requestedAbs)
      return suffix ? path.resolve(realCurrent, suffix) : realCurrent
    }
    const parent = path.dirname(current)
    if (parent === current) return requestedAbs
    current = parent
  }
}

// Expand Windows short names one component at a time, retaining every written
// junction prefix instead of replacing it with its destination.
export function resolvePathSpelling(targetPath) {
  const absolute = normalizeAbsolutePath(targetPath)
  if (process.platform !== 'win32') return absolute
  const root = path.parse(absolute).root
  const segments = absolute.slice(root.length).split(path.sep).filter(Boolean)
  let current = root
  for (let index = 0; index < segments.length; index += 1) {
    const candidate = path.join(current, segments[index])
    let stat
    try { stat = fs.lstatSync(candidate, { bigint: true }) } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error?.code)) throw error
      return path.join(current, ...segments.slice(index))
    }
    if (stat.isSymbolicLink()) {
      let name = segments[index]
      // A selected junction can itself have an 8.3 alias. Compare the link's own
      // file identity in its parent, never its destination, to recover its long name.
      if (name.includes('~') && stat.ino !== 0n) {
        for (const entry of fs.readdirSync(current)) {
          let entryStat
          try { entryStat = fs.lstatSync(path.join(current, entry), { bigint: true }) } catch (error) {
            if (['ENOENT', 'ENOTDIR'].includes(error?.code)) continue
            throw error
          }
          if (entryStat.dev === stat.dev && entryStat.ino === stat.ino) { name = entry; break }
        }
      }
      current = path.join(current, name)
    } else {
      // Only take this component's name: its canonical parent may traverse a link.
      current = path.join(current, path.basename(realpathIfExists(candidate) || candidate))
    }
  }
  return current
}

export function classifyPathAccess(projectRoot, filePath) {
  const logicalRoot = normalizeAbsolutePath(projectRoot)
  assertNoNullBytes(filePath)
  const abs = path.resolve(logicalRoot, String(filePath ?? ''))
  const realRoot = realpathIfExists(logicalRoot) || logicalRoot
  const realTarget = resolveRealPathFromNearestExistingAncestor(abs)
  const withinRealRoot = isWithinRoot(realRoot, realTarget)
  // The root's own link is selected explicitly. Other links must not widen the written scope.
  let withinLogicalRoot = isWithinRoot(logicalRoot, abs) || isWithinRoot(realRoot, abs)
  if (!withinLogicalRoot && process.platform === 'win32') {
    const writtenTarget = resolvePathSpelling(abs)
    withinLogicalRoot = isWithinRoot(resolvePathSpelling(logicalRoot), writtenTarget) || isWithinRoot(realRoot, writtenTarget)
  }

  return {
    projectRoot: logicalRoot,
    requestedPath: String(filePath ?? ''),
    absolutePath: abs,
    realProjectRoot: realRoot,
    realTargetPath: realTarget,
    withinLogicalRoot,
    withinRealRoot,
    escapesProjectRoot: !withinLogicalRoot,
    escapesProjectRootViaSymlink: withinLogicalRoot && !withinRealRoot,
  }
}

/**
 * Resolve a user-supplied path relative to projectRoot and verify
 * it doesn't escape the project folder.
 */
export function safePath(projectRoot, filePath, options = {}) {
  const access = classifyPathAccess(projectRoot, filePath)
  if (options?.allowOutsideProjectRoot === true) return access.absolutePath
  if (!access.withinLogicalRoot) {
    throw fileToolError('invalid_path', `Path "${filePath}" escapes the project root. Access denied.`)
  }
  if (!access.withinRealRoot) {
    throw fileToolError('symlink_refused', `Path "${filePath}" resolves outside the project root via symlink. Access denied.`)
  }
  return access.absolutePath
}

export function sameProjectRoot(a, b) {
  const left = realpathIfExists(a) || normalizeAbsolutePath(a)
  const right = realpathIfExists(b) || normalizeAbsolutePath(b)
  return normalizeForComparison(left) === normalizeForComparison(right)
}
