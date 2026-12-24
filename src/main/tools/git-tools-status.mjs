import fs from 'node:fs/promises'
import path from 'node:path'
import {
  canonicalizeExistingPath,
  isGitNotRepositoryError,
  normalizeGitScope,
  normalizeNewlines,
  normalizeProjectRoot,
  normalizeStatusPath,
  projectRelativePathFromRepoPath,
  runGitInCwd,
} from './git-tools-runtime.mjs'
import { isPdfPath, readConflictKind } from './git-tools-operation-state.mjs'

const NULL_DEVICE_PATH = '/dev/null'

function readScopedStatusKind(code = '') {
  const normalized = String(code || ' ').slice(0, 1)
  switch (normalized) {
    case 'M': return 'modified'
    case 'A': return 'added'
    case 'D': return 'deleted'
    case 'R': return 'renamed'
    case 'C': return 'copied'
    case 'T': return 'type_changed'
    case 'U': return 'unmerged'
    case '?': return 'untracked'
    case '!': return 'ignored'
    default: return 'none'
  }
}

function buildStatusKey(entry = {}) {
  const pathPart = String(entry.repoRelativePath || '').trim()
  const previousPart = String(entry.previousRepoRelativePath || '').trim()
  return `${pathPart}::${previousPart}`
}

export async function resolveGitRepoForProject(projectRoot) {
  const normalizedProjectRoot = normalizeProjectRoot(projectRoot)
  const probeRun = await runGitInCwd(normalizedProjectRoot, ['rev-parse', '--show-toplevel'], 'rev-parse')
  if (!probeRun.ok) {
    if (isGitNotRepositoryError(probeRun.error)) {
      return {
        ok: true,
        insideWorkTree: false,
        repoRoot: '',
        projectRoot: normalizedProjectRoot,
      }
    }
    return {
      ok: false,
      error: 'git_repo_probe_failed',
      message: probeRun.error,
    }
  }

  const [canonicalProjectRoot, canonicalRepoRoot] = await Promise.all([
    canonicalizeExistingPath(normalizedProjectRoot),
    canonicalizeExistingPath(String(probeRun.stdout || '').trim()),
  ])
  return {
    ok: true,
    insideWorkTree: true,
    repoRoot: canonicalRepoRoot,
    projectRoot: canonicalProjectRoot,
  }
}

function parsePorcelainStatusOutput(output = '') {
  const parts = String(output || '').split('\0')
  const entries = []

  for (let index = 0; index < parts.length; index += 1) {
    const rawEntry = parts[index]
    if (!rawEntry || rawEntry.length < 3) continue

    const stagedCode = rawEntry[0]
    const unstagedCode = rawEntry[1]
    const repoRelativePath = normalizeStatusPath(rawEntry.slice(3))
    let previousRepoRelativePath = ''

    if ((stagedCode === 'R' || stagedCode === 'C') && parts[index + 1]) {
      previousRepoRelativePath = normalizeStatusPath(parts[index + 1])
      index += 1
    }

    entries.push({
      stagedCode,
      unstagedCode,
      repoRelativePath,
      previousRepoRelativePath,
      isUntracked: stagedCode === '?' && unstagedCode === '?',
      isIgnored: stagedCode === '!' && unstagedCode === '!',
      // Git's seven unmerged pairs (git-status, "Short Format"); AD is a staged add since deleted.
      conflictKind: readConflictKind(stagedCode, unstagedCode),
      isConflicted: readConflictKind(stagedCode, unstagedCode) !== '',
      isRenamed: stagedCode === 'R' || unstagedCode === 'R',
      isCopied: stagedCode === 'C' || unstagedCode === 'C',
    })
  }

  return entries
}

function parseNumstatLineStatsZ(output = '') {
  const statsByPath = new Map()
  const fields = String(output || '').split('\0')
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index]
    if (!field) continue
    const match = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(field)
    if (!match) continue

    let pathPart = normalizeStatusPath(match[3])
    let previousPathPart = ''
    if (!pathPart) {
      previousPathPart = normalizeStatusPath(fields[index + 1] || '')
      pathPart = normalizeStatusPath(fields[index + 2] || '')
      index += 2
    }
    if (!pathPart && !previousPathPart) continue

    const isBinary = match[1] === '-' || match[2] === '-' || isPdfPath(pathPart || previousPathPart)
    const nextStats = {
      addedLines: isBinary ? 0 : Math.max(0, Number(match[1] || 0) || 0),
      deletedLines: isBinary ? 0 : Math.max(0, Number(match[2] || 0) || 0),
      isBinary,
    }
    if (pathPart) statsByPath.set(pathPart, nextStats)
    if (previousPathPart && !statsByPath.has(previousPathPart)) {
      statsByPath.set(previousPathPart, nextStats)
    }
  }
  return statsByPath
}

function parseSubmodulePaths(output = '') {
  const submodulePaths = new Set()
  const lines = normalizeNewlines(output).split('\n')
  for (const line of lines) {
    const trimmed = String(line || '').trim()
    if (!trimmed) continue
    const [meta, ...rest] = trimmed.split('\t')
    const repoRelativePath = normalizeStatusPath(rest.join('\t'))
    if (!repoRelativePath) continue
    if (String(meta || '').startsWith('160000 ')) {
      submodulePaths.add(repoRelativePath)
    }
  }
  return submodulePaths
}

function parseLsFilesStageOutput(output = '') {
  const entries = []
  const lines = normalizeNewlines(output).split('\n')
  for (const line of lines) {
    const trimmed = String(line || '').trim()
    if (!trimmed) continue
    const match = trimmed.match(/^(\d{6}) ([0-9a-f]{40}) (\d)\t(.+)$/i)
    if (!match) continue
    entries.push({
      mode: match[1],
      oid: match[2],
      stage: Number(match[3]),
      repoRelativePath: normalizeStatusPath(match[4]),
    })
  }
  return entries
}

export async function readStageEntriesForRepoPath(repoRoot, repoRelativePath = '') {
  const normalizedPath = String(repoRelativePath || '').trim()
  if (!normalizedPath) return []
  const run = await runGitInCwd(repoRoot, ['ls-files', '--stage', '--', normalizedPath], 'ls-files')
  if (!run.ok) return []
  return parseLsFilesStageOutput(run.stdout)
}

export async function readGitBlobContent(repoRoot, spec = '') {
  const normalizedSpec = String(spec || '').trim()
  if (!normalizedSpec) return { ok: false, error: 'missing_blob_spec', message: 'A git blob spec is required.' }
  const run = await runGitInCwd(repoRoot, ['show', normalizedSpec], 'show')
  if (!run.ok) {
    return {
      ok: false,
      error: 'git_show_failed',
      message: run.error,
    }
  }
  return {
    ok: true,
    content: normalizeNewlines(String(run.stdout || '')),
  }
}

export async function readWorktreeFileContent(absolutePath = '') {
  try {
    const content = await fs.readFile(String(absolutePath || ''), 'utf8')
    return {
      ok: true,
      content: normalizeNewlines(content),
    }
  } catch (error) {
    return {
      ok: false,
      error: 'file_read_failed',
      message: String(error?.message || error || 'file_read_failed'),
    }
  }
}

export function buildUntrackedFileDiffText(repoRelativePath = '', content = '') {
  const normalizedPath = String(repoRelativePath || '').replace(/\\/g, '/').trim()
  const normalizedContent = normalizeNewlines(String(content || ''))
  if (!normalizedPath || !normalizedContent) return ''

  const lines = normalizedContent.endsWith('\n')
    ? normalizedContent.slice(0, -1).split('\n')
    : normalizedContent.split('\n')
  const lineCount = lines.length
  if (lineCount === 0) return ''

  return [
    `diff --git a/${normalizedPath} b/${normalizedPath}`,
    'new file mode 100644',
    'index 00000000..00000000',
    `--- ${NULL_DEVICE_PATH}`,
    `+++ b/${normalizedPath}`,
    `@@ -0,0 +1,${lineCount} @@`,
    ...lines.map((line) => `+${line}`),
    ...(normalizedContent.endsWith('\n') ? [] : ['\\ No newline at end of file']),
  ].join('\n')
}

export async function statWorktreeFile(absolutePath = '') {
  try {
    const stat = await fs.stat(String(absolutePath || ''))
    return {
      ok: true,
      size: Number(stat.size || 0) || 0,
      isFile: stat.isFile?.() === true,
      isDirectory: stat.isDirectory?.() === true,
    }
  } catch {
    return {
      ok: false,
      size: 0,
      isFile: false,
      isDirectory: false,
    }
  }
}

async function pathExists(inputPath = '') {
  try {
    await fs.stat(String(inputPath || ''))
    return true
  } catch {
    return false
  }
}

export async function resolveExistingGitProbeCwd(projectRoot, absolutePath = '') {
  const boundary = normalizeProjectRoot(projectRoot)
  let current = path.dirname(path.resolve(String(absolutePath || boundary)))

  while (true) {
    const relativeToBoundary = path.relative(boundary, current)
    if (relativeToBoundary.startsWith('..') || path.isAbsolute(relativeToBoundary)) {
      return boundary
    }
    if (await pathExists(current)) return current
    if (current === boundary) return boundary
    const parent = path.dirname(current)
    if (parent === current) return boundary
    current = parent
  }
}

export async function readSubmoduleStatusSummary(repoRoot, repoRelativePath = '') {
  const normalizedPath = String(repoRelativePath || '').trim()
  if (!normalizedPath) return null
  const run = await runGitInCwd(repoRoot, ['submodule', 'status', '--', normalizedPath], 'submodule')
  if (!run.ok) return null
  const line = String(run.stdout || '').trim().split('\n')[0] || ''
  const match = line.match(/^([ +\-U]?)([0-9a-f]{40})\s+([^\s]+)(?:\s+\((.+)\))?$/i)
  if (!match) return null
  const prefix = match[1] || ' '
  return {
    path: normalizeStatusPath(match[3]),
    oid: match[2],
    summary: String(match[4] || '').trim(),
    statusPrefix: prefix,
    isDirty: prefix === '+',
    isUninitialized: prefix === '-',
    hasMergeConflict: prefix === 'U',
  }
}

const UNTRACKED_STAT_CONCURRENCY = 16

async function readSubmodulePathSet(repoRoot, repoPaths = []) {
  const normalizedPaths = Array.isArray(repoPaths) ? repoPaths.filter(Boolean) : []
  if (normalizedPaths.length === 0) return new Set()
  const run = await runGitInCwd(repoRoot, ['ls-files', '--stage', '--', ...normalizedPaths], 'ls-files')
  if (!run.ok) return new Set()
  return parseSubmodulePaths(run.stdout)
}

async function readScopedNumstatMap(repoRoot, scope, repoPaths = []) {
  const normalizedPaths = Array.isArray(repoPaths) ? repoPaths.filter(Boolean) : []
  if (normalizedPaths.length === 0) return new Map()
  const args = ['diff', '--numstat', '-z']
  if (normalizeGitScope(scope) === 'staged') args.push('--cached')
  args.push('--', ...normalizedPaths)
  const run = await runGitInCwd(repoRoot, args, 'diff', { protocolOutput: true })
  if (!run.ok) return new Map()
  return parseNumstatLineStatsZ(run.stdout)
}

// A new file too large to read whole is counted in pieces, so the totals include it.
const MAX_COUNTED_FILE_BYTES = 64 * 1024 * 1024
// The header reads the status again and again; an unchanged large file is counted once.
const largeFileCounts = new Map()
const MAX_LARGE_FILE_COUNTS = 200

async function countLargeFileLines(handle, size) {
  const buffer = Buffer.alloc(256 * 1024)
  let position = 0
  let lines = 0
  let last = 0
  while (position < size) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - position), position)
    if (!bytesRead) return null // The file shrank while it was read.
    if (position === 0 && buffer.subarray(0, Math.min(bytesRead, 8000)).includes(0)) return { addedLines: 0, isBinary: true }
    for (let at = buffer.indexOf(10); at >= 0 && at < bytesRead; at = buffer.indexOf(10, at + 1)) lines += 1
    last = buffer[bytesRead - 1]
    position += bytesRead
  }
  return { addedLines: last === 10 ? lines : lines + 1, isBinary: false }
}

export async function readUntrackedLineStats(repoRoot, entries, { includeFileMeta = false } = {}) {
  const stats = new Map()
  const maxBytes = 2 * 1024 * 1024
  const untracked = []
  for (const entry of entries || []) {
    if (entry?.isUntracked) untracked.push(entry)
  }
  if (untracked.length === 0) return stats

  let nextIndex = 0
  const worker = async () => {
    while (nextIndex < untracked.length) {
      const entry = untracked[nextIndex]
      nextIndex += 1
      const absolutePath = path.join(repoRoot, entry.repoRelativePath)
      let handle = null
      try {
        const stat = await fs.lstat(absolutePath)
        if (stat.isSymbolicLink()) {
          stats.set(entry.repoRelativePath, { addedLines: 1, deletedLines: 0, isBinary: false })
          continue
        }
        if (!stat.isFile() || stat.size > MAX_COUNTED_FILE_BYTES) continue
        if (stat.size === 0) {
          stats.set(entry.repoRelativePath, includeFileMeta
            ? { addedLines: 0, deletedLines: 0, isBinary: false, mtimeMs: stat.mtimeMs, size: 0 }
            : { addedLines: 0, deletedLines: 0, isBinary: false })
          continue
        }
        if (isPdfPath(absolutePath)) {
          stats.set(entry.repoRelativePath, {
            addedLines: 0, deletedLines: 0, isBinary: true, ...(includeFileMeta ? { mtimeMs: stat.mtimeMs, size: stat.size } : {}),
          })
          continue
        }
        handle = await fs.open(absolutePath, 'r')
        if (stat.size > maxBytes) {
          const key = `${stat.mtimeMs}:${stat.size}`
          const known = largeFileCounts.get(absolutePath)
          const counted = known?.key === key ? known.counted : await countLargeFileLines(handle, stat.size)
          largeFileCounts.delete(absolutePath)
          if (counted) largeFileCounts.set(absolutePath, { key, counted })
          if (largeFileCounts.size > MAX_LARGE_FILE_COUNTS) largeFileCounts.delete(largeFileCounts.keys().next().value)
          if (counted) {
            stats.set(entry.repoRelativePath, {
              ...counted, deletedLines: 0, ...(includeFileMeta ? { mtimeMs: stat.mtimeMs, size: stat.size } : {}),
            })
          }
          continue
        }
        const buffer = Buffer.alloc(Math.min(stat.size + 1, maxBytes + 1))
        let length = 0
        while (length < buffer.length) {
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length)
          if (!bytesRead) break
          length += bytesRead
        }
        if (length > stat.size) continue // The file changed while the status was collected.
        const bytes = buffer.subarray(0, length)
        const isBinary = bytes.subarray(0, 8000).includes(0)
        const content = isBinary ? '' : normalizeNewlines(bytes.toString('utf8'))
        const addedLines = content ? content.split('\n').length - (content.endsWith('\n') ? 1 : 0) : 0
        stats.set(entry.repoRelativePath, includeFileMeta
          ? { addedLines, deletedLines: 0, isBinary, mtimeMs: stat.mtimeMs, size: stat.size }
          : { addedLines, deletedLines: 0, isBinary })
      } catch {
        // A concurrently removed, unreadable or large file has no trustworthy line count.
      } finally {
        await handle?.close().catch(() => {})
      }
    }
  }

  const workerCount = Math.min(UNTRACKED_STAT_CONCURRENCY, untracked.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return stats
}

export async function collectGitStatusEntries(projectRoot, repoInfo, { statusRun: precomputedStatusRun = null } = {}) {
  const statusRun = precomputedStatusRun || await runGitInCwd(
    repoInfo.repoRoot,
    ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
    'status',
    { protocolOutput: true },
  )
  if (!statusRun.ok) {
    return {
      ok: false,
      error: 'git_status_failed',
      message: statusRun.error,
    }
  }

  const rawEntries = parsePorcelainStatusOutput(statusRun.stdout)
    .filter((entry) => entry.isIgnored !== true)

  const scopedEntries = []
  const stagedTrackedPathSet = new Set()
  const unstagedTrackedPathSet = new Set()
  const trackedPathSet = new Set()
  const untrackedEntries = []

  for (const entry of rawEntries) {
    const projectRelativePath = projectRelativePathFromRepoPath(
      repoInfo.projectRoot,
      repoInfo.repoRoot,
      entry.repoRelativePath,
    )
    const previousProjectRelativePath = projectRelativePathFromRepoPath(
      repoInfo.projectRoot,
      repoInfo.repoRoot,
      entry.previousRepoRelativePath,
    )
    if (!projectRelativePath && !previousProjectRelativePath) continue

    const stagedKind = readScopedStatusKind(entry.stagedCode)
    const unstagedKind = readScopedStatusKind(entry.unstagedCode)
    const hasStagedChanges = !entry.isUntracked && stagedKind !== 'none' && stagedKind !== 'ignored'
    const hasUnstagedChanges = entry.isUntracked || (unstagedKind !== 'none' && unstagedKind !== 'ignored')

    scopedEntries.push({
      entry,
      projectRelativePath,
      previousProjectRelativePath,
      stagedKind,
      unstagedKind,
      hasStagedChanges,
      hasUnstagedChanges,
    })

    if (entry.isUntracked) {
      untrackedEntries.push(entry)
    } else {
      if (entry.repoRelativePath) trackedPathSet.add(entry.repoRelativePath)
      if (entry.previousRepoRelativePath) trackedPathSet.add(entry.previousRepoRelativePath)
      if (hasStagedChanges) {
        if (entry.repoRelativePath) stagedTrackedPathSet.add(entry.repoRelativePath)
        if (entry.previousRepoRelativePath) stagedTrackedPathSet.add(entry.previousRepoRelativePath)
      }
      if (hasUnstagedChanges) {
        if (entry.repoRelativePath) unstagedTrackedPathSet.add(entry.repoRelativePath)
        if (entry.previousRepoRelativePath) unstagedTrackedPathSet.add(entry.previousRepoRelativePath)
      }
    }
  }

  const [submodulePaths, stagedNumstat, unstagedNumstat, untrackedStats] = await Promise.all([
    trackedPathSet.size > 0 ? readSubmodulePathSet(repoInfo.repoRoot, [...trackedPathSet]) : Promise.resolve(new Set()),
    stagedTrackedPathSet.size > 0 ? readScopedNumstatMap(repoInfo.repoRoot, 'staged', [...stagedTrackedPathSet]) : Promise.resolve(new Map()),
    unstagedTrackedPathSet.size > 0 ? readScopedNumstatMap(repoInfo.repoRoot, 'unstaged', [...unstagedTrackedPathSet]) : Promise.resolve(new Map()),
    untrackedEntries.length > 0 ? readUntrackedLineStats(repoInfo.repoRoot, untrackedEntries) : Promise.resolve(new Map()),
  ])

  const entries = scopedEntries
    .map(({
      entry,
      projectRelativePath,
      previousProjectRelativePath,
      stagedKind,
      unstagedKind,
      hasStagedChanges,
      hasUnstagedChanges,
    }) => {
      const preferredRepoRelativePath = entry.repoRelativePath || entry.previousRepoRelativePath
      const preferredProjectRelativePath = projectRelativePath || previousProjectRelativePath
      const isSubmodule = submodulePaths.has(entry.repoRelativePath) || submodulePaths.has(entry.previousRepoRelativePath)
      const stagedLineStats = stagedNumstat.get(entry.repoRelativePath)
        || stagedNumstat.get(entry.previousRepoRelativePath)
        || null
      const unstagedLineStats = unstagedNumstat.get(entry.repoRelativePath)
        || unstagedNumstat.get(entry.previousRepoRelativePath)
        || untrackedStats.get(entry.repoRelativePath)
        || null
      const isBinary = stagedLineStats?.isBinary === true
        || unstagedLineStats?.isBinary === true
        || untrackedStats.get(entry.repoRelativePath)?.isBinary === true
      const unsupportedReason = entry.isConflicted
        ? 'merge_conflict'
        : isBinary
          ? 'binary_file'
          : isSubmodule
            ? 'submodule'
            : ''
      const inlineUnsupportedReason = unsupportedReason
        || (entry.isRenamed || entry.isCopied ? 'rename' : '')
        || (stagedKind === 'deleted' || unstagedKind === 'deleted' ? 'deleted_file' : '')

      return {
        key: buildStatusKey({
          repoRelativePath: preferredRepoRelativePath,
          previousRepoRelativePath: entry.previousRepoRelativePath,
        }),
        repoRelativePath: preferredRepoRelativePath,
        previousRepoRelativePath: entry.previousRepoRelativePath,
        projectRelativePath: preferredProjectRelativePath,
        previousProjectRelativePath,
        preferredProjectRelativePath,
        stagedCode: entry.stagedCode,
        unstagedCode: entry.unstagedCode,
        stagedKind,
        unstagedKind,
        hasStagedChanges,
        hasUnstagedChanges,
        isUntracked: entry.isUntracked,
        isIgnored: entry.isIgnored,
        isConflicted: entry.isConflicted,
        conflictKind: entry.conflictKind,
        isRenamed: entry.isRenamed,
        isCopied: entry.isCopied,
        isDeleted: stagedKind === 'deleted' || unstagedKind === 'deleted',
        isBinary,
        isSubmodule,
        unsupportedReason,
        inlineUnsupportedReason,
        stagedAddedLines: Math.max(0, Number(stagedLineStats?.addedLines || 0) || 0),
        stagedDeletedLines: Math.max(0, Number(stagedLineStats?.deletedLines || 0) || 0),
        unstagedAddedLines: Math.max(0, Number(unstagedLineStats?.addedLines || 0) || 0),
        unstagedDeletedLines: Math.max(0, Number(unstagedLineStats?.deletedLines || 0) || 0),
      }
    })
    .filter(Boolean)
    .sort((left, right) => String(left.projectRelativePath || '').localeCompare(String(right.projectRelativePath || '')))

  const totals = entries.reduce((acc, entry) => {
    if (entry.hasStagedChanges) acc.staged += 1
    if (entry.hasUnstagedChanges) acc.unstaged += 1
    if (entry.isConflicted) acc.conflicted += 1
    if (entry.unsupportedReason) acc.unsupported += 1
    return acc
  }, {
    staged: 0,
    unstaged: 0,
    conflicted: 0,
    unsupported: 0,
  })

  return {
    ok: true,
    entries,
    totals,
  }
}

export function findStatusEntryForRepoPath(entries = [], repoRelativePath = '') {
  const normalizedPath = String(repoRelativePath || '').trim()
  if (!normalizedPath) return null
  return entries.find((entry) => (
    entry?.repoRelativePath === normalizedPath
    || entry?.previousRepoRelativePath === normalizedPath
  )) || null
}
