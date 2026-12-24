import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { renderGitBranchLine } from '../../src/main/chat/git-branch-line.mjs'
import { commitGitStaged, getGitHeaderStatus, getGitRepositoryStatus, markGitResolved } from '../../src/main/tools/git-tools-core.mjs'
import { abortGitOperation, continueGitOperation, dropGitStash, skipGitCommit } from '../../src/main/tools/git-tools-operation-finish.mjs'
import { HAS_GIT, runGit, commitFile, withTempRepo } from '../helpers/git-tools-fixture.mjs'

function gitMayFail(repoRoot, args) {
  try { runGit(repoRoot, args) } catch { /* the conflict is the point */ }
}

const write = (repoRoot, name, text) => fs.writeFileSync(path.join(repoRoot, name), text)
const read = (repoRoot, name) => fs.readFileSync(path.join(repoRoot, name), 'utf8')
const mainBranch = (repoRoot) => runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim()

// `other` changes each file one way, the current branch another, one commit per file on each side.
function divergeOn(repoRoot, names) {
  const main = mainBranch(repoRoot)
  for (const name of names) commitFile(repoRoot, name, 'base\n', `base ${name}`)
  runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
  for (const name of names) {
    write(repoRoot, name, 'theirs\n')
    runGit(repoRoot, ['commit', '-q', '-am', `theirs ${name}`])
  }
  runGit(repoRoot, ['checkout', '-q', main])
  for (const name of names) {
    write(repoRoot, name, 'ours\n')
    runGit(repoRoot, ['commit', '-q', '-am', `ours ${name}`])
  }
  return main
}

test('a merge resolved to our side commits with nothing staged, both parents and the cleaned message', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    divergeOn(repoRoot, ['a.txt'])
    gitMayFail(repoRoot, ['merge', 'other'])
    const conflicted = await getGitRepositoryStatus(repoRoot)
    assert.equal(conflicted.operation.kind, 'merge')
    assert.match(conflicted.operation.message, /^Merge branch 'other'/)
    assert.doesNotMatch(conflicted.operation.message, /^#/m)

    const refused = await commitGitStaged(repoRoot, { message: conflicted.operation.message })
    assert.equal(refused.ok, false)
    assert.equal(runGit(repoRoot, ['rev-list', '--count', 'HEAD']).trim(), '3')

    write(repoRoot, 'a.txt', 'ours\n')
    assert.equal((await markGitResolved(repoRoot, { filePath: 'a.txt' })).ok, true)
    assert.equal(runGit(repoRoot, ['diff', '--cached', '--name-only']).trim(), '')
    const committed = await commitGitStaged(repoRoot, { message: conflicted.operation.message })
    assert.equal(committed.ok, true)
    assert.equal(runGit(repoRoot, ['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ').length, 3)
    assert.match(runGit(repoRoot, ['log', '-1', '--format=%B']), /^Merge branch 'other'/)
    assert.equal((await getGitRepositoryStatus(repoRoot)).operation.kind, 'none')
  })
})

test('a rebase continues past each resolved stop to the end', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const main = divergeOn(repoRoot, ['a.txt', 'b.txt'])
    gitMayFail(repoRoot, ['rebase', 'other'])
    const stopped = await getGitRepositoryStatus(repoRoot)
    assert.equal(stopped.operation.kind, 'rebase')
    // HEAD is detached, but the panel and the header keep naming the branch being rebased.
    assert.equal(stopped.branch, main)
    assert.equal((await getGitHeaderStatus(repoRoot)).branch, main)
    assert.equal(renderGitBranchLine(repoRoot), `Git branch checked out: none, a rebase of ${main} is in progress`)

    const early = await continueGitOperation(repoRoot, { operationId: stopped.operation.id })
    assert.equal(early.ok, false)
    assert.equal(early.error, 'conflicts_left')

    write(repoRoot, 'a.txt', 'both a\n')
    await markGitResolved(repoRoot, { filePath: 'a.txt' })
    const first = await continueGitOperation(repoRoot, { operationId: stopped.operation.id })
    assert.equal(first.ok, true)
    assert.equal(first.stopped, true)
    assert.match(runGit(repoRoot, ['status', '--short']), /^UU b\.txt$/m)

    write(repoRoot, 'b.txt', 'both b\n')
    await markGitResolved(repoRoot, { filePath: 'b.txt' })
    const last = await continueGitOperation(repoRoot, { operationId: stopped.operation.id })
    assert.deepEqual(last, { ok: true, action: 'continue', stopped: false })
    assert.equal(mainBranch(repoRoot), main)
    assert.equal(read(repoRoot, 'a.txt').trim(), 'both a')
    assert.equal(runGit(repoRoot, ['log', '-2', '--format=%s']).trim(), 'ours b.txt\nours a.txt')
  })
})

test('abort returns a merge to where it started', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    divergeOn(repoRoot, ['a.txt'])
    const before = runGit(repoRoot, ['rev-parse', 'HEAD']).trim()
    gitMayFail(repoRoot, ['merge', 'other'])
    const { id } = (await getGitRepositoryStatus(repoRoot)).operation
    assert.equal((await abortGitOperation(repoRoot, { operationId: 'rebase:x:y' })).error, 'operation_changed')
    assert.equal((await getGitRepositoryStatus(repoRoot)).operation.kind, 'merge')
    const aborted = await abortGitOperation(repoRoot, { operationId: id })
    assert.deepEqual(aborted, { ok: true, action: 'abort', operation: 'merge' })
    assert.equal(runGit(repoRoot, ['rev-parse', 'HEAD']).trim(), before)
    assert.equal(read(repoRoot, 'a.txt').trim(), 'ours')
    assert.equal((await abortGitOperation(repoRoot)).error, 'no_operation')
  })
})

const stashIds = (repoRoot) => runGit(repoRoot, ['stash', 'list', '--format=%H']).trim().split('\n').filter(Boolean)

function stashEdit(repoRoot, text) {
  write(repoRoot, 'a.txt', text)
  runGit(repoRoot, ['stash', 'push', '-q'])
}

test('the stash dropped after a conflicted pop is the one that was popped', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'base\n', 'base')
    stashEdit(repoRoot, 'older\n')
    stashEdit(repoRoot, 'newer\n')
    const [newer, older] = stashIds(repoRoot)
    write(repoRoot, 'a.txt', 'committed\n')
    runGit(repoRoot, ['commit', '-q', '-am', 'moved on'])
    gitMayFail(repoRoot, ['stash', 'pop', 'stash@{1}'])
    const popped = (await getGitRepositoryStatus(repoRoot)).operation
    assert.deepEqual([popped.kind, popped.stashPop, popped.stashIds], ['none', true, [older]])

    write(repoRoot, 'a.txt', 'kept\n')
    await markGitResolved(repoRoot, { filePath: 'a.txt' })
    runGit(repoRoot, ['commit', '-q', '-am', 'resolved'])
    // Another stash made meanwhile moves every position.
    stashEdit(repoRoot, 'newest\n')
    const [newest] = stashIds(repoRoot)
    assert.deepEqual(await dropGitStash(repoRoot, { stashId: older }), { ok: true, action: 'stash_drop' })
    assert.deepEqual(stashIds(repoRoot), [newest, newer])
    assert.equal((await dropGitStash(repoRoot, { stashId: older })).error, 'stash_gone')
    assert.equal((await dropGitStash(repoRoot)).error, 'stash_gone')
    assert.deepEqual(stashIds(repoRoot), [newest, newer])
  })
})

// `other` gets three commits; the first conflicts with ours, the rest add files.
function pickThree(repoRoot, command = 'cherry-pick') {
  const main = mainBranch(repoRoot)
  commitFile(repoRoot, 'p.txt', 'base\n', 'base')
  runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
  commitFile(repoRoot, 'p.txt', 'theirs\n', 'p1')
  commitFile(repoRoot, 'q.txt', 'q\n', 'p2')
  commitFile(repoRoot, 'r.txt', 'r\n', 'p3')
  runGit(repoRoot, ['checkout', '-q', main])
  commitFile(repoRoot, 'p.txt', 'ours\n', 'ours')
  gitMayFail(repoRoot, [command, `${main}~1..other`])
}
const operationOf = async (repoRoot) => (await getGitRepositoryStatus(repoRoot)).operation
const subjects = (repoRoot, count) => runGit(repoRoot, ['log', `-${count}`, '--format=%s']).trim().split('\n')

test('a commit made between two commits of a longer cherry-pick leaves the rest to continue', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    pickThree(repoRoot)
    const first = await operationOf(repoRoot)
    assert.deepEqual([first.kind, first.paused, first.remaining], ['cherry_pick', undefined, 2])
    write(repoRoot, 'p.txt', 'both\n')
    runGit(repoRoot, ['commit', '-q', '-am', 'by hand'])
    const paused = await operationOf(repoRoot)
    assert.deepEqual([paused.kind, paused.paused, paused.remaining], ['cherry_pick', true, 2])
    // Git's own abort would forget the operation here and undo nothing.
    assert.equal((await abortGitOperation(repoRoot, { operationId: paused.id })).error, 'cannot_rewind')
    assert.deepEqual(await continueGitOperation(repoRoot, { operationId: paused.id }), { ok: true, action: 'continue', stopped: false })
    assert.deepEqual(subjects(repoRoot, 4), ['p3', 'p2', 'by hand', 'ours'])
    assert.equal((await operationOf(repoRoot)).kind, 'none')
  })
})

test('a cherry-picked commit with nothing left to commit is skipped, keeping unrelated edits', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    pickThree(repoRoot)
    write(repoRoot, 'a.txt', 'unrelated\n')
    const { id } = await operationOf(repoRoot)
    write(repoRoot, 'p.txt', 'changed\n')
    runGit(repoRoot, ['add', 'p.txt'])
    assert.equal((await skipGitCommit(repoRoot, { operationId: id })).error, 'not_empty')
    write(repoRoot, 'p.txt', 'ours\n')
    runGit(repoRoot, ['add', 'p.txt'])
    assert.deepEqual(await skipGitCommit(repoRoot, { operationId: id }), { ok: true, action: 'skip', stopped: false })
    assert.deepEqual(subjects(repoRoot, 3), ['p3', 'p2', 'ours'])
    assert.equal(read(repoRoot, 'a.txt').trim(), 'unrelated')
  })
})

test('a single reverted commit with nothing left to commit is skipped', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'p.txt', 'one\n', 'one')
    commitFile(repoRoot, 'p.txt', 'two\n', 'two')
    commitFile(repoRoot, 'p.txt', 'three\n', 'three')
    gitMayFail(repoRoot, ['revert', '--no-edit', 'HEAD~1'])
    write(repoRoot, 'p.txt', 'three\n')
    runGit(repoRoot, ['add', 'p.txt'])
    const { kind, id } = await operationOf(repoRoot)
    assert.equal(kind, 'revert')
    assert.equal((await skipGitCommit(repoRoot, { operationId: id })).ok, true)
    assert.equal((await operationOf(repoRoot)).kind, 'none')
    assert.deepEqual(subjects(repoRoot, 1), ['three'])
  })
})

test('a stateless conflict with other labels is not read as a stash pop', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    divergeOn(repoRoot, ['a.txt'])
    write(repoRoot, 'a.txt', 'local\n')
    gitMayFail(repoRoot, ['checkout', '-m', 'other'])
    const status = await getGitRepositoryStatus(repoRoot)
    assert.ok(status.entries.some((entry) => entry.isConflicted))
    assert.deepEqual([status.operation.kind, status.operation.stashPop], ['none', false])
  })
})

test('a refusal reads as a plain headline and Git\'s own reason, without the command line', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    const run = await continueGitOperation(repoRoot)
    assert.equal(run.error, 'no_operation')
    const { createGitBranch } = await import('../../src/main/tools/git-tools-branches.mjs')
    await createGitBranch(repoRoot, { name: 'dup' })
    const again = await createGitBranch(repoRoot, { name: 'dup' })
    assert.match(again.message, /^Git didn't create the branch\.\n.*dup/)
    assert.doesNotMatch(again.message, /core\.fsmonitor|Command failed/)
  })
})
