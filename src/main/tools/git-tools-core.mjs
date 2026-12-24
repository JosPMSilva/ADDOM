import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { readGitCommitIdentity } from './git-tools-identity.mjs'
import {
  findHunkSegmentByLineRange,
  parseUnifiedDiffForSingleFile,
} from './git-unified-diff.mjs'
import { createGitCommandOps } from './git-tools-command-ops.mjs'
import {
  buildAdvancedDetailResult,
  buildDiffResponseBase,
  buildEditorBlockedReason,
  buildFileMutationUnavailable,
  buildNoDiffResult,
  buildTooLargeDetail,
  buildUnsupportedDiffResult,
  readDiffTextForScope,
  resolvePreviewContent,
} from './git-tools-diff-details.mjs'
import { createGitPatchOps } from './git-tools-patch-ops.mjs'
import {
  collectGitStatusEntries,
  findStatusEntryForRepoPath,
  readUntrackedLineStats,
  resolveGitRepoForProject,
} from './git-tools-status.mjs'
import {
  clampInt,
  isGitNotRepositoryError,
  normalizeCommitMessage,
  normalizeFileInputPath,
  normalizeGitScope,
  normalizeLineSelection,
  normalizeNewlines,
  normalizeProjectRoot,
  normalizeRef,
  normalizeRepoPath,
  normalizeRepoPaths,
  runGit,
  runGitInCwd,
} from './git-tools-runtime.mjs'
import {
  findConflictStashes,
  isBinaryWorktreeFile,
  isPdfPath,
  readConflictMarkerLines,
  readConflictStamp,
  readGitOperationState,
  readRebasingBranch,
  readUnmergedStages,
} from './git-tools-operation-state.mjs'
import { resolveGitFileRepo } from './git-tools-file-repo.mjs'

export { resolveGitFileRepo }
export { keepGitConflictSide, markGitResolved } from './git-tools-conflict-actions.mjs'
export { setGitFilesStaged, stageGitAll, stageGitFile, unstageGitAll, unstageGitFile } from './git-tools-stage-actions.mjs'

const MAX_HEADER_UNTRACKED_FILES = 200
// The empty tree, which a repository with no commit yet is compared against (`git hash-object -t tree
// /dev/null` in a sha1 and a sha256 repository).
const EMPTY_TREE = Object.freeze({
  sha1: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  sha256: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321',
})

const inFlightHeaderStatusByRoot = new Map()
const inFlightRepositoryStatusByRoot = new Map()

function coalesceByProjectRoot(inFlightMap, normalizedProjectRoot, run) {
  const key = process.platform === 'win32'
    ? normalizedProjectRoot.toLowerCase()
    : normalizedProjectRoot
  const existing = inFlightMap.get(key)
  if (existing) return existing
  const promise = Promise.resolve()
    .then(run)
    .finally(() => {
      if (inFlightMap.get(key) === promise) inFlightMap.delete(key)
    })
  inFlightMap.set(key, promise)
  return promise
}

// The checked-out branch (during a rebase, the branch being rebased), the short commit id on any
// other detached HEAD, and the revision the working
// tree is compared against: HEAD, or the empty tree before the first commit (where the branch is
// still named, though `rev-parse --abbrev-ref HEAD` fails).
export async function readGitHeadState(cwd) {
  const [symbolicRun, headRun] = await Promise.all([
    runGitInCwd(cwd, ['symbolic-ref', '-q', 'HEAD'], 'symbolic-ref'),
    runGitInCwd(cwd, ['rev-parse', '--verify', '-q', '--short', 'HEAD'], 'rev-parse'),
  ])
  const branch = symbolicRun.ok ? String(symbolicRun.stdout || '').trim().replace(/^refs\/heads\//, '') : ''
  const commit = headRun.ok ? String(headRun.stdout || '').trim() : ''
  if (commit) {
    const named = branch || await readRebasingBranch(cwd)
    return { ok: true, branch: named || commit, detached: !named, base: 'HEAD' }
  }
  // Unborn repo (no commits yet) or not a git repository: inspect object format once.
  const formatRun = await runGitInCwd(cwd, ['rev-parse', '--show-object-format'], 'rev-parse')
  if (!formatRun.ok) {
    return isGitNotRepositoryError(formatRun.error)
      ? { ok: false, error: 'not_a_git_repository' }
      : { ok: false, error: 'git_error', message: formatRun.error }
  }
  const format = String(formatRun.stdout || '').trim()
  return { ok: true, branch, detached: false, base: EMPTY_TREE[format] || EMPTY_TREE.sha1 }
}

export async function readGitHeadBranch(cwd) {
  const symbolicRun = await runGitInCwd(cwd, ['symbolic-ref', '-q', 'HEAD'], 'symbolic-ref')
  const branch = symbolicRun.ok ? String(symbolicRun.stdout || '').trim().replace(/^refs\/heads\//, '') : ''
  if (branch) return { ok: true, branch, detached: false }
  const headRun = await runGitInCwd(cwd, ['rev-parse', '--verify', '-q', '--short', 'HEAD'], 'rev-parse')
  const commit = headRun.ok ? String(headRun.stdout || '').trim() : ''
  const rebasing = await readRebasingBranch(cwd)
  return { ok: true, branch: rebasing || commit, detached: Boolean(commit) && !rebasing }
}

export async function getGitHeaderStatus(projectRoot) {
  const normalizedProjectRoot = normalizeProjectRoot(projectRoot)
  return coalesceByProjectRoot(inFlightHeaderStatusByRoot, normalizedProjectRoot, async () => {
    // Run head probe alongside working-tree queries so most repositories need one round of Git calls.
    const [head, headStatRun, untrackedRun, stagedRun] = await Promise.all([
      readGitHeadState(normalizedProjectRoot),
      // Plumbing: porcelain `git diff` rewrites the index to refresh it, even with optional locks off.
      // `-M` finds renames, as `git diff` does by default.
      runGitInCwd(normalizedProjectRoot, ['diff-index', '-M', 'HEAD', '--numstat', '--relative', '-z', '--', '.'], 'diff-index', { protocolOutput: true }),
      runGitInCwd(normalizedProjectRoot, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'], 'ls-files', { protocolOutput: true }),
      runGitInCwd(normalizedProjectRoot, ['diff', '--cached', '--raw', '-z', '--', '.'], 'diff', { protocolOutput: true }),
    ])
    if (!head.ok) return head
    const statRun = head.base === 'HEAD'
      ? headStatRun
      : await runGitInCwd(normalizedProjectRoot, ['diff-index', '-M', head.base, '--numstat', '--relative', '-z', '--', '.'], 'diff-index', { protocolOutput: true })
    // A file another program holds open can stop Git from reading it ("cannot hash"). The branch is
    // still known, so the header keeps it and leaves out the line counts it could not read.
    const numstat = parseNumstatZ(statRun.ok ? statRun.stdout : '')
    // `git diff` leaves out new files not yet added to Git; count their lines too, so the header
    // agrees with Files changed. Paths are relative to the project folder (the command cwd).
    const untrackedPaths = untrackedRun.ok
      ? String(untrackedRun.stdout || '').split('\0').filter(Boolean).slice(0, MAX_HEADER_UNTRACKED_FILES)
      : []
    const [untrackedStats, changedStats] = await Promise.all([
      readUntrackedLineStats(
        normalizedProjectRoot,
        untrackedPaths.map((repoRelativePath) => ({ isUntracked: true, repoRelativePath })),
        { includeFileMeta: true },
      ),
      Promise.all(numstat.paths.slice(0, MAX_HEADER_UNTRACKED_FILES).map(async (relativePath) => {
        try {
          const info = await fs.stat(path.join(normalizedProjectRoot, relativePath))
          return `${info.mtimeMs}:${info.size}`
        } catch {
          return '-'
        }
      })),
    ])
    let untrackedAdded = 0
    for (const stat of untrackedStats.values()) if (!stat.isBinary) untrackedAdded += Number(stat.addedLines) || 0
    const stamp = await buildHeaderStamp({
      changedStats,
      stagedRun,
      projectRoot: normalizedProjectRoot,
      untrackedPaths,
      untrackedStats,
    })
    return {
      ok: true,
      branch: head.branch,
      detached: head.detached,
      added: numstat.added + untrackedAdded,
      removed: numstat.removed,
      // Lets an open Git panel tell an edit apart from one of the same size in another file.
      files: numstat.paths.length + untrackedPaths.length,
      stamp,
    }
  })
}

// `git diff --numstat -z`: "added<TAB>removed<TAB>path<NUL>", or for a rename an empty path followed
// by "old<NUL>new<NUL>". A binary file counts "-" for both.
export function parseNumstatZ(stdout = '') {
  const fields = String(stdout || '').split('\0')
  const result = { added: 0, removed: 0, paths: [] }
  for (let index = 0; index < fields.length; index += 1) {
    const match = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(fields[index])
    if (!match) continue
    let changedPath = match[3]
    if (!changedPath) {
      changedPath = fields[index + 2] || ''
      index += 2
    }
    if (!isPdfPath(changedPath)) {
      result.added += Number(match[1]) || 0
      result.removed += Number(match[2]) || 0
    }
    if (changedPath) result.paths.push(changedPath)
  }
  return result
}

// What the counts miss. Staging: the staged blobs (`diff --cached --raw`). The index file itself
// can't be used, because `git status` rewrites it on every full refresh. A same-size edit: the
// changed and new files' modified times. Reuses metadata already read during untracked line counting.
async function buildHeaderStamp({ changedStats, stagedRun, projectRoot, untrackedPaths, untrackedStats }) {
  const untrackedMeta = await Promise.all(untrackedPaths.map(async (relativePath) => {
    const cached = untrackedStats.get(relativePath)
    if (cached && Number.isFinite(cached.mtimeMs) && Number.isFinite(cached.size)) {
      return `${cached.mtimeMs}:${cached.size}`
    }
    try {
      const info = await fs.stat(path.join(projectRoot, relativePath))
      return `${info.mtimeMs}:${info.size}`
    } catch {
      return '-'
    }
  }))
  return createHash('sha1')
    .update(stagedRun.ok ? String(stagedRun.stdout || '') : '')
    .update('\0')
    .update([...changedStats, ...untrackedMeta].join('|'))
    .digest('hex').slice(0, 16)
}

// Each conflicted entry carries the lines of its leftover markers; none left means it is ready to
// mark resolved. One `diff --check` over the conflicted paths, only when there are any.
async function withConflictMarkers(repoRoot, entries = [], stages = new Map()) {
  const conflicted = entries.filter((entry) => entry.isConflicted)
  if (conflicted.length === 0) return entries
  const markers = await readConflictMarkerLines(repoRoot, conflicted.map((entry) => entry.repoRelativePath))
  if (!markers.ok) return entries
  // Git finds no markers in a binary file, so a file without markers says whether it is binary:
  // such a conflict is never "ready", it is a choice of side.
  return Promise.all(entries.map(async (entry) => {
    if (!entry.isConflicted) return entry
    const conflictMarkerLines = markers.byPath.get(entry.repoRelativePath) || []
    const conflictBinary = conflictMarkerLines.length === 0
      && await isBinaryWorktreeFile(path.join(repoRoot, ...entry.repoRelativePath.split('/')))
    const conflictStamp = await readConflictStamp(repoRoot, entry.repoRelativePath, stages)
    return { ...entry, conflictMarkerLines, conflictBinary, conflictStamp }
  }))
}

// A conflicted stash pop or apply writes no state file; its markers name the sides "Updated
// upstream" and "Stashed changes" (git-stash). Other stateless conflicts (checkout -m,
// apply --3way) use other labels, so they are not offered a stash drop.
async function readStashPopEvidence(repoRoot, entries = []) {
  const marked = entries.find((entry) => entry.isConflicted && entry.conflictMarkerLines?.length > 0)
  if (!marked) return false
  try {
    const text = await fs.readFile(path.join(repoRoot, ...marked.repoRelativePath.split('/')), 'utf8')
    return /^>{7} Stashed changes\r?$/m.test(text)
  } catch {
    return false
  }
}

export async function getGitRepositoryStatus(projectRoot) {
  const normalizedProjectRoot = normalizeProjectRoot(projectRoot)
  return coalesceByProjectRoot(inFlightRepositoryStatusByRoot, normalizedProjectRoot, async () => {
    const [repoInfo, head, commitIdentity, statusRun] = await Promise.all([
      resolveGitRepoForProject(normalizedProjectRoot),
      readGitHeadBranch(normalizedProjectRoot),
      readGitCommitIdentity(normalizedProjectRoot),
      runGitInCwd(
        normalizedProjectRoot,
        ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
        'status',
        { protocolOutput: true },
      ),
    ])
    if (!repoInfo.ok) return repoInfo
    if (!repoInfo.insideWorkTree) {
      return {
        ok: true,
        status: 'no_repo',
        repoRoot: '',
        projectRoot: repoInfo.projectRoot,
        branch: '',
        entries: [],
        totals: {
          staged: 0,
          unstaged: 0,
          conflicted: 0,
          unsupported: 0,
        },
      }
    }

    const branch = head.ok ? head.branch : ''
    const [result, operation] = await Promise.all([
      collectGitStatusEntries(normalizedProjectRoot, repoInfo, { statusRun }),
      readGitOperationState(repoInfo.repoRoot, { currentBranch: branch }),
    ])
    if (!result.ok) return result
    const stages = result.entries.some((entry) => entry.isConflicted) ? await readUnmergedStages(repoInfo.repoRoot) : new Map()
    const entries = await withConflictMarkers(repoInfo.repoRoot, result.entries, stages)
    if (operation.kind === 'none') {
      operation.stashPop = await readStashPopEvidence(repoInfo.repoRoot, entries)
      operation.stashIds = operation.stashPop ? await findConflictStashes(repoInfo.repoRoot, stages) : []
    }
    return {
      ok: true,
      status: 'ok',
      repoRoot: repoInfo.repoRoot,
      projectRoot: repoInfo.projectRoot,
      branch,
      detached: head.ok && head.detached,
      entries,
      totals: result.totals,
      operation,
      commitIdentity,
    }
  })
}

export async function getGitFileDiff(projectRoot, input = {}) {
  const filePath = normalizeFileInputPath(input?.filePath || input?.path || '')
  const scope = normalizeGitScope(input?.scope || 'unstaged')
  const repoInfo = await resolveGitFileRepo(projectRoot, filePath)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) {
    return {
      ok: true,
      scope,
      status: 'no_repo',
      insideWorkTree: false,
      repoRoot: '',
      relativePath: '',
      projectRelativePath: repoInfo.projectRelativePath,
      absolutePath: repoInfo.absolutePath,
      hasDiff: false,
      dirtyBufferBlocked: false,
      editorRenderable: false,
      editorBlockedReason: 'no_repo',
      unsupportedReason: '',
      hunks: [],
      hunkCount: 0,
      addedLineCount: 0,
      deletedLineCount: 0,
      rawDiff: '',
      fileStatus: null,
    }
  }

  const statusResult = await collectGitStatusEntries(projectRoot, repoInfo)
  if (!statusResult.ok) return statusResult
  const fileStatus = findStatusEntryForRepoPath(statusResult.entries, repoInfo.relativePath)

  if (fileStatus?.inlineUnsupportedReason || fileStatus?.unsupportedReason) {
    const detailResult = await buildAdvancedDetailResult(repoInfo, fileStatus, scope)
    if (detailResult) return detailResult
    const reason = String(fileStatus?.inlineUnsupportedReason || fileStatus?.unsupportedReason || 'unsupported_diff_type')
    return buildUnsupportedDiffResult(repoInfo, scope, fileStatus, reason)
  }

  const diffRun = await readDiffTextForScope(repoInfo, fileStatus, scope)
  // A cut diff cannot be read, so the card says the change is too large to show.
  if (diffRun.truncated) return buildTooLargeDetail(repoInfo, fileStatus, scope)
  if (!diffRun.ok) {
    return {
      ok: false,
      error: 'git_diff_failed',
      message: diffRun.error,
    }
  }

  const parsed = parseUnifiedDiffForSingleFile(diffRun.stdout)
  if (!parsed.ok) return parsed

  if (parsed.status === 'no_diff') {
    const noDiffResult = buildNoDiffResult(repoInfo, scope, fileStatus)
    const blockedReason = buildEditorBlockedReason(scope, fileStatus)
    if (blockedReason) {
      noDiffResult.editorRenderable = false
      noDiffResult.editorBlockedReason = blockedReason
    }
    return noDiffResult
  }

  if (parsed.status === 'unsupported') {
    const reason = fileStatus?.inlineUnsupportedReason || parsed.unsupportedReason || 'unsupported_diff_type'
    return buildUnsupportedDiffResult(repoInfo, scope, fileStatus, reason, parsed.rawText)
  }

  const editorBlockedReason = buildEditorBlockedReason(scope, fileStatus)
  const usesIndexPreview = scope === 'staged'
    && fileStatus?.hasStagedChanges
    && fileStatus?.hasUnstagedChanges
  const preview = usesIndexPreview
    ? await resolvePreviewContent(repoInfo.repoRoot, 'index', repoInfo.relativePath, repoInfo.absolutePath)
    : { contentSource: 'worktree', previewContent: '' }
  const result = {
    ...buildDiffResponseBase(repoInfo, scope, fileStatus),
    status: 'ok',
    hasDiff: parsed.hunks.length > 0,
    unsupportedReason: '',
    hunks: parsed.hunks,
    hunkCount: parsed.hunkCount,
    addedLineCount: parsed.addedLineCount,
    deletedLineCount: parsed.deletedLineCount,
    rawDiff: parsed.rawText,
    contentSource: preview.contentSource,
    previewContent: preview.previewContent,
    previewReadOnly: usesIndexPreview,
    previewNotice: usesIndexPreview
      ? 'Showing staged content from the git index. The live editor buffer may differ because unstaged changes still exist.'
      : '',
  }
  if (editorBlockedReason) {
    result.editorRenderable = false
    result.editorBlockedReason = editorBlockedReason
  }
  return result
}

const {
  findGitDiffHunkById,
  findGitDiffSegmentByRange,
  mutateGitPatch,
} = createGitPatchOps({
  findHunkSegmentByLineRange,
  getGitFileDiff,
  normalizeFileInputPath,
  normalizeGitScope,
  normalizeLineSelection,
  runGitInCwd,
})

export async function stageGitHunk(projectRoot, input = {}) {
  return mutateGitPatch(projectRoot, input, {
    resolvePatchTarget(fileDiff, mutationInput) {
      const hunkId = String(mutationInput?.hunkId || '').trim()
      if (!hunkId) {
        return { patchText: '', error: 'missing_hunk_id', message: 'A hunk id is required.' }
      }
      const hunk = findGitDiffHunkById(fileDiff, hunkId)
      if (!hunk) {
        return { patchText: '', error: 'stale_hunk', message: 'The selected hunk no longer matches the file on disk.' }
      }
      return { patchText: hunk.patchText, hunkId: hunk.id }
    },
    validateArgs: ['--check', '--cached', '--'],
    applyArgs: ['--cached', '--'],
    fallbackError: 'stage_hunk_failed',
  })
}

export async function discardGitHunk(projectRoot, input = {}) {
  return mutateGitPatch(projectRoot, input, {
    resolvePatchTarget(fileDiff, mutationInput) {
      const hunkId = String(mutationInput?.hunkId || '').trim()
      if (!hunkId) {
        return { patchText: '', error: 'missing_hunk_id', message: 'A hunk id is required.' }
      }
      const hunk = findGitDiffHunkById(fileDiff, hunkId)
      if (!hunk) {
        return { patchText: '', error: 'stale_hunk', message: 'The selected hunk no longer matches the file on disk.' }
      }
      return { patchText: hunk.patchText, hunkId: hunk.id }
    },
    validateArgs: ['--check', '-R', '--'],
    applyArgs: ['-R', '--'],
    fallbackError: 'discard_hunk_failed',
  })
}

export async function unstageGitHunk(projectRoot, input = {}) {
  return mutateGitPatch(projectRoot, { ...input, scope: 'staged' }, {
    resolvePatchTarget(fileDiff, mutationInput) {
      const hunkId = String(mutationInput?.hunkId || '').trim()
      if (!hunkId) {
        return { patchText: '', error: 'missing_hunk_id', message: 'A hunk id is required.' }
      }
      const hunk = findGitDiffHunkById(fileDiff, hunkId)
      if (!hunk) {
        return { patchText: '', error: 'stale_hunk', message: 'The selected hunk no longer matches the staged diff.' }
      }
      return { patchText: hunk.patchText, hunkId: hunk.id }
    },
    validateArgs: ['--check', '-R', '--cached', '--'],
    applyArgs: ['-R', '--cached', '--'],
    fallbackError: 'unstage_hunk_failed',
  })
}

const DISCARDABLE_UNSTAGED_KINDS = new Set(['modified', 'deleted', 'type_changed'])

export async function restoreGitFile(projectRoot, input = {}) {
  const filePath = normalizeFileInputPath(input?.filePath || input?.path || '')
  const repoInfo = await resolveGitFileRepo(projectRoot, filePath)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) {
    return buildFileMutationUnavailable('no_repo', 'The selected file is not inside a git repository.')
  }

  const statusResult = await collectGitStatusEntries(projectRoot, repoInfo)
  if (!statusResult.ok) return statusResult
  const fileStatus = findStatusEntryForRepoPath(statusResult.entries, repoInfo.relativePath)
  if (!fileStatus) {
    return buildFileMutationUnavailable('no_file_change', 'The selected file has no Source Control entry.')
  }
  if (fileStatus.isConflicted) {
    return buildFileMutationUnavailable('merge_conflict', 'Restore file is not available for unmerged paths.')
  }
  // Puts the file back as the index has it: an unstaged edit, deletion or type change is dropped.
  if (!DISCARDABLE_UNSTAGED_KINDS.has(fileStatus.unstagedKind)) {
    return buildFileMutationUnavailable('restore_file_not_available', 'Discard changes is available only for unstaged changes to tracked files.')
  }

  const restoreRun = await runGitInCwd(repoInfo.repoRoot, ['--literal-pathspecs', 'restore', '--worktree', '--', repoInfo.relativePath], 'restore')
  if (!restoreRun.ok) {
    return {
      ok: false,
      error: 'restore_file_failed',
      message: restoreRun.error,
    }
  }

  return {
    ok: true,
    status: 'ok',
    action: 'restore_file',
    scope: 'unstaged',
    filePath: repoInfo.projectRelativePath,
    repoRoot: repoInfo.repoRoot,
    relativePath: repoInfo.relativePath,
  }
}

export async function stageGitLines(projectRoot, input = {}) {
  return mutateGitPatch(projectRoot, { ...input, scope: 'unstaged' }, {
    resolvePatchTarget(fileDiff, mutationInput) {
      const resolved = findGitDiffSegmentByRange(fileDiff, mutationInput)
      if (!resolved.segment) {
        return { patchText: '', error: resolved.error, message: resolved.message }
      }
      return {
        patchText: resolved.segment.patchText,
        hunkId: String(mutationInput?.hunkId || '').trim(),
        segmentId: resolved.segment.id,
        startLine: resolved.segment.selectableLineStart,
        endLine: resolved.segment.selectableLineEnd,
      }
    },
    validateArgs: ['--check', '--cached', '--'],
    applyArgs: ['--cached', '--'],
    fallbackError: 'stage_lines_failed',
  })
}

export async function discardGitLines(projectRoot, input = {}) {
  return mutateGitPatch(projectRoot, { ...input, scope: 'unstaged' }, {
    resolvePatchTarget(fileDiff, mutationInput) {
      const resolved = findGitDiffSegmentByRange(fileDiff, mutationInput)
      if (!resolved.segment) {
        return { patchText: '', error: resolved.error, message: resolved.message }
      }
      return {
        patchText: resolved.segment.patchText,
        hunkId: String(mutationInput?.hunkId || '').trim(),
        segmentId: resolved.segment.id,
        startLine: resolved.segment.selectableLineStart,
        endLine: resolved.segment.selectableLineEnd,
      }
    },
    validateArgs: ['--check', '-R', '--'],
    applyArgs: ['-R', '--'],
    fallbackError: 'discard_lines_failed',
  })
}

export async function unstageGitLines(projectRoot, input = {}) {
  return mutateGitPatch(projectRoot, { ...input, scope: 'staged' }, {
    resolvePatchTarget(fileDiff, mutationInput) {
      const resolved = findGitDiffSegmentByRange(fileDiff, mutationInput)
      if (!resolved.segment) {
        return { patchText: '', error: resolved.error, message: resolved.message }
      }
      return {
        patchText: resolved.segment.patchText,
        hunkId: String(mutationInput?.hunkId || '').trim(),
        segmentId: resolved.segment.id,
        startLine: resolved.segment.selectableLineStart,
        endLine: resolved.segment.selectableLineEnd,
      }
    },
    validateArgs: ['--check', '-R', '--cached', '--'],
    applyArgs: ['-R', '--cached', '--'],
    fallbackError: 'unstage_lines_failed',
  })
}

const {
  commitGitStaged,
  gitCheckoutFile,
  gitCommit,
  gitDiff,
  gitLog,
  gitStatus,
} = createGitCommandOps({
  clampInt,
  normalizeCommitMessage,
  normalizeRef,
  normalizeRepoPath,
  normalizeRepoPaths,
  normalizeNewlines,
  runGit,
})

export {
  commitGitStaged,
  gitCheckoutFile,
  gitCommit,
  gitDiff,
  gitLog,
  gitStatus,
}
