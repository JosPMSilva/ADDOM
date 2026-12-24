// Local branches and worktrees for the Git panel's branch menu: list, switch and create
// (git-switch, git-for-each-ref, git-worktree). Remote branches, fetch and push are out of scope.
import fs from 'node:fs'
import path from 'node:path'

import { readGitOperationState } from './git-tools-operation-state.mjs'
import { gitSays, isGitNotRepositoryError, runGitInCwd } from './git-tools-runtime.mjs'
import { resolveRealPathFromNearestExistingAncestor } from './path-guards.mjs'

const REPO_BUSY_MESSAGE = 'An agent is working in this repository. Wait for it to finish, then try again.'

export async function readRepoRoot(projectRoot) {
  const run = await runGitInCwd(projectRoot, ['rev-parse', '--show-toplevel'], 'rev-parse')
  return run.ok ? path.resolve(String(run.stdout || '').trim()) : ''
}

// Outside a repository, or the real reason Git could not say: no Git, or a folder that is gone.
async function openRepo(projectRoot) {
  const run = await runGitInCwd(projectRoot, ['rev-parse', '--show-toplevel'], 'rev-parse')
  if (run.ok) return { ok: true, repoRoot: path.resolve(String(run.stdout || '').trim()) }
  return isGitNotRepositoryError(run.error)
    ? { ok: false, error: 'no_repo', message: 'This folder is not inside a Git repository.' }
    : { ok: false, error: 'git_error', message: gitSays('Git couldn\'t read this folder.', run) }
}

// Git names a folder by its real location; a project keeps the path it was opened by, which may be a
// junction, a symbolic link or a short Windows name. Compare real locations.
function comparablePath(value = '') {
  let real = path.resolve(value)
  try {
    real = resolveRealPathFromNearestExistingAncestor(real)
  } catch { /* a folder that cannot be read is compared as given */ }
  return process.platform === 'win32' ? real.toLowerCase() : real
}

function samePath(a = '', b = '') {
  return comparablePath(a) === comparablePath(b)
}

/** Whether one folder is the other or inside it, either way round. */
export function pathsOverlap(a = '', b = '') {
  if (!a || !b) return false
  const inside = (parent, child) => {
    const relative = path.relative(parent, child)
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
  }
  const left = comparablePath(a)
  const right = comparablePath(b)
  return inside(left, right) || inside(right, left)
}

/** `git worktree list --porcelain`: each worktree's folder, branch, and whether its folder is gone. */
export function parseWorktreeList(text = '') {
  const worktrees = []
  for (const record of String(text || '').replace(/\r\n/g, '\n').split('\n\n')) {
    const fields = record.split('\n').filter(Boolean)
    const pathLine = fields.find((line) => line.startsWith('worktree '))
    if (!pathLine) continue
    const branchLine = fields.find((line) => line.startsWith('branch '))
    worktrees.push({
      path: path.resolve(pathLine.slice('worktree '.length)),
      branch: branchLine ? branchLine.slice('branch '.length).replace(/^refs\/heads\//, '') : '',
      bare: fields.includes('bare'),
      prunable: fields.some((line) => line === 'prunable' || line.startsWith('prunable ')),
    })
  }
  return worktrees
}

/**
 * This repository's local branches, newest commit first, and its other worktrees. A branch open in
 * another worktree names that folder: Git refuses to switch to it here (git-switch).
 */
export async function listGitBranches(projectRoot) {
  const repo = await openRepo(projectRoot)
  if (!repo.ok) return repo
  const { repoRoot } = repo
  const [refsRun, worktreeRun] = await Promise.all([
    // Not `:short`, which lengthens a branch to `heads/<name>` when a tag shares its name
    // (git-scm.com/docs/git-for-each-ref, read 2026-12-17).
    runGitInCwd(repoRoot, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:lstrip=2)%00%(objectname:short)%00%(committerdate:unix)%00%(HEAD)', 'refs/heads'], 'for-each-ref'),
    runGitInCwd(repoRoot, ['worktree', 'list', '--porcelain'], 'worktree'),
  ])
  if (!refsRun.ok) return { ok: false, error: 'list_branches_failed', message: gitSays('Git couldn\'t list the branches.', refsRun) }
  const worktrees = worktreeRun.ok ? parseWorktreeList(worktreeRun.stdout) : []
  const elsewhere = worktrees.filter((tree) => !tree.bare && !samePath(tree.path, repoRoot))
  const branches = String(refsRun.stdout || '').split('\n').filter(Boolean).map((line) => {
    const [name, sha, date, head] = line.split('\0')
    const open = elsewhere.find((tree) => tree.branch === name)
    return {
      name,
      sha,
      date: Number(date) || 0,
      current: head === '*',
      worktreePath: open ? open.path : '',
      worktreeMissing: open ? open.prunable || !fs.existsSync(open.path) : false,
    }
  })
  return {
    ok: true,
    repoRoot,
    current: branches.find((branch) => branch.current)?.name || '',
    branches,
    worktrees: elsewhere.map((tree) => ({
      path: tree.path,
      branch: tree.branch,
      missing: tree.prunable || !fs.existsSync(tree.path),
    })),
  }
}

async function refuseWhileBusy(repoRoot, isRepoBusy) {
  if (typeof isRepoBusy === 'function' && await isRepoBusy(repoRoot)) {
    return { ok: false, error: 'repo_busy', message: REPO_BUSY_MESSAGE }
  }
  const operation = await readGitOperationState(repoRoot)
  if (operation.kind !== 'none') {
    return { ok: false, error: 'operation_in_progress', message: 'Finish or abort the operation in progress first.' }
  }
  return null
}

/** `git switch --no-guess <name>` to an existing local branch, named exactly. */
export async function switchGitBranch(projectRoot, { name = '', isRepoBusy } = {}) {
  const listed = await listGitBranches(projectRoot)
  if (!listed.ok) return listed
  const branch = listed.branches.find((item) => item.name === String(name || ''))
  if (!branch) return { ok: false, error: 'no_such_branch', message: `There is no local branch named ${name}.` }
  if (branch.current) return { ok: true, action: 'switch', branch: branch.name, unchanged: true }
  const refused = await refuseWhileBusy(listed.repoRoot, isRepoBusy)
  if (refused) return refused
  // Git's messages untranslated, so the files it could not replace can be told from its usual notes.
  const run = await runGitInCwd(listed.repoRoot, ['switch', '--no-guess', branch.name], 'switch', { env: { LANGUAGE: 'en' } })
  if (!run.ok) return { ok: false, error: 'switch_failed', message: gitSays('Git didn\'t switch branches.', run) }
  // A file another program holds open keeps the old branch's text, and Git still reports success.
  const left = String(run.stderr || '').split('\n').filter((line) => line.startsWith('error: '))
  return {
    ok: true,
    action: 'switch',
    branch: branch.name,
    ...(left.length > 0 ? { notice: `Switched to ${branch.name}, but Git could not update every file:\n${left.map((line) => line.slice(7)).join('\n')}` } : {}),
  }
}

/** `git switch -c <name>` from the current commit, after Git's own name check. */
export async function createGitBranch(projectRoot, { name = '', isRepoBusy } = {}) {
  const repo = await openRepo(projectRoot)
  if (!repo.ok) return repo
  const { repoRoot } = repo
  const wanted = String(name || '').trim()
  const check = wanted && !wanted.startsWith('-')
    ? await runGitInCwd(repoRoot, ['check-ref-format', '--branch', wanted], 'check-ref-format')
    : { ok: false }
  if (!check.ok) return { ok: false, error: 'invalid_branch_name', message: `"${wanted}" is not a valid branch name.` }
  const refused = await refuseWhileBusy(repoRoot, isRepoBusy)
  if (refused) return refused
  const run = await runGitInCwd(repoRoot, ['switch', '-c', wanted], 'switch')
  if (!run.ok) return { ok: false, error: 'create_branch_failed', message: gitSays('Git didn\'t create the branch.', run) }
  return { ok: true, action: 'create', branch: wanted }
}

export { REPO_BUSY_MESSAGE }
