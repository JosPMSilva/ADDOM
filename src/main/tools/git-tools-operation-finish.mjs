// Ending the operation in progress from the Git panel: Git's next step, a skip, an abort, and the
// stash drop a conflicted `git stash pop` leaves to the user (git-stash: "the stash entry is kept").
// Commits during a merge, cherry-pick or revert go through the ordinary commit with `-m`, which
// records the operation's parents itself.
import fs from 'node:fs/promises'
import path from 'node:path'

import { readGitOperationState } from './git-tools-operation-state.mjs'
import { gitSays, runGitInCwd } from './git-tools-runtime.mjs'

const ABORTABLE = { merge: 'merge', rebase: 'rebase', cherry_pick: 'cherry-pick', revert: 'revert' }

async function readRepoRoot(projectRoot) {
  const run = await runGitInCwd(projectRoot, ['rev-parse', '--show-toplevel'], 'rev-parse')
  return run.ok ? String(run.stdout || '').trim() : ''
}

export async function readOperation(projectRoot) {
  const repoRoot = await readRepoRoot(projectRoot)
  return repoRoot ? readGitOperationState(repoRoot) : { kind: 'none' }
}

async function readUnmergedCount(cwd) {
  const run = await runGitInCwd(cwd, ['ls-files', '--unmerged', '-z'], 'ls-files')
  if (!run.ok) return { ok: false, error: run.error }
  return { ok: true, count: String(run.stdout || '').split('\0').filter(Boolean).length }
}

const HEADLINES = {
  continue_failed: 'Git didn\'t continue.',
  skip_failed: 'Git didn\'t skip the commit.',
  abort_failed: 'Git didn\'t abort.',
  stash_drop_failed: 'Git didn\'t drop the stash.',
}

function failed(error, run) {
  return { ok: false, error, message: gitSays(HEADLINES[error] || 'Git refused.', run) }
}

// The panel can be a few seconds behind Git, and a confirmation can stay open for longer.
function changedSince(operation, operationId) {
  return operation.id === String(operationId || '') ? null
    : { ok: false, error: 'operation_changed', message: 'The operation in progress changed since it was shown. Look again, then choose.' }
}

const CONTINUABLE = new Set(['rebase', 'cherry_pick', 'revert'])

// Runs a step that may stop again on the next commit: that exits non-zero, and the status that
// follows shows it. No editor can open from the app, so Git takes each message as it stands.
async function runStep(projectRoot, operation, step, action) {
  const command = ABORTABLE[operation.kind]
  const run = await runGitInCwd(projectRoot, [command, step], command, { env: { GIT_EDITOR: 'true' } })
  if (run.ok) return { ok: true, action, stopped: false }
  const next = await readOperation(projectRoot)
  const unmerged = await readUnmergedCount(projectRoot)
  return next.kind === operation.kind && (next.id !== operation.id || (unmerged.ok && unmerged.count > 0))
    ? { ok: true, action, stopped: true, message: String(run.error || '') }
    : failed(`${action}_failed`, run)
}

/** `--continue` for a rebase, or a cherry-pick or revert with commits left, once no path is unmerged. */
export async function continueGitOperation(projectRoot, { operationId = '' } = {}) {
  const operation = await readOperation(projectRoot)
  if (!CONTINUABLE.has(operation.kind)) return { ok: false, error: 'no_operation', message: 'Nothing is in progress to continue.' }
  const changed = changedSince(operation, operationId)
  if (changed) return changed
  const unmerged = await readUnmergedCount(projectRoot)
  if (!unmerged.ok) return failed('continue_failed', unmerged)
  if (unmerged.count > 0) return { ok: false, error: 'conflicts_left', message: 'Resolve every conflict before continuing.' }
  return runStep(projectRoot, operation, '--continue', 'continue')
}

/** `--skip` for a cherry-picked or reverted commit that left nothing to commit (git-cherry-pick). */
export async function skipGitCommit(projectRoot, { operationId = '' } = {}) {
  const operation = await readOperation(projectRoot)
  if (!['cherry_pick', 'revert'].includes(operation.kind) || operation.paused) {
    return { ok: false, error: 'no_operation', message: 'No commit is being applied.' }
  }
  const changed = changedSince(operation, operationId)
  if (changed) return changed
  const staged = await runGitInCwd(projectRoot, ['diff', '--cached', '--name-only'], 'diff')
  if (!staged.ok) return failed('skip_failed', staged)
  if (String(staged.stdout || '').trim()) return { ok: false, error: 'not_empty', message: 'There are changes to commit, so this commit can\'t be skipped.' }
  return runStep(projectRoot, operation, '--skip', 'skip')
}

// A cherry-pick or revert of several commits only rewinds while HEAD is where Git left it. After a
// commit made by hand, `--abort` forgets the operation, undoes nothing and still exits 0.
async function canRewind(projectRoot) {
  const run = await runGitInCwd(projectRoot, ['rev-parse', 'HEAD', '--git-path', 'sequencer/abort-safety'], 'rev-parse')
  const [head, file] = String(run.stdout || '').split(/\r?\n/)
  const safe = run.ok && file ? await fs.readFile(path.resolve(projectRoot, file), 'utf8').catch(() => '') : ''
  return !safe.trim() || safe.trim() === head
}

/** `git <operation> --abort`: back to the state before the operation started. */
export async function abortGitOperation(projectRoot, { operationId = '' } = {}) {
  const operation = await readOperation(projectRoot)
  const command = ABORTABLE[operation.kind]
  if (!command) return { ok: false, error: 'no_operation', message: 'No merge, rebase, cherry-pick or revert is in progress.' }
  const changed = changedSince(operation, operationId)
  if (changed) return changed
  if (!await canRewind(projectRoot)) {
    return { ok: false, error: 'cannot_rewind', message: 'A commit was made after this started, so Git can\'t put the branch back. Continue it instead.' }
  }
  const run = await runGitInCwd(projectRoot, [command, '--abort'], command)
  if (!run.ok) return failed('abort_failed', run)
  return { ok: true, action: 'abort', operation: operation.kind }
}

/** `git stash drop` of one stash, named by its commit: positions move as stashes come and go. */
export async function dropGitStash(projectRoot, { stashId = '' } = {}) {
  const list = await runGitInCwd(projectRoot, ['stash', 'list', '--format=%H'], 'stash')
  if (!list.ok) return failed('stash_drop_failed', list)
  const index = String(list.stdout || '').split(/\r?\n/).filter(Boolean).indexOf(String(stashId || ''))
  if (index < 0) return { ok: false, error: 'stash_gone', message: 'That stash is no longer in the list, so nothing was dropped.' }
  const run = await runGitInCwd(projectRoot, ['stash', 'drop', '--quiet', `stash@{${index}}`], 'stash')
  if (!run.ok) return failed('stash_drop_failed', run)
  return { ok: true, action: 'stash_drop' }
}
