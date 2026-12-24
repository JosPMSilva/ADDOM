import crypto from 'node:crypto'
import { hasActiveToolResultScopes, isToolResultScopeActive } from './tool-result-active-scopes.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { getUserDataPath } from '../platform/electron-app.mjs'
import { renameWithRetry } from './rename-with-retry.mjs'

const TOOL_RESULT_SPILLOVER_DIR_NAME = 'tool-result-spillover'
const TOOL_RESULT_SPILLOVER_SCHEMA_VERSION = 1
const TOOL_RESULT_SPILLOVER_HANDLE_PREFIX = 'spill_'
const DEFAULT_RETRIEVAL_MAX_CHARS = 4_000
const MAX_RETRIEVAL_CHARS = 12_000
// Stored outputs are kept two weeks by age; no count or size cap.
const DEFAULT_TOOL_RESULT_SPILLOVER_RETENTION_POLICY = Object.freeze({
  maxAgeMs: 14 * 24 * 60 * 60 * 1000,
})
// A write prunes its root at most once an hour; direct prune calls are not limited.
const SPILLOVER_PRUNE_INTERVAL_MS = 60 * 60 * 1000
const lastPruneAtByRoot = new Map()

export function __resetToolResultSpilloverPruneTimesForTests() {
  lastPruneAtByRoot.clear()
}

function resolveBaseUserDataPath(userDataPath = '') {
  const normalized = String(userDataPath || getUserDataPath()).trim()
  return path.resolve(normalized)
}

function normalizeFileSegment(value = '', fallback = 'unknown') {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return normalized || fallback
}

function clampPositiveInt(value, fallback = 0) {
  const normalized = Number(value)
  if (!Number.isFinite(normalized) || normalized <= 0) return fallback
  return Math.trunc(normalized)
}

function clampNonNegativeInt(value, fallback = 0) {
  const normalized = Number(value)
  if (!Number.isFinite(normalized) || normalized < 0) return fallback
  return Math.trunc(normalized)
}

function normalizeContextId(value = '') {
  return String(value || '').trim()
}

function resolveProjectScopeId(projectRoot = '') {
  const normalizedProjectRoot = String(projectRoot || '').trim()
  if (!normalizedProjectRoot) return ''
  const resolvedProjectRoot = path.resolve(normalizedProjectRoot)
  const canonicalProjectRoot = process.platform === 'win32'
    ? resolvedProjectRoot.toLowerCase()
    : resolvedProjectRoot
  return crypto.createHash('sha256').update(canonicalProjectRoot, 'utf8').digest('hex')
}

function buildUnavailableRetrievalResult() {
  return {
    ok: false,
    code: 'spillover_unavailable',
    message: 'The stored tool result is unavailable or outside this project, task, turn, or retention window.',
  }
}

function findCodePointSequence(haystack = [], needle = [], startAt = 0) {
  if (needle.length === 0 || haystack.length < needle.length) return -1
  const start = Math.min(haystack.length, clampNonNegativeInt(startAt, 0))
  const lastStart = haystack.length - needle.length
  for (let index = start; index <= lastStart; index += 1) {
    let matches = true
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matches = false
        break
      }
    }
    if (matches) return index
  }
  return -1
}

function atomicWriteFile(targetPath = '', text = '') {
  const safeTargetPath = String(targetPath || '').trim()
  if (!safeTargetPath) return
  const tempPath = `${safeTargetPath}.${crypto.randomBytes(8).toString('hex')}.tmp`
  fs.mkdirSync(path.dirname(safeTargetPath), { recursive: true })
  fs.writeFileSync(tempPath, text, { encoding: 'utf8', mode: 0o600 })
  try {
    renameWithRetry(tempPath, safeTargetPath)
  } catch {
    // Last resort only: a reader can see this write half done.
    fs.writeFileSync(safeTargetPath, text, { encoding: 'utf8', mode: 0o600 })
  } finally {
    try { fs.unlinkSync(tempPath) } catch { /* best-effort temp cleanup */ }
  }
}

function isPathWithinRoot(rootPath = '', candidatePath = '') {
  const normalizedRootPath = path.resolve(String(rootPath || ''))
  const normalizedCandidatePath = path.resolve(String(candidatePath || ''))
  if (!normalizedRootPath || !normalizedCandidatePath) return false
  return normalizedCandidatePath.startsWith(`${normalizedRootPath}${path.sep}`)
}

function listToolResultSpilloverEntries(rootPath = '') {
  const safeRootPath = String(rootPath || '').trim()
  if (!safeRootPath || !fs.existsSync(safeRootPath)) return []
  return fs.readdirSync(safeRootPath, { withFileTypes: true })
    .filter((entry) => entry?.isFile?.() === true && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => {
      const entryPath = path.join(safeRootPath, entry.name)
      const stats = fs.statSync(entryPath)
      return {
        name: entry.name,
        entryPath,
        size: Math.max(0, Number(stats.size || 0) || 0),
        mtimeMs: Math.max(0, Number(stats.mtimeMs || 0) || 0),
      }
    })
}

function matchesProtectionContext(record = null, {
  threadId = '',
  turnId = '',
} = {}) {
  const normalizedThreadId = normalizeContextId(threadId)
  const normalizedTurnId = normalizeContextId(turnId)
  if (!normalizedThreadId && !normalizedTurnId) return false
  if (!record || typeof record !== 'object') return false
  const recordThreadId = normalizeContextId(record.threadId)
  const recordTurnId = normalizeContextId(record.turnId)
  if (normalizedThreadId && recordThreadId !== normalizedThreadId) return false
  if (normalizedTurnId && recordTurnId !== normalizedTurnId) return false
  return true
}

function collectProtectedSpilloverPaths({
  rootPath = '',
  threadId = '',
  turnId = '',
} = {}) {
  const safeRootPath = String(rootPath || '').trim()
  const result = {
    protectedPaths: [],
    degraded: false,
    failureReasons: [],
  }
  if (!safeRootPath || !fs.existsSync(safeRootPath)) return result
  let entries = []
  try {
    entries = listToolResultSpilloverEntries(safeRootPath)
  } catch (error) {
    result.degraded = true
    result.failureReasons.push(`protect_scan_failed:${error?.code || error?.name || 'unknown'}`)
    return result
  }
  for (const entry of entries) {
    try {
      const parsed = JSON.parse(fs.readFileSync(entry.entryPath, 'utf8'))
      if (matchesProtectionContext(parsed, { threadId, turnId })) {
        result.protectedPaths.push(entry.entryPath)
      }
    } catch (error) {
      result.degraded = true
      result.failureReasons.push(`protect_parse_failed:${error?.code || error?.name || 'unknown'}`)
      // A file that cannot be read right now (busy, scanned) may still belong to a running turn; only one that is not JSON cannot.
      if (!(error instanceof SyntaxError)) result.protectedPaths.push(entry.entryPath)
    }
  }
  return result
}

export function resolveToolResultSpilloverRetentionPolicy(policy = null) {
  const source = policy && typeof policy === 'object' ? policy : {}
  return {
    maxAgeMs: clampPositiveInt(source.maxAgeMs, DEFAULT_TOOL_RESULT_SPILLOVER_RETENTION_POLICY.maxAgeMs),
  }
}

// A project moved to another folder keeps its spilled tool results: each record naming the old
// path's scope is rewritten to the new one. Returns how many records changed.
export function relocateToolResultSpillover(previousRoot = '', nextRoot = '', { userDataPath = '' } = {}) {
  const from = resolveProjectScopeId(previousRoot)
  const to = resolveProjectScopeId(nextRoot)
  if (!from || !to || from === to) return 0
  const rootPath = resolveToolResultSpilloverRoot(userDataPath)
  let names = []
  try { names = fs.readdirSync(rootPath).filter((name) => name.endsWith('.json')) } catch { return 0 }
  let changed = 0
  for (const name of names) {
    const filePath = path.join(rootPath, name)
    let record = null
    try { record = JSON.parse(fs.readFileSync(filePath, 'utf8')) } catch { continue }
    if (record?.kind !== 'tool_result_spillover' || record.projectScopeId !== from) continue
    atomicWriteFile(filePath, JSON.stringify({ ...record, projectScopeId: to }, null, 2))
    changed += 1
  }
  return changed
}

export function resolveToolResultSpilloverRoot(userDataPath = '') {
  return path.join(resolveBaseUserDataPath(userDataPath), TOOL_RESULT_SPILLOVER_DIR_NAME)
}

export function pruneToolResultSpillover({
  userDataPath = '',
  rootPath = '',
  retentionPolicy = null,
  now = Date.now(),
  protectedPaths = [],
} = {}) {
  const safeRootPath = String(rootPath || resolveToolResultSpilloverRoot(userDataPath)).trim()
  const policy = resolveToolResultSpilloverRetentionPolicy(retentionPolicy)
  const protectedPathSet = new Set(
    (Array.isArray(protectedPaths) ? protectedPaths : [])
      .map((candidatePath) => String(candidatePath || '').trim())
      .filter(Boolean)
      .map((candidatePath) => path.resolve(candidatePath)),
  )
  const result = {
    rootPath: safeRootPath,
    applied: false,
    degraded: false,
    failureReasons: [],
    deletedFileCount: 0,
    deletedBytes: 0,
    retainedFileCount: 0,
    retainedBytes: 0,
    scannedFileCount: 0,
    cleanupState: 'none',
    retentionPolicy: policy,
  }
  if (!safeRootPath || !fs.existsSync(safeRootPath)) {
    return result
  }

  let entries = []
  try {
    entries = listToolResultSpilloverEntries(safeRootPath)
  } catch (error) {
    result.degraded = true
    result.cleanupState = 'failed'
    result.failureReasons.push(`scan_failed:${error?.code || error?.name || 'unknown'}`)
    return result
  }
  result.scannedFileCount = entries.length

  const safeDeleteEntry = (entry) => {
    if (!entry || typeof entry !== 'object') return false
    const targetPath = String(entry.entryPath || '').trim()
    if (!targetPath || !isPathWithinRoot(safeRootPath, targetPath)) {
      result.degraded = true
      result.failureReasons.push('scope_check_failed')
      return false
    }
    if (protectedPathSet.has(path.resolve(targetPath))) {
      return false
    }
    // Only a record that parses can belong to a running turn: one that is not JSON is cleaned up like any
    // expired file, and one that cannot be read right now is kept.
    if (hasActiveToolResultScopes()) {
      try {
        if (isToolResultScopeActive(JSON.parse(fs.readFileSync(targetPath, 'utf8')))) return false
      } catch (error) {
        // Not JSON, so not from a running turn, or it cannot be read at the moment: keep it.
        if (!(error instanceof SyntaxError)) return false
      }
    }
    try {
      fs.unlinkSync(targetPath)
      result.applied = true
      result.deletedFileCount += 1
      result.deletedBytes += Math.max(0, Number(entry.size || 0) || 0)
      return true
    } catch (error) {
      result.degraded = true
      result.failureReasons.push(`delete_failed:${error?.code || error?.name || 'unknown'}`)
      return false
    }
  }

  const normalizedNow = Number.isFinite(Number(now)) ? Number(now) : Date.now()
  const expirationCutoff = normalizedNow - policy.maxAgeMs
  const expiredEntries = entries
    .filter((entry) => entry.mtimeMs > 0 && entry.mtimeMs < expirationCutoff)
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name))
  for (const entry of expiredEntries) {
    safeDeleteEntry(entry)
  }

  try {
    entries = listToolResultSpilloverEntries(safeRootPath)
  } catch (error) {
    result.degraded = true
    result.cleanupState = result.deletedFileCount > 0 ? 'pruned_with_failures' : 'failed'
    result.failureReasons.push(`rescan_failed:${error?.code || error?.name || 'unknown'}`)
    return result
  }

  result.retainedFileCount = entries.length
  result.retainedBytes = entries.reduce((sum, entry) => sum + Math.max(0, Number(entry.size || 0) || 0), 0)
  if (result.deletedFileCount > 0 && result.degraded) {
    result.cleanupState = 'pruned_with_failures'
  } else if (result.deletedFileCount > 0) {
    result.cleanupState = 'pruned'
  } else if (result.degraded) {
    result.cleanupState = 'failed'
  }
  return result
}

export function persistToolResultSpillover({
  providerId = '',
  model = '',
  toolName = '',
  resultText = '',
  originalChars = 0,
  userDataPath = '',
  threadId = '',
  turnId = '',
  projectRoot = '',
  agentRunId = '',
  retentionPolicy = null,
  now = Date.now(),
} = {}) {
  const output = String(resultText || '')
  if (!output) {
    return {
      persistedOutputPath: '',
      persistedOutputHandle: '',
      persistedOutputSha256: '',
      persistence: 'disabled',
      spilloverPersistenceState: 'empty_output',
      spilloverCleanupState: 'none',
      spilloverCleanupDeletedFileCount: 0,
      spilloverCleanupDeletedBytes: 0,
      spilloverFailureReasons: [],
      spilloverDegraded: false,
      spilloverRetentionPolicy: resolveToolResultSpilloverRetentionPolicy(retentionPolicy),
    }
  }

  const resolvedRetentionPolicy = resolveToolResultSpilloverRetentionPolicy(retentionPolicy)
  try {
    const normalizedThreadId = normalizeContextId(threadId)
    const normalizedTurnId = normalizeContextId(turnId)
    const projectScopeId = resolveProjectScopeId(projectRoot)
    const spilloverRoot = resolveToolResultSpilloverRoot(userDataPath)
    const sha256 = crypto.createHash('sha256').update(output, 'utf8').digest('hex')
    const normalizedNow = Number.isFinite(Number(now)) ? Number(now) : Date.now()
    const createdAt = new Date(normalizedNow).toISOString()
    const handle = `${TOOL_RESULT_SPILLOVER_HANDLE_PREFIX}${crypto.randomBytes(24).toString('base64url')}`
    const fileName = [
      createdAt.replace(/[:.]/g, '-'),
      normalizeFileSegment(providerId, 'provider'),
      normalizeFileSegment(toolName, 'tool'),
      sha256.slice(0, 12),
      crypto.randomBytes(4).toString('hex'),
    ].join('-')
    const targetPath = path.join(spilloverRoot, `${fileName}.json`)
    const spilloverRecord = {
      kind: 'tool_result_spillover',
      version: TOOL_RESULT_SPILLOVER_SCHEMA_VERSION,
      createdAt,
      providerId: String(providerId || '').trim().toLowerCase(),
      model: String(model || '').trim(),
      toolName: String(toolName || '').trim(),
      handle,
      projectScopeId,
      threadId: normalizedThreadId,
      turnId: normalizedTurnId,
      agentRunId: normalizeContextId(agentRunId),
      originalChars: Math.max(0, Number(originalChars || 0) || 0),
      outputChars: output.length,
      sha256,
      output,
    }
    const serializedRecord = JSON.stringify(spilloverRecord, null, 2)
    // Retention is by age only, so a prune before the write, at most hourly per root, is enough.
    const pruneDue = !lastPruneAtByRoot.has(spilloverRoot)
      || normalizedNow - lastPruneAtByRoot.get(spilloverRoot) > SPILLOVER_PRUNE_INTERVAL_MS
    const protectedTurnPaths = pruneDue
      ? collectProtectedSpilloverPaths({ rootPath: spilloverRoot, threadId: normalizedThreadId, turnId: normalizedTurnId })
      : { failureReasons: [], degraded: false, protectedPaths: [] }
    const cleanup = pruneDue
      ? pruneToolResultSpillover({ userDataPath, rootPath: spilloverRoot, retentionPolicy: resolvedRetentionPolicy, now,
        protectedPaths: protectedTurnPaths.protectedPaths })
      : { failureReasons: [], degraded: false, deletedFileCount: 0, deletedBytes: 0 }
    if (pruneDue) lastPruneAtByRoot.set(spilloverRoot, normalizedNow)
    atomicWriteFile(targetPath, serializedRecord)
    const persistedAfterCleanup = fs.existsSync(targetPath)
    const combinedFailureReasons = [...protectedTurnPaths.failureReasons, ...cleanup.failureReasons]
    const combinedDeletedFileCount = Number(cleanup.deletedFileCount || 0) || 0
    const combinedDeletedBytes = Number(cleanup.deletedBytes || 0) || 0
    const cleanupDegraded = protectedTurnPaths.degraded === true || cleanup.degraded === true
    let spilloverCleanupState = 'none'
    if (combinedDeletedFileCount > 0 && cleanupDegraded) {
      spilloverCleanupState = 'pruned_with_failures'
    } else if (combinedDeletedFileCount > 0) {
      spilloverCleanupState = 'pruned'
    } else if (cleanupDegraded) {
      spilloverCleanupState = 'failed'
    }
    if (!persistedAfterCleanup) {
      return {
        persistedOutputPath: '',
        persistedOutputHandle: '',
        persistedOutputSha256: '',
        persistence: 'disabled',
        spilloverPersistenceState: 'missing_after_cleanup',
        spilloverCleanupState,
        spilloverCleanupDeletedFileCount: combinedDeletedFileCount,
        spilloverCleanupDeletedBytes: combinedDeletedBytes,
        spilloverFailureReasons: [
          ...combinedFailureReasons,
          'missing_after_cleanup',
        ],
        spilloverDegraded: true,
        spilloverRetentionPolicy: resolvedRetentionPolicy,
      }
    }
    return {
      persistedOutputPath: targetPath,
      persistedOutputHandle: handle,
      persistedOutputSha256: sha256,
      persistence: 'enabled',
      spilloverPersistenceState: cleanupDegraded ? 'persisted_with_cleanup_degraded' : 'persisted',
      spilloverCleanupState,
      spilloverCleanupDeletedFileCount: combinedDeletedFileCount,
      spilloverCleanupDeletedBytes: combinedDeletedBytes,
      spilloverFailureReasons: combinedFailureReasons,
      spilloverDegraded: cleanupDegraded,
      spilloverRetentionPolicy: resolvedRetentionPolicy,
    }
  } catch (error) {
    console.warn('[tool-result-spillover] failed to persist tool output:', error?.message || error)
    return {
      persistedOutputPath: '',
      persistedOutputHandle: '',
      persistedOutputSha256: '',
      persistence: 'disabled',
      spilloverPersistenceState: 'write_failed',
      spilloverCleanupState: 'none',
      spilloverCleanupDeletedFileCount: 0,
      spilloverCleanupDeletedBytes: 0,
      spilloverFailureReasons: [`write_failed:${error?.code || error?.name || 'unknown'}`],
      spilloverDegraded: true,
      spilloverRetentionPolicy: resolvedRetentionPolicy,
    }
  }
}

function hasValidSpilloverDigest(record) {
  return typeof record?.output === 'string' && typeof record.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(record.sha256) &&
    crypto.createHash('sha256').update(record.output, 'utf8').digest('hex') === record.sha256
}

export function retrieveToolResultSpillover({
  completeForCompaction = false,
  handle = '',
  projectRoot = '',
  threadId = '',
  turnId = '', agentRunId = '',
  offset = 0,
  maxChars = DEFAULT_RETRIEVAL_MAX_CHARS,
  query = '',
  userDataPath = '',
  retentionPolicy = null,
  now = Date.now(),
} = {}) {
  const normalizedHandle = String(handle || '').trim()
  const normalizedThreadId = normalizeContextId(threadId)
  const normalizedTurnId = normalizeContextId(turnId)
  const projectScopeId = resolveProjectScopeId(projectRoot)
  if (
    !normalizedHandle.startsWith(TOOL_RESULT_SPILLOVER_HANDLE_PREFIX)
    || !projectScopeId
    || !normalizedThreadId
    || !normalizedTurnId
  ) {
    return buildUnavailableRetrievalResult()
  }

  const rootPath = resolveToolResultSpilloverRoot(userDataPath)
  const policy = resolveToolResultSpilloverRetentionPolicy(retentionPolicy)
  const normalizedNow = Number.isFinite(Number(now)) ? Number(now) : Date.now()
  let entries = []
  try {
    entries = listToolResultSpilloverEntries(rootPath)
  } catch {
    return buildUnavailableRetrievalResult()
  }

  let record = null
  for (const entry of entries) {
    try {
      const candidate = JSON.parse(fs.readFileSync(entry.entryPath, 'utf8'))
      if (String(candidate?.handle || '').trim() === normalizedHandle) {
        record = candidate
        break
      }
    } catch {
      // Invalid or concurrently removed entries are unavailable by design.
    }
  }

  const createdAtMs = Date.parse(String(record?.createdAt || ''))
  const scopeMatches = (
    record
    && String(record.kind || '').trim() === 'tool_result_spillover'
    && typeof record.output === 'string'
    && String(record.projectScopeId || '').trim() === projectScopeId
    && normalizeContextId(record.threadId) === normalizedThreadId
    && normalizeContextId(record.turnId) === normalizedTurnId
    && normalizeContextId(record.agentRunId) === normalizeContextId(agentRunId)
    && Number.isFinite(createdAtMs)
    && createdAtMs <= normalizedNow
    && (normalizedNow - createdAtMs <= policy.maxAgeMs || isToolResultScopeActive(record))
  )
  if (!scopeMatches) return buildUnavailableRetrievalResult()
  if (!hasValidSpilloverDigest(record)) return {
    ok: false, code: 'spillover_integrity_mismatch', message: 'The stored tool result failed its integrity check.',
  }

  // Set only by ADDOM when it reads a stored result itself. The model-facing ranged tool never
  // forwards this flag.
  if (completeForCompaction) return { ok: true, content: record.output, provenance: 'verified_spillover_original' }

  const outputPoints = Array.from(record.output)
  const totalChars = outputPoints.length
  const boundedMaxChars = Math.min(
    MAX_RETRIEVAL_CHARS,
    clampPositiveInt(maxChars, DEFAULT_RETRIEVAL_MAX_CHARS),
  )
  const normalizedOffset = Math.min(totalChars, clampNonNegativeInt(offset, 0))
  const normalizedQuery = String(query || '')

  if (normalizedQuery) {
    const queryPoints = Array.from(normalizedQuery).slice(0, 256)
    const matchOffset = findCodePointSequence(outputPoints, queryPoints, normalizedOffset)
    // A miss reads nothing: the text from the offset is still unread, so the result says so
    // and never reads as the end of the output.
    if (matchOffset < 0) {
      const unread = normalizedOffset < totalChars
      return {
        ok: true,
        mode: 'search',
        content: '',
        queryFound: false,
        offset: normalizedOffset,
        totalChars,
        hasMore: unread,
        nextOffset: unread ? normalizedOffset : null,
      }
    }
    const leadingContext = Math.max(0, Math.floor((boundedMaxChars - queryPoints.length) / 2))
    const startOffset = Math.max(0, matchOffset - leadingContext)
    const endOffset = Math.min(totalChars, startOffset + boundedMaxChars)
    return {
      ok: true,
      mode: 'search',
      content: outputPoints.slice(startOffset, endOffset).join(''),
      queryFound: true,
      matchOffset,
      offset: startOffset,
      endOffset,
      totalChars,
      hasMore: endOffset < totalChars,
      nextOffset: endOffset < totalChars ? endOffset : null,
    }
  }

  const endOffset = Math.min(totalChars, normalizedOffset + boundedMaxChars)
  return {
    ok: true,
    mode: 'range',
    content: outputPoints.slice(normalizedOffset, endOffset).join(''),
    offset: normalizedOffset,
    endOffset,
    totalChars,
    hasMore: endOffset < totalChars,
    nextOffset: endOffset < totalChars ? endOffset : null,
  }
}

export function readToolResultSpillover(spilloverPath = '') {
  const targetPath = String(spilloverPath || '').trim()
  if (!targetPath) return null
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    if (String(parsed.kind || '').trim() !== 'tool_result_spillover') return null
    if (!hasValidSpilloverDigest(parsed)) return null
    return parsed
  } catch {
    return null
  }
}
