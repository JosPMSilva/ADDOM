import { expandTurnRenameCommitPaths } from './git-rename-commit-paths.mjs'
import { readGitCommitEvidence } from './git-commit-evidence.mjs'
import { readConflictMarkerLines } from './git-tools-operation-state.mjs'
import { gitSays, isGitNotRepositoryError } from './git-tools-runtime.mjs'

export const NOT_A_GIT_REPOSITORY_MESSAGE = 'This project folder is not a git repository, so git tools have nothing to read. They work as soon as it becomes one (for example after git init).'

function throwGitFailure(run, code, message = run.error) {
  throw Object.assign(new Error(message), { code })
}

// `git add` marks a conflicted file resolved, markers and all. Staging everything would do that to files
// nobody looked at, and a named file may still hold markers, so both are refused before anything is staged.
async function refuseUnresolvedConflicts(projectRoot, runGit, { addAll, paths }) {
  if (!addAll && paths.length === 0) return
  const run = await runGit(projectRoot, [
    '--literal-pathspecs', 'diff', '--name-only', '--diff-filter=U', '-z', ...(addAll ? [] : ['--relative', '--', ...paths]),
  ], 'diff')
  const unmerged = run.ok ? [...new Set(String(run.stdout || '').split('\0').filter(Boolean))] : []
  if (unmerged.length === 0) return
  const list = (names) => `${names.slice(0, 10).join(', ')}${names.length > 10 ? `, and ${names.length - 10} more` : ''}`
  if (addAll) {
    throw Object.assign(new Error(`Nothing was staged: these files have unresolved conflicts: ${list(unmerged)}. Resolve each one, then name it in paths.`), { code: 'unresolved_conflicts' })
  }
  const markers = await readConflictMarkerLines(projectRoot, unmerged)
  if (markers.byPath.size > 0) {
    throw Object.assign(new Error(`Nothing was staged: conflict markers remain in ${list([...markers.byPath.keys()])}. Remove them, then commit again.`), { code: 'conflict_markers_left' })
  }
}

export function createGitCommandOps(dependencies = {}) {
  const {
    clampInt,
    normalizeCommitMessage,
    normalizeRef,
    normalizeRepoPath,
    normalizeRepoPaths,
    normalizeNewlines,
  } = dependencies
  // Each call asks git afresh, so a folder that becomes a repository later works on the next call.
  // Outside one, the reply is one plain line instead of git's command line and stderr.
  const runGit = async (...args) => {
    const run = await dependencies.runGit(...args)
    return !run.ok && isGitNotRepositoryError(run.error) ? { ...run, error: NOT_A_GIT_REPOSITORY_MESSAGE } : run
  }

  return {
    async gitStatus(projectRoot, input = {}) {
      const short = input?.short !== false
      const showUntracked = input?.show_untracked !== false
      const repoPath = normalizeRepoPath(projectRoot, input?.path || '.')
      const args = ['--literal-pathspecs', 'status']
      if (short) args.push('--short', '--branch')
      if (!showUntracked) args.push('--untracked-files=no')
      args.push('--', repoPath)

      const run = await runGit(projectRoot, args, 'status')
      if (!run.ok) throw new Error(run.error)
      const output = String(run.stdout || '').trim()
      return output || 'Working tree clean.'
    },

    async gitDiff(projectRoot, input = {}) {
      const staged = !!input?.staged
      const contextLines = clampInt(input?.context_lines, 0, 10, 3)
      const repoPath = normalizeRepoPath(projectRoot, input?.path || '.')
      const args = ['--literal-pathspecs', 'diff', `--unified=${contextLines}`]
      if (staged) args.push('--staged')
      args.push('--', repoPath)

      const run = await runGit(projectRoot, args, 'diff')
      if (!run.ok) throw new Error(run.error)
      const output = String(run.stdout || '').trim()
      return output || 'No diff.'
    },

    async gitLog(projectRoot, input = {}) {
      const maxCount = clampInt(input?.max_count, 1, 50, 20)
      const repoPath = normalizeRepoPath(projectRoot, input?.path || '.')
      const args = [
        '--literal-pathspecs',
        'log',
        `--max-count=${maxCount}`,
        '--date=short',
        '--pretty=format:%h %ad %s (%an)',
      ]
      // Any pathspec hides commits that change no files (an empty first commit read as "no commits"),
      // so the whole repository is asked for without one.
      const prefix = repoPath === '.' ? await runGit(projectRoot, ['rev-parse', '--show-prefix'], 'log') : null
      if (!(prefix?.ok && !String(prefix.stdout || '').trim())) args.push('--', repoPath)

      const run = await runGit(projectRoot, args, 'log')
      if (!run.ok) throw new Error(run.error)
      const output = String(run.stdout || '').trim()
      return output || 'No commits found.'
    },

    async commitGitStaged(projectRoot, input = {}) {
      const message = normalizeCommitMessage(input?.message)
      const commitRun = await runGit(projectRoot, ['commit', '-m', message], 'commit')
      if (!commitRun.ok) {
        const errorText = String(commitRun.error || '')
        if (/nothing to commit|no changes added to commit/i.test(errorText)) {
          return {
            ok: false,
            error: 'no_staged_changes',
            message: 'Stage changes before committing.',
          }
        }
        return {
          ok: false,
          error: 'git_commit_failed',
          message: gitSays('Git didn\'t commit.', commitRun),
        }
      }

      const summaryRun = await runGit(
        projectRoot,
        ['log', '--max-count=1', '--date=short', '--pretty=format:%H%n%h %ad %s (%an)'],
        'log',
      )
      const summaryLines = summaryRun.ok
        ? normalizeNewlines(String(summaryRun.stdout || '')).split('\n').filter(Boolean)
        : []
      return {
        ok: true,
        status: 'ok',
        commitOid: String(summaryLines[0] || '').trim(),
        summary: String(summaryLines[1] || '').trim(),
        message,
      }
    },

    async gitCommit(projectRoot, input = {}, options = {}) {
      const message = normalizeCommitMessage(input?.message)
      const addAll = !!input?.add_all
      const paths = await expandTurnRenameCommitPaths(projectRoot,
        normalizeRepoPaths(projectRoot, input?.paths), options, { normalizeRepoPath, runGit })

      await refuseUnresolvedConflicts(projectRoot, runGit, { addAll, paths })
      if (addAll) {
        const addAllRun = await runGit(projectRoot, ['add', '--all'], 'add')
        if (!addAllRun.ok) throwGitFailure(addAllRun, 'git_add_failed')
      } else if (paths.length > 0) {
        const addPathsRun = await runGit(projectRoot, ['--literal-pathspecs', 'add', '--all', '--', ...paths], 'add')
        if (!addPathsRun.ok) throwGitFailure(addPathsRun, 'git_add_failed')
      }

      const commitRun = await runGit(projectRoot, ['commit', '-m', message], 'commit')
      if (!commitRun.ok) {
        if (/nothing to commit|no changes added to commit/i.test(String(commitRun.error || ''))) {
          throwGitFailure(commitRun, 'no_staged_changes', 'No changes to commit.')
        }
        throwGitFailure(commitRun, 'git_commit_failed')
      }

      const summaryRun = await runGit(
        projectRoot,
        ['log', '--max-count=1', '--date=short', '--pretty=format:%h %ad %s (%an)'],
        'log',
      )
      const summary = summaryRun.ok ? String(summaryRun.stdout || '').trim() : ''
      if (typeof options.onExecutionFact === 'function') {
        const fact = await readGitCommitEvidence(projectRoot, runGit, commitRun.stdout)
        options.onExecutionFact(fact || { version: 1, type: 'evidence_gap', payload: { code: 'commit_metadata_unavailable' } })
      }
      return summary ? `Commit created.\n${summary}` : 'Commit created.'
    },

    async gitCheckoutFile(projectRoot, input = {}) {
      const repoPath = normalizeRepoPath(projectRoot, input?.path || '')
      if (!repoPath || repoPath === '.') {
        throw new Error('A file path is required.')
      }
      const ref = normalizeRef(input?.ref || 'HEAD')

      const restoreRun = await runGit(
        projectRoot,
        ['--literal-pathspecs', 'restore', `--source=${ref}`, '--', repoPath],
        'restore',
      )
      if (!restoreRun.ok) {
        if (restoreRun.error === NOT_A_GIT_REPOSITORY_MESSAGE) {
          throw new Error(NOT_A_GIT_REPOSITORY_MESSAGE)
        }
        const checkoutRun = await runGit(
          projectRoot,
          ['--literal-pathspecs', 'checkout', ref, '--', repoPath],
          'checkout',
        )
        if (!checkoutRun.ok) return restoreRun.error
      }

      // Refresh stat information without replacing staged blobs. Other dirty
      // files can make --refresh return nonzero, so status remains authoritative.
      await runGit(projectRoot, ['update-index', '-q', '--refresh'], 'update-index')
      const readStatus = async () => {
        const run = await runGit(projectRoot, ['--literal-pathspecs', 'status', '--short', '--', repoPath], 'status')
        return run.ok ? String(run.stdout || '').trim() : ''
      }
      let status = await readStatus()
      if (status) {
        // With core.autocrlf, a file whose index entry was recorded from an LF working copy stays
        // "modified" after the restore writes CRLF, although it hashes to the same blob. Re-adding
        // only that unchanged blob updates the stale entry; staged content is never replaced.
        const [indexRun, worktreeRun] = await Promise.all([
          runGit(projectRoot, ['--literal-pathspecs', 'ls-files', '--stage', '--', repoPath], 'ls-files'),
          runGit(projectRoot, ['hash-object', '--', repoPath], 'hash-object'),
        ])
        const indexBlob = indexRun.ok ? String(indexRun.stdout || '').trim().split(/\s+/)[1] || '' : ''
        const worktreeBlob = worktreeRun.ok ? String(worktreeRun.stdout || '').trim() : ''
        if (indexBlob && indexBlob === worktreeBlob) {
          await runGit(projectRoot, ['--literal-pathspecs', 'add', '--', repoPath], 'add')
          status = await readStatus()
        }
      }
      if (status) {
        return `Restored "${repoPath}" from ${ref}.\n${status}`
      }
      return `Restored "${repoPath}" from ${ref}.`
    },
  }
}
