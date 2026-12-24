import { resolveGitFileRepo } from './git-tools-file-repo.mjs'
import { buildFileMutationUnavailable } from './git-tools-diff-details.mjs'
import { collectGitStatusEntries, findStatusEntryForRepoPath, resolveGitRepoForProject } from './git-tools-status.mjs'
import { normalizeFileInputPath, resolveRepoRelativeProjectPath, runGitInCwd, gitSays } from './git-tools-runtime.mjs'

export async function stageGitFile(projectRoot, input = {}) {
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
    return buildFileMutationUnavailable('merge_conflict', 'Stage file is not available for unmerged paths.')
  }

  const pathsToStage = [repoInfo.relativePath]
  let previousRepoRelativePath = ''
  const rawPreviousFilePath = String(input?.previousFilePath || input?.previousPath || '').trim()
  if (fileStatus.isRenamed || fileStatus.isCopied) {
    if (!rawPreviousFilePath) {
      return buildFileMutationUnavailable('missing_previous_file_path', 'Stage rename requires the previous file path.')
    }
    const previousFilePath = normalizeFileInputPath(rawPreviousFilePath)
    const previousTarget = resolveRepoRelativeProjectPath(repoInfo.projectRoot, repoInfo.repoRoot, previousFilePath)
    previousRepoRelativePath = previousTarget.repoRelativePath
    if (!fileStatus.previousRepoRelativePath || fileStatus.previousRepoRelativePath !== previousRepoRelativePath) {
      return buildFileMutationUnavailable('rename_metadata_mismatch', 'Stage rename requires matching previous path metadata.')
    }
    pathsToStage.unshift(previousRepoRelativePath)
  }

  const addRun = await runGitInCwd(repoInfo.repoRoot, ['--literal-pathspecs', 'add', '--all', '--', ...pathsToStage], 'add')
  if (!addRun.ok) {
    return { ok: false, error: 'stage_file_failed', message: gitSays('Git didn\'t stage the file.', addRun) }
  }

  return {
    ok: true,
    status: 'ok',
    action: 'stage_file',
    scope: 'unstaged',
    filePath: repoInfo.projectRelativePath,
    repoRoot: repoInfo.repoRoot,
    relativePath: repoInfo.relativePath,
    previousRelativePath: previousRepoRelativePath,
  }
}

export async function unstageGitFile(projectRoot, input = {}) {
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
    return buildFileMutationUnavailable('merge_conflict', 'Unstage file is not available for unmerged paths.')
  }

  const pathsToUnstage = []
  let previousRepoRelativePath = ''
  let previousProjectRelativePath = ''

  if (!fileStatus.hasStagedChanges) {
    return buildFileMutationUnavailable('unstage_file_not_available', 'The selected file has no staged changes.')
  }

  if (fileStatus.stagedKind === 'deleted') {
    pathsToUnstage.push(repoInfo.relativePath)
  } else if (
    (fileStatus.isRenamed || fileStatus.isCopied)
    && (fileStatus.stagedKind === 'renamed' || fileStatus.stagedKind === 'copied')
  ) {
    const rawPreviousFilePath = String(input?.previousFilePath || input?.previousPath || '').trim()
    if (!rawPreviousFilePath) {
      return buildFileMutationUnavailable('missing_previous_file_path', 'Unstage rename requires the previous file path.')
    }
    const previousFilePath = normalizeFileInputPath(rawPreviousFilePath)
    const previousTarget = resolveRepoRelativeProjectPath(repoInfo.projectRoot, repoInfo.repoRoot, previousFilePath)
    previousRepoRelativePath = previousTarget.repoRelativePath
    previousProjectRelativePath = previousTarget.projectRelativePath

    if (!fileStatus.previousRepoRelativePath || fileStatus.previousRepoRelativePath !== previousRepoRelativePath) {
      return buildFileMutationUnavailable('rename_metadata_mismatch', 'Unstage rename requires matching previous path metadata.')
    }

    pathsToUnstage.push(previousRepoRelativePath, repoInfo.relativePath)
  } else {
    pathsToUnstage.push(repoInfo.relativePath)
  }

  const restoreRun = await runGitInCwd(repoInfo.repoRoot, ['--literal-pathspecs', 'restore', '--staged', '--', ...pathsToUnstage], 'restore')
  if (!restoreRun.ok) {
    return {
      ok: false,
      error: 'unstage_file_failed',
      message: gitSays('Git didn\'t unstage the file.', restoreRun),
    }
  }

  return {
    ok: true,
    status: 'ok',
    action: fileStatus.stagedKind === 'deleted'
      ? 'unstage_deletion'
      : fileStatus.stagedKind === 'copied'
        ? 'unstage_copy'
        : fileStatus.stagedKind === 'renamed'
          ? 'unstage_rename'
          : 'unstage_file',
    scope: 'staged',
    filePath: repoInfo.projectRelativePath,
    previousFilePath: previousProjectRelativePath,
    repoRoot: repoInfo.repoRoot,
    relativePath: repoInfo.relativePath,
    previousRelativePath: previousRepoRelativePath,
  }
}

// Paths per `git add` or `git restore` call, so a long list stays under the command-line limit.
const STAGE_UNTRACKED_BATCH = 200

/**
 * Stages the whole repository, or one side of it: `tracked` stages changes to files Git already
 * knows (the Changed section), `untracked` adds new files (the Untracked section).
 */
async function listGitPaths(repoRoot, args) {
  const run = await runGitInCwd(repoRoot, args, args[0])
  return run.ok ? { ok: true, paths: String(run.stdout || '').split('\0').filter(Boolean) } : run
}

async function stagePathsInBatches(repoRoot, paths) {
  for (let index = 0; index < paths.length; index += STAGE_UNTRACKED_BATCH) {
    const batch = paths.slice(index, index + STAGE_UNTRACKED_BATCH)
    const addRun = await runGitInCwd(repoRoot, ['--literal-pathspecs', 'add', '--', ...batch], 'add')
    if (!addRun.ok) return addRun
  }
  return { ok: true }
}

async function unstagePathsInBatches(repoRoot, paths) {
  for (let index = 0; index < paths.length; index += STAGE_UNTRACKED_BATCH) {
    const batch = paths.slice(index, index + STAGE_UNTRACKED_BATCH)
    const restoreRun = await runGitInCwd(repoRoot, ['--literal-pathspecs', 'restore', '--staged', '--', ...batch], 'restore')
    if (!restoreRun.ok) return restoreRun
  }
  return { ok: true }
}

// Stage all never stages a conflicted file: `git add` would mark it resolved with its conflict
// markers still in it. Unmerged paths are listed and left out; everything else is staged by path
// (a deleted tracked file stages its deletion that way too).
export async function stageGitAll(projectRoot, { only = '' } = {}) {
  const repoInfo = await resolveGitRepoForProject(projectRoot)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) {
    return buildFileMutationUnavailable('no_repo', 'The project is not inside a git repository.')
  }
  const scope = only === 'tracked' || only === 'untracked' ? only : ''
  const root = repoInfo.repoRoot
  const lists = await Promise.all([
    scope === 'untracked' ? { ok: true, paths: [] } : listGitPaths(root, ['diff', '--name-only', '--no-renames', '-z']),
    scope === 'untracked' ? { ok: true, paths: [] } : listGitPaths(root, ['diff', '--name-only', '--no-renames', '-z', '--diff-filter=U']),
    scope === 'tracked' ? { ok: true, paths: [] } : listGitPaths(root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  const failed = lists.find((list) => !list.ok)
  if (failed) return { ok: false, error: 'stage_all_failed', message: gitSays('Git didn\'t stage the files.', failed) }
  const [changed, unmerged, untracked] = lists.map((list) => list.paths)
  const skip = new Set(unmerged)
  const paths = [...new Set([...changed.filter((p) => !skip.has(p)), ...untracked])]
  const stageRun = await stagePathsInBatches(root, paths)
  if (!stageRun.ok) return { ok: false, error: 'stage_all_failed', message: gitSays('Git didn\'t stage the files.', stageRun) }
  return { ok: true, status: 'ok', action: 'stage_all', only: scope, repoRoot: root }
}

/**
 * Stages or unstages the files picked in the Git panel, read against one status. Conflicted files
 * and files with nothing to move are left out; a renamed file moves with its old path.
 */
export async function setGitFilesStaged(projectRoot, { files = [], staged = true } = {}) {
  const repoInfo = await resolveGitRepoForProject(projectRoot)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) return buildFileMutationUnavailable('no_repo', 'The project is not inside a git repository.')
  const statusResult = await collectGitStatusEntries(projectRoot, repoInfo)
  if (!statusResult.ok) return statusResult
  const paths = new Set()
  for (const file of files) {
    const target = resolveRepoRelativeProjectPath(repoInfo.projectRoot, repoInfo.repoRoot, normalizeFileInputPath(file))
    const entry = findStatusEntryForRepoPath(statusResult.entries, target.repoRelativePath)
    if (!entry || entry.isConflicted) continue
    const kind = staged ? entry.unstagedKind : entry.stagedKind
    if (!(staged ? entry.hasUnstagedChanges || entry.isUntracked : entry.hasStagedChanges)) continue
    if (kind === 'renamed' && entry.previousRepoRelativePath) paths.add(entry.previousRepoRelativePath)
    paths.add(target.repoRelativePath)
  }
  if (!paths.size) return buildFileMutationUnavailable('no_file_change', 'The selected files have no changes to move.')
  const run = await (staged ? stagePathsInBatches : unstagePathsInBatches)(repoInfo.repoRoot, [...paths])
  if (!run.ok) return { ok: false, error: 'stage_files_failed', message: gitSays(staged ? 'Git didn\'t stage the files.' : 'Git didn\'t unstage the files.', run) }
  return { ok: true, status: 'ok', action: staged ? 'stage_files' : 'unstage_files', repoRoot: repoInfo.repoRoot }
}

export async function unstageGitAll(projectRoot) {
  const repoInfo = await resolveGitRepoForProject(projectRoot)
  if (!repoInfo.ok) return repoInfo
  if (!repoInfo.insideWorkTree) {
    return buildFileMutationUnavailable('no_repo', 'The project is not inside a git repository.')
  }
  // Only staged changes go back: a conflicted file keeps its unmerged entries, so the merge stays
  // in progress and the file stays under Conflicts. Without renames, a rename lists both its paths.
  const listRun = await runGitInCwd(repoInfo.repoRoot, ['diff', '--cached', '--name-only', '--no-renames', '-z', '--diff-filter=ACDMTXB'], 'diff')
  if (!listRun.ok) return { ok: false, error: 'unstage_all_failed', message: gitSays('Git didn\'t unstage the files.', listRun) }
  const paths = String(listRun.stdout || '').split('\0').filter(Boolean)
  const restoreRun = await unstagePathsInBatches(repoInfo.repoRoot, paths)
  if (!restoreRun.ok) return { ok: false, error: 'unstage_all_failed', message: gitSays('Git didn\'t unstage the files.', restoreRun) }
  return { ok: true, status: 'ok', action: 'unstage_all', repoRoot: repoInfo.repoRoot }
}
