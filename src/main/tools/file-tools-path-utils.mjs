import path from 'node:path'

import { safePath } from './path-guards.mjs'
import { fileToolError } from './file-tool-errors.mjs'
import { renameWithRetryAsync } from './rename-with-retry.mjs'

const MAX_PATH_SEGMENTS = 40
const MAX_PATH_SEGMENT_LENGTH = 120
// ADDOM's read-only virtual files: the capability catalog and the built-in skills.
const VIRTUAL_ROOTS = ['capabilities', 'skills']

export function isCapabilityCatalogVirtualPath(value = '') {
  const normalized = String(value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .toLowerCase()
  return VIRTUAL_ROOTS.some((root) => ['addom://', 'addom:/'].some((scheme) => (
    normalized === `${scheme}${root}` || normalized.startsWith(`${scheme}${root}/`)
  )))
}

export function hasHostFileAccess(options = {}) {
  return options?.fileSystemHostFullAccess === true
}

export function resolveToolPath(projectRoot, filePath, options = {}) {
  if (isCapabilityCatalogVirtualPath(filePath)) {
    throw fileToolError('invalid_path', 'addom://capabilities and addom://skills are virtual read-only paths. Use read_file or search_code to read them; write and filesystem tools cannot modify them.')
  }
  return safePath(projectRoot, filePath, {
    allowOutsideProjectRoot: hasHostFileAccess(options),
  })
}

export function isPathWithinProjectRoot(projectRoot, targetPath) {
  const root = path.resolve(String(projectRoot || '.'))
  const target = path.resolve(String(targetPath || '.'))
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

export async function statIfExists(fs, absPath) {
  try {
    return await fs.stat(absPath)
  } catch (error) {
    const code = String(error?.code || '')
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw error
  }
}

export async function lstatIfExists(fs, absPath) {
  try {
    return await fs.lstat(absPath)
  } catch (error) {
    const code = String(error?.code || '')
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw error
  }
}

export async function ensureNotSymlink(fs, absPath, operation = 'access') {
  const stat = await lstatIfExists(fs, absPath)
  if (stat?.isSymbolicLink()) {
    throw fileToolError('symlink_refused', `Refusing to ${operation} through a symbolic link.`)
  }
  return stat
}

export async function writeFileAtomic(fs, absPath, content, { beforeCommit = async () => {} } = {}) {
  const tempPath = `${absPath}.addom-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  try {
    await fs.writeFile(tempPath, content, 'utf8')
    await renameWithRetryAsync(fs, tempPath, absPath, { beforeAttempt: beforeCommit })
  } catch (error) {
    try { await fs.unlink(tempPath) } catch { /* best-effort temp file cleanup after atomic write failure */ }
    throw error
  }
}

export function toPosixRel(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
}

export function formatDisplayPath(projectRoot, targetPath) {
  if (!targetPath) return ''
  if (isPathWithinProjectRoot(projectRoot, targetPath)) {
    return toPosixRel(path.relative(projectRoot, targetPath)) || '.'
  }
  return path.normalize(targetPath)
}

export function sortDirEntries(entries = []) {
  return [...entries].sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export function isSymbolicLinkEntry(entry) {
  return !!(entry && typeof entry.isSymbolicLink === 'function' && entry.isSymbolicLink())
}

export async function ensureNoSymlinkSegments(fs, projectRoot, relPath, operation = 'access', options = {}) {
  if (hasHostFileAccess(options)) return
  const rootAbs = resolveToolPath(projectRoot, '', options)
  const parts = String(relPath ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
  let current = rootAbs
  for (const part of parts) {
    current = path.join(current, part)
    const stat = await lstatIfExists(fs, current)
    if (!stat) return
    if (stat.isSymbolicLink()) {
      throw fileToolError('symlink_refused', `Refusing to ${operation} through a symbolic link.`)
    }
  }
}

export function validatePathShape(relPath, label = 'path') {
  const raw = String(relPath ?? '').trim()
  if (!raw) throw fileToolError('invalid_path', `${label} is required.`)
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length > MAX_PATH_SEGMENTS) {
    throw fileToolError('invalid_path', `${label} has too many nested segments (${parts.length}). Maximum is ${MAX_PATH_SEGMENTS}.`)
  }
  for (const part of parts) {
    if (part.length > MAX_PATH_SEGMENT_LENGTH) {
      throw fileToolError('invalid_path', `${label} has a segment longer than ${MAX_PATH_SEGMENT_LENGTH} characters.`)
    }
  }
}


export function validateWritablePath(filePath, platform = process.platform) {
  if (platform !== 'win32') return
  const parts = String(filePath ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
  for (const part of parts) {
    if (part === '.' || part === '..') continue
    const deviceBase = part.split(/[.:]/, 1)[0].trimEnd()
    if (/[. ]$/.test(part) || /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])$/i.test(deviceBase)) {
      throw fileToolError('invalid_path', `Invalid Windows file or directory name: "${part}". Use a non-reserved name without a trailing dot or space.`)
    }
  }
}
