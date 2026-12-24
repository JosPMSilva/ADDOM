import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { cleanMergeMessage, readConflictKind, readGitOperationState } from '../../src/main/tools/git-tools-operation-state.mjs'
import { getGitRepositoryStatus } from '../../src/main/tools/git-tools-core.mjs'
import { HAS_GIT, runGit, commitFile, withTempRepo } from '../helpers/git-tools-fixture.mjs'

// main changes a.txt one way, `other` another way, so any operation that combines them conflicts.
function makeDivergedBranches(repoRoot) {
  const main = runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim()
  runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
  commitFile(repoRoot, 'a.txt', 'theirs\n', 'theirs')
  runGit(repoRoot, ['checkout', '-q', main])
  commitFile(repoRoot, 'a.txt', 'ours\n', 'ours')
  return main
}

function gitMayFail(repoRoot, args) {
  try { runGit(repoRoot, args) } catch { /* the conflict is the point */ }
}

test('readGitOperationState names the merged branch and cleans the merge message', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = makeDivergedBranches(repoRoot)
    gitMayFail(repoRoot, ['merge', 'other'])
    const state = await readGitOperationState(repoRoot, { currentBranch: main })
    assert.equal(state.kind, 'merge')
    assert.equal(state.incoming, 'other')
    assert.equal(state.incomingIsBranch, true)
    assert.equal(state.oursName, main)
    assert.equal(state.theirsName, 'other')
    assert.deepEqual(state.sides, { ours: 'yours', theirs: 'incoming' })
    assert.equal(state.message, "Merge branch 'other'")
  })
})

test('readGitOperationState falls back to the commit id when no branch points at it', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = makeDivergedBranches(repoRoot)
    const sha = runGit(repoRoot, ['rev-parse', 'other']).trim()
    runGit(repoRoot, ['branch', '-q', '-D', 'other'])
    gitMayFail(repoRoot, ['merge', sha])
    const state = await readGitOperationState(repoRoot, { currentBranch: main })
    assert.equal(state.kind, 'merge')
    assert.equal(state.incomingIsBranch, false)
    assert.ok(sha.startsWith(state.incoming), `${state.incoming} should be a short form of ${sha}`)
  })
})

test('readGitOperationState swaps the sides during a rebase', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = makeDivergedBranches(repoRoot)
    runGit(repoRoot, ['checkout', '-q', 'other'])
    gitMayFail(repoRoot, ['rebase', main])
    const state = await readGitOperationState(repoRoot, { currentBranch: '' })
    assert.equal(state.kind, 'rebase')
    assert.equal(state.current, 'other')
    assert.equal(state.incoming, main)
    // HEAD (Git's "ours") is the branch being rebased onto; "theirs" is your own commit.
    assert.deepEqual(state.sides, { ours: 'incoming', theirs: 'yours' })
    assert.equal(state.oursName, main)
    assert.equal(state.theirsName, 'other')
  })
})

test('readGitOperationState reports a cherry-pick with its commit', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = makeDivergedBranches(repoRoot)
    const sha = runGit(repoRoot, ['rev-parse', '--short', 'other']).trim()
    gitMayFail(repoRoot, ['cherry-pick', 'other'])
    const state = await readGitOperationState(repoRoot, { currentBranch: main })
    assert.equal(state.kind, 'cherry_pick')
    assert.equal(state.commit, sha)
    assert.equal(state.incoming, 'other')
  })
})

test('readGitOperationState reads none for a conflicted stash pop, which leaves no state file', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim()
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'stashed\n', 'utf8')
    runGit(repoRoot, ['stash', '-q'])
    commitFile(repoRoot, 'a.txt', 'committed\n', 'committed')
    gitMayFail(repoRoot, ['stash', 'pop'])
    assert.match(runGit(repoRoot, ['status', '--porcelain']), /^UU a\.txt/m)
    const state = await readGitOperationState(repoRoot, { currentBranch: main })
    assert.equal(state.kind, 'none')
  })
})

test('readGitOperationState reads the state of a linked worktree, not the main one', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = makeDivergedBranches(repoRoot)
    const worktree = `${repoRoot}-wt`
    try {
      runGit(repoRoot, ['worktree', 'add', '-q', '-b', 'side', worktree, main])
      gitMayFail(worktree, ['merge', 'other'])
      assert.equal((await readGitOperationState(worktree, { currentBranch: 'side' })).kind, 'merge')
      assert.equal((await readGitOperationState(repoRoot, { currentBranch: main })).kind, 'none')
    } finally {
      fs.rmSync(worktree, { recursive: true, force: true })
    }
  })
})

test('readConflictKind maps every unmerged status pair', () => {
  assert.equal(readConflictKind('U', 'U'), 'both_modified')
  assert.equal(readConflictKind('A', 'A'), 'both_added')
  assert.equal(readConflictKind('D', 'D'), 'both_deleted')
  assert.equal(readConflictKind('D', 'U'), 'deleted_by_us')
  assert.equal(readConflictKind('U', 'D'), 'deleted_by_them')
  assert.equal(readConflictKind('A', 'U'), 'added_by_us')
  assert.equal(readConflictKind('U', 'A'), 'added_by_them')
  assert.equal(readConflictKind('M', ' '), '')
})

test('cleanMergeMessage drops Git comment lines', () => {
  assert.equal(cleanMergeMessage("Merge branch 'other'\n\n# Conflicts:\n#\ta.txt\n"), "Merge branch 'other'")
  assert.equal(cleanMergeMessage('Title\r\n\r\nBody\r\n# c\r\n'), 'Title\n\nBody')
})

test('getGitRepositoryStatus carries the operation and each conflict kind', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    makeDivergedBranches(repoRoot)
    commitFile(repoRoot, 'b.txt', 'b\n', 'add b')
    gitMayFail(repoRoot, ['merge', 'other'])
    // A file added to the index and then deleted on disk (AD) is not a conflict.
    fs.writeFileSync(path.join(repoRoot, 'added.txt'), 'x\n', 'utf8')
    runGit(repoRoot, ['add', 'added.txt'])
    fs.rmSync(path.join(repoRoot, 'added.txt'))
    const status = await getGitRepositoryStatus(repoRoot)
    assert.equal(status.ok, true)
    assert.equal(status.operation.kind, 'merge')
    assert.equal(status.operation.incoming, 'other')
    const conflict = status.entries.find((entry) => entry.repoRelativePath === 'a.txt')
    assert.equal(conflict.isConflicted, true)
    assert.equal(conflict.conflictKind, 'both_modified')
    const added = status.entries.find((entry) => entry.repoRelativePath === 'added.txt')
    assert.equal(added.isConflicted, false)
    assert.equal(added.conflictKind, '')
    assert.equal(status.totals.conflicted, 1)
  })
})

test('getGitRepositoryStatus reads no operation in a quiet repository', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const status = await getGitRepositoryStatus(repoRoot)
    assert.equal(status.operation.kind, 'none')
  })
})

test('the renderer status snapshot keeps the operation and defaults to none', async () => {
  const { normalizeStatusSnapshot, buildCachedStatusState } = await import('../../src/renderer/store/source-control-status-cache.mjs')
  const merge = { kind: 'merge', incoming: 'other' }
  assert.deepEqual(normalizeStatusSnapshot({ operation: merge }).operation, merge)
  assert.equal(normalizeStatusSnapshot({}).operation.kind, 'none')
  assert.equal(buildCachedStatusState('p', { operation: merge }).operation, merge)
})
