import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { assertUtf8TextBytes, createNotTextFileError } from '../utils/text-file-bytes.mjs'

const mutationLocks = new Map()
const THREAD_REVISION_CONTEXT_LIMIT = 64
const threadRevisionContexts = new Map()
const COMPACTION_EPOCH_SYMBOL = Symbol('fileRevisionCompactionEpoch')

function getCompactionEpoch(context) {
  return context && Number.isInteger(context[COMPACTION_EPOCH_SYMBOL]) ? context[COMPACTION_EPOCH_SYMBOL] : 0
}

// Thread-scoped revision memory: keeps SHA-256 hashes of files read or written earlier in the
// same thread across turns so follow-up turns do not have to re-read unchanged files, while
// assertDiskInspection still verifies live bytes on disk before any mutation.
export function getThreadFileRevisionContext(threadId = '') {
  const key = String(threadId || '').trim()
  if (!key) return new Map()
  let context = threadRevisionContexts.get(key)
  if (context) {
    threadRevisionContexts.delete(key)
    threadRevisionContexts.set(key, context)
    return context
  }
  context = new Map()
  context[COMPACTION_EPOCH_SYMBOL] = 0
  threadRevisionContexts.set(key, context)
  while (threadRevisionContexts.size > THREAD_REVISION_CONTEXT_LIMIT) {
    threadRevisionContexts.delete(threadRevisionContexts.keys().next().value)
  }
  return context
}

export function bumpThreadFileRevisionCompactionEpoch(threadId = '') {
  const key = String(threadId || '').trim()
  if (!key) return
  const context = threadRevisionContexts.get(key)
  if (!context) return
  context[COMPACTION_EPOCH_SYMBOL] = getCompactionEpoch(context) + 1
}

export function deleteThreadFileRevisionContexts(threadIds = []) {
  const ids = (Array.isArray(threadIds) ? threadIds : [threadIds])
    .map((value) => String(value || '').trim())
    .filter(Boolean)
  for (const id of ids) threadRevisionContexts.delete(id)
}

export function clearThreadFileRevisionContextsForTests() {
  threadRevisionContexts.clear()
}

export function resolveFileMutationTarget(absolutePath) {
  let parent = path.resolve(absolutePath)
  const missing = []
  for (;;) {
    try { return revisionKey(path.join(realpathSync(parent), ...missing)) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      const next = path.dirname(parent)
      if (next === parent) throw error
      missing.unshift(path.basename(parent))
      parent = next
    }
  }
}

function revisionKey(absolutePath) {
  const key = path.resolve(absolutePath)
  return process.platform === 'win32' ? key.toLowerCase() : key
}

export function contentRevision(bytes) {
  return bytes === null ? 'missing' : `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

function readEntry(context, key) {
  const raw = context?.get(key)
  if (!raw) return null
  if (typeof raw === 'string') return { revision: raw, scope: 'full', compactionEpoch: getCompactionEpoch(context) }
  if (typeof raw === 'object' && typeof raw.revision === 'string') {
    return {
      revision: raw.revision,
      scope: raw.scope === 'partial' ? 'partial' : 'full',
      compactionEpoch: Number.isInteger(raw.compactionEpoch) ? raw.compactionEpoch : 0,
    }
  }
  return null
}

export function recordFileInspection(context, absolutePath, bytes, { scope = 'full' } = {}) {
  recordFileRevision(context, absolutePath, contentRevision(bytes), { scope })
}

export function recordFileRevision(context, absolutePath, revision, { scope = 'partial' } = {}) {
  if (!context) return
  const key = revisionKey(absolutePath)
  const epoch = getCompactionEpoch(context)
  const existing = readEntry(context, key)
  let effectiveScope
  if (scope === 'preserve') {
    effectiveScope = existing && existing.scope === 'full' && existing.compactionEpoch === epoch ? 'full' : 'partial'
  } else {
    // Do not downgrade an active full-file read to partial for the exact same revision in the same compaction epoch.
    effectiveScope = (
      scope === 'partial'
      && existing
      && existing.revision === revision
      && existing.scope === 'full'
      && existing.compactionEpoch === epoch
    ) ? 'full' : (scope === 'full' ? 'full' : 'partial')
  }
  context.set(key, { revision, scope: effectiveScope, compactionEpoch: epoch })
}

export function clearFileRevision(context, absolutePath) {
  if (context) context.delete(revisionKey(absolutePath))
}

export function moveFileRevision(context, fromAbs, toAbs) {
  if (!context) return
  const fromKey = revisionKey(fromAbs)
  const toKey = revisionKey(toAbs)
  const existing = readEntry(context, fromKey)
  const epoch = getCompactionEpoch(context)
  context.set(fromKey, { revision: 'missing', scope: 'full', compactionEpoch: epoch })
  if (existing && existing.revision !== 'missing') {
    context.set(toKey, { ...existing })
  } else {
    context.delete(toKey)
  }
}

// Largest text file a bounded read or a write guard hashes, in fixed chunks, to prove its revision.
export const MAX_TEXT_INSPECTION_BYTES = 134_217_728
const INSPECTION_CHUNK_BYTES = 65_536

/**
 * Hashes and checks a whole text file in fixed chunks, so a large file never sits in memory.
 * onChunk sees every chunk in order. `changed` is true when the file grew, shrank or was rewritten
 * during the scan: its bytes were not seen as one revision, so the caller must not record one.
 */
// hash=false skips the digest for scans that record no revision (searches).
export async function scanFileRevision(handle, { displayPath, toolName = '', signal, hash = true, onChunk = () => {} }) {
  const before = await handle.stat()
  const digest = hash ? createHash('sha256') : null
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const buffer = Buffer.alloc(INSPECTION_CHUNK_BYTES)
  let position = 0
  // Read one byte past the stat size so growth during the scan is seen without an unbounded read.
  while (position <= before.size) {
    signal?.throwIfAborted()
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, before.size + 1 - position), position)
    if (!bytesRead) break
    const chunk = buffer.subarray(0, bytesRead)
    // stream: true carries a multibyte sequence split at the chunk edge into the next chunk.
    try {
      if (chunk.includes(0)) throw new Error('NUL byte')
      decoder.decode(chunk, { stream: true })
    } catch { throw createNotTextFileError(displayPath, toolName) }
    digest?.update(chunk)
    onChunk(chunk)
    position += bytesRead
  }
  try { decoder.decode() } catch { throw createNotTextFileError(displayPath, toolName) }
  const after = await handle.stat()
  const sha256 = digest ? digest.digest('hex') : ''
  return {
    changed: position !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs,
    revision: sha256 ? `sha256:${sha256}` : '',
    sha256,
    sizeBytes: position,
  }
}

// displayPath is the path as the model gave it; the absolute path stays the revision key only.
export function assertFileInspection(context, absolutePath, bytes, displayPath = absolutePath, options = {}) {
  // Internal file operations have no model context. Model executors always supply one.
  if (!context) return
  assertInspectedRevision(context, absolutePath, contentRevision(bytes), displayPath, options)
}

function assertInspectedRevision(context, absolutePath, current, displayPath, { requireFullRead = false, allowPartialRead = false } = {}) {
  const key = revisionKey(absolutePath)
  const entry = readEntry(context, key)
  const expected = entry?.revision || ''
  if (!expected && current === 'missing') return
  if (expected === current) {
    if (requireFullRead && current !== 'missing') {
      const epoch = getCompactionEpoch(context)
      if ((!allowPartialRead && entry.scope !== 'full') || entry.compactionEpoch !== epoch) {
        const error = new Error(
          `Replacing existing file "${displayPath}" with write_file requires a prior full read_file in this context (only a partial or pre-compaction read was recorded). Read the full file or use edit_file instead.`,
        )
        error.code = 'file_inspection_required'
        throw error
      }
    }
    return
  }
  if (expected && current === 'missing') {
    // Record the file's absence so the model is alerted once without deadlocking future creation.
    context.set(key, { revision: 'missing', scope: 'full', compactionEpoch: getCompactionEpoch(context) })
    const error = new Error(
      `File "${displayPath}" was deleted since you read it and is no longer on disk. Retry write_file directly if you intend to recreate it, or verify the path.`,
    )
    error.code = 'file_revision_stale'
    throw error
  }
  const error = new Error(expected
    ? `File "${displayPath}" changed since you read it; re-read it with read_file before retrying.`
    : `An existing file requires a prior read_file in this thread: "${displayPath}". Read it before retrying.`)
  error.code = expected ? 'file_revision_stale' : 'file_inspection_required'
  throw error
}

export async function assertDiskInspection(context, absolutePath, displayPath = absolutePath, options = {}) {
  if (!context) return
  // Avoid loading an arbitrarily large overwrite target just to establish that it was not read.
  let handle
  let bytes
  try {
    handle = await fs.open(absolutePath, 'r')
    const stat = await handle.stat()
    // A folder is reported by the tool itself (path_is_directory), not as an unread file.
    if (stat.isDirectory()) return
    if (!context.has(revisionKey(absolutePath))) {
      // A file that is not text cannot be read first, so report that instead of asking for a read.
      const head = Buffer.alloc(Math.min(stat.size, 65_536))
      const { bytesRead } = await handle.read(head, 0, head.length, 0)
      assertUtf8TextBytes(head.subarray(0, bytesRead), displayPath, '', { truncated: stat.size > head.length })
      assertFileInspection(context, absolutePath, Buffer.alloc(0), displayPath, options)
    }
    if (stat.size > MAX_TEXT_INSPECTION_BYTES) {
      const error = new Error(`File "${displayPath}" changed since you read it and exceeds the inspection limit; re-read before retrying.`)
      error.code = 'file_revision_stale'
      throw error
    }
    let diskOptions = options
    if (stat.size > 1_048_576) diskOptions = { ...options, allowPartialRead: true }
    // A large file read with ranged read_file is compared by streaming hash, never loaded whole.
    if (stat.size > 2_097_152) {
      const scan = await scanFileRevision(handle, { displayPath })
      assertInspectedRevision(context, absolutePath, scan.changed ? 'changed_during_check' : scan.revision, displayPath, diskOptions)
      return
    }
    // Read one extra byte so growth after stat cannot produce an unbounded read.
    const buffer = Buffer.alloc(stat.size + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length)
      if (!bytesRead) break
      length += bytesRead
    }
    bytes = buffer.subarray(0, length)
    assertUtf8TextBytes(bytes, displayPath, '')
    assertFileInspection(context, absolutePath, bytes, displayPath, diskOptions)
    return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    bytes = null
  } finally {
    await handle?.close()
  }
  assertUtf8TextBytes(bytes, displayPath, '')
  assertFileInspection(context, absolutePath, bytes, displayPath, options)
}

// Hold every affected path until the whole tool call finishes. Sorted acquisition
// avoids deadlocks for patches that touch the same files in different orders.
export async function withFileMutationLocks(absolutePaths, operation) {
  const releases = []
  try {
    for (const key of [...new Set(absolutePaths.map(resolveFileMutationTarget))].sort()) {
      const previous = mutationLocks.get(key)
      let release
      const pending = new Promise(resolve => { release = resolve })
      mutationLocks.set(key, pending)
      releases.push(() => {
        if (mutationLocks.get(key) === pending) mutationLocks.delete(key)
        release()
      })
      await previous
    }
    return await operation()
  } finally {
    for (const release of releases.reverse()) release()
  }
}
