import fs from 'node:fs'
import path from 'node:path'
import { decodeTextFileBuffer } from './file-text-codec.mjs'
import { DEFERRED_DIRS } from './file-tree-listing.mjs'

const EXCLUDED = new Set([...DEFERRED_DIRS, '.git', '.cache', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache', 'coverage'])
const MAX_ENTRIES = 20_000
const MAX_DEPTH = 24
const MAX_FILES = 1000
const MAX_MATCHES = 500
const MAX_FILE_BYTES = 2_097_152
const MAX_SEARCH_BYTES = 64 * 1024 * 1024

const inFlightProjectFileWalks = new Map()

function checkedQuery(query) {
  if (typeof query !== 'string' || query.length > 500) throw new Error('Invalid search query.')
  return query
}

function matchesFileQuery(filePath, needle) {
  if (!needle) return true
  const folded = filePath.toLowerCase()
  let offset = 0
  for (const character of needle) {
    offset = folded.indexOf(character, offset)
    if (offset === -1) return false
    offset += character.length
  }
  return true
}

// A streaming directory walk bounds work even in a very wide folder. Links are not followed.
// Root containment is validated once via safePath(project, '.') and symlinks are never traversed,
// avoiding thousands of synchronous realpathSync calls per walk.
async function* walkDirectory(rootAbs, currentAbs, state, { needSize = true } = {}, relative = '', depth = 0) {
  let directory
  try {
    directory = await fs.promises.opendir(currentAbs)
  } catch {
    state.truncated = true
    return
  }
  for await (const entry of directory) {
    if (state.count >= MAX_ENTRIES) {
      state.truncated = true
      return
    }
    state.count += 1
    if (EXCLUDED.has(entry.name.toLowerCase()) || entry.isSymbolicLink()) continue
    const filePath = relative ? `${relative}/${entry.name}` : entry.name
    const absolute = path.join(currentAbs, entry.name)
    const relFromRoot = path.relative(rootAbs, absolute)
    if (!relFromRoot || relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
      state.truncated = true
      continue
    }
    try {
      if (!needSize && entry.isFile()) {
        yield { filePath, absolute, size: 0 }
        continue
      }
      if (!needSize && entry.isDirectory()) {
        // Confirm non-symlink/non-junction via lstat before descending into subdirectories.
        const stat = await fs.promises.lstat(absolute)
        if (stat.isSymbolicLink()) continue
        if (stat.isDirectory()) {
          if (depth + 1 >= MAX_DEPTH) state.truncated = true
          else yield* walkDirectory(rootAbs, absolute, state, { needSize }, filePath, depth + 1)
        }
        continue
      }
      const stat = await fs.promises.lstat(absolute)
      if (stat.isSymbolicLink()) continue
      if (stat.isDirectory()) {
        if (depth + 1 >= MAX_DEPTH) state.truncated = true
        else yield* walkDirectory(rootAbs, absolute, state, { needSize }, filePath, depth + 1)
      } else if (stat.isFile()) {
        yield { filePath, absolute, size: stat.size }
      }
    } catch {
      state.truncated = true
    }
  }
}

async function* walkFiles(project, safePath, state, { needSize = true } = {}) {
  let rootAbs
  try {
    rootAbs = safePath(project, '.')
  } catch {
    state.truncated = true
    return
  }
  yield* walkDirectory(rootAbs, rootAbs, state, { needSize })
}

export function collectAllProjectFiles(project, safePath) {
  let rootAbs
  try {
    rootAbs = safePath(project, '.')
  } catch {
    return Promise.resolve({ allFiles: [], truncated: true })
  }
  const key = process.platform === 'win32' ? rootAbs.toLowerCase() : rootAbs
  const existing = inFlightProjectFileWalks.get(key)
  if (existing) return existing
  const promise = (async () => {
    const allFiles = []
    const state = { count: 0, truncated: false }
    for await (const file of walkDirectory(rootAbs, rootAbs, state, { needSize: false })) {
      allFiles.push(file.filePath)
    }
    return { allFiles, truncated: state.truncated }
  })().finally(() => {
    if (inFlightProjectFileWalks.get(key) === promise) {
      inFlightProjectFileWalks.delete(key)
    }
  })
  inFlightProjectFileWalks.set(key, promise)
  return promise
}

export async function findProjectFiles(project, query, safePath) {
  const needle = checkedQuery(query).toLowerCase()
  const { allFiles, truncated: walkTruncated } = await collectAllProjectFiles(project, safePath)
  const files = []
  let truncated = walkTruncated
  for (const filePath of allFiles) {
    if (!matchesFileQuery(filePath, needle)) continue
    if (files.length >= MAX_FILES) {
      truncated = true
      break
    }
    files.push(filePath)
  }
  files.sort((a, b) => a.localeCompare(b))
  return { ok: true, files, truncated }
}

function decodeSearchText(raw) {
  const decoded = decodeTextFileBuffer(raw).content
  // BOM-aware codecs support UTF-16, but embedded NUL/control bytes identify binary data.
  if (decoded.includes('\ufffd')) return null
  for (const character of decoded) {
    const code = character.charCodeAt(0)
    if (code < 9 || (code > 13 && code < 32)) return null
  }
  return decoded
}

export async function searchProjectText(project, query, safePath) {
  const needle = checkedQuery(query)
  const matches = []
  if (!needle) return { ok: true, matches, truncated: false }
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  const state = { count: 0, truncated: false }
  let readBytes = 0
  for await (const file of walkFiles(project, safePath, state)) {
    if (file.size > MAX_FILE_BYTES) continue
    if (readBytes + file.size > MAX_SEARCH_BYTES) {
      state.truncated = true
      break
    }
    let content
    try {
      // Recheck containment immediately before reading, since filesystem entries can change.
      const absolute = safePath(project, file.filePath)
      const handle = await fs.promises.open(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
      try {
        const stat = await handle.stat()
        if (!stat.isFile() || stat.size > MAX_FILE_BYTES) continue
        if (readBytes + stat.size > MAX_SEARCH_BYTES) {
          state.truncated = true
          continue
        }
        readBytes += stat.size
        const raw = Buffer.alloc(stat.size)
        const { bytesRead } = await handle.read(raw, 0, raw.length, 0)
        content = decodeSearchText(raw.subarray(0, bytesRead))
      } finally {
        await handle.close()
      }
    } catch {
      state.truncated = true
      continue
    }
    if (content === null) continue
    const lines = content.split(/\r\n|\r|\n/)
    for (let line = 0; line < lines.length; line += 1) {
      const text = lines[line]
      pattern.lastIndex = 0
      for (const occurrence of text.matchAll(pattern)) {
        if (matches.length >= MAX_MATCHES) return { ok: true, matches, truncated: true }
        const column = occurrence.index
        const excerptStart = Math.max(0, column - 100)
        matches.push({ filePath: file.filePath, line: line + 1, column: column + 1, text: text.slice(excerptStart, excerptStart + 500) })
      }
    }
  }
  matches.sort((a, b) => a.filePath.localeCompare(b.filePath) || a.line - b.line || a.column - b.column)
  return { ok: true, matches, truncated: state.truncated }
}

function guardFolderContents(absolute, budget = { count: 0 }, depth = 0) {
  if (!fs.lstatSync(absolute).isDirectory()) return
  if (depth >= MAX_DEPTH) throw new Error('Folder too deep to safely mutate from the editor.')
  const directory = fs.opendirSync(absolute)
  try {
    let entry
    while ((entry = directory.readSync())) {
      budget.count += 1
      if (budget.count > MAX_ENTRIES) throw new Error('Folder too large to safely mutate from the editor.')
      if (entry.name.toLowerCase() === '.git') throw new Error('Git internals are protected.')
      if (entry.isDirectory() && !entry.isSymbolicLink()) guardFolderContents(path.join(absolute, entry.name), budget, depth + 1)
    }
  } finally {
    directory.closeSync()
  }
}

function mutationPath(project, filePath, safePath) {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\u0000')) throw new Error('Missing file path.')
  const normalized = filePath.replace(/\\/g, '/')
  const segments = normalized.split('/')
  if (path.isAbsolute(filePath) || segments.some((segment) => segment === '..' || segment.includes(':'))) throw new Error('Use a project-relative path without traversal.')
  if (segments.some((segment) => segment.replace(/[. ]+$/, '').toLowerCase() === '.git')) throw new Error('Git internals are protected.')
  const absolute = safePath(project, normalized)
  const relative = path.relative(path.resolve(project), absolute)
  if (!relative) throw new Error('The project root is protected.')
  let current = path.resolve(project)
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment)
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Symbolic links cannot be mutated from the editor.')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  return { absolute, relative: relative.replace(/\\/g, '/') }
}

export function mutateProjectEntry(project, { action, filePath, newPath }, safePath) {
  if (!['create_file', 'create_directory', 'rename', 'delete'].includes(action)) throw new Error('Unsupported file action.')
  const source = mutationPath(project, filePath, safePath)
  if (action === 'create_file') fs.writeFileSync(source.absolute, '', { flag: 'wx' })
  else if (action === 'create_directory') fs.mkdirSync(source.absolute)
  else if (action === 'rename') {
    guardFolderContents(source.absolute)
    const destination = mutationPath(project, newPath, safePath)
    try {
      fs.lstatSync(destination.absolute)
      throw new Error('Destination already exists.')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    fs.renameSync(source.absolute, destination.absolute)
    return { filePath: source.relative, newPath: destination.relative, eventType: 'rename' }
  } else {
    // Containment and root/link guards run before recursive removal.
    guardFolderContents(source.absolute)
    fs.rmSync(source.absolute, { recursive: true })
  }
  return { filePath: source.relative, eventType: action === 'delete' ? 'unlink' : 'add' }
}
