import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { createGitBranch, listGitBranches, parseWorktreeList, pathsOverlap, switchGitBranch } from '../../src/main/tools/git-tools-branches.mjs'
import { getGitHeaderStatus, getGitRepositoryStatus } from '../../src/main/tools/git-tools-core.mjs'
import { createRepoBusyCheck } from '../../src/main/ipc-handlers/git.mjs'
import { HAS_GIT, runGit, commitFile, withTempRepo } from '../helpers/git-tools-fixture.mjs'

const head = (repoRoot) => runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim()

test('branches list newest first, the current one marked, with branches open in other worktrees', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    const main = head(repoRoot)
    runGit(repoRoot, ['branch', 'older'])
    runGit(repoRoot, ['commit', '-q', '--allow-empty', '--date=2030-01-01T00:00:00', '-m', 'second'])
    runGit(repoRoot, ['branch', 'elsewhere'])
    runGit(repoRoot, ['branch', 'gone'])
    const other = `${repoRoot}-wt`
    const missing = `${repoRoot}-missing`
    runGit(repoRoot, ['worktree', 'add', '-q', other, 'elsewhere'])
    runGit(repoRoot, ['worktree', 'add', '-q', missing, 'gone'])
    fs.rmSync(missing, { recursive: true, force: true })
    try {
      const listed = await listGitBranches(repoRoot)
      assert.equal(listed.ok, true)
      assert.equal(listed.current, main)
      assert.equal(listed.branches.at(-1).name, 'older')
      const elsewhere = listed.branches.find((branch) => branch.name === 'elsewhere')
      // Git answers with the real location; the temp folder may be given by a short Windows name.
      assert.equal(fs.realpathSync.native(elsewhere.worktreePath), fs.realpathSync.native(other))
      assert.equal(elsewhere.worktreeMissing, false)
      assert.equal(listed.branches.find((branch) => branch.name === 'gone').worktreeMissing, true)
      assert.equal(listed.worktrees.length, 2)

      // Git refuses a branch open in another worktree; the reason comes back as Git's.
      const refused = await switchGitBranch(repoRoot, { name: 'elsewhere' })
      assert.equal(refused.ok, false)
      assert.equal(refused.error, 'switch_failed')
      assert.equal(head(repoRoot), main)
    } finally {
      fs.rmSync(other, { recursive: true, force: true })
    }
  })
})

test('switch takes only an exact local branch and keeps work Git would overwrite', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    const main = head(repoRoot)
    runGit(repoRoot, ['branch', 'topic'])
    assert.equal((await switchGitBranch(repoRoot, { name: 'topi' })).error, 'no_such_branch')
    assert.deepEqual(await switchGitBranch(repoRoot, { name: 'topic' }), { ok: true, action: 'switch', branch: 'topic' })
    assert.equal(head(repoRoot), 'topic')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'topic\n')
    runGit(repoRoot, ['commit', '-q', '-am', 'topic change'])
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'local edit\n')
    const blocked = await switchGitBranch(repoRoot, { name: main })
    assert.equal(blocked.error, 'switch_failed')
    assert.match(blocked.message, /a\.txt/)
    // Git's own words, without the marks it writes for a terminal.
    assert.doesNotMatch(blocked.message, /^(error|fatal): |\nAborting$/m)
    assert.equal(head(repoRoot), 'topic')
    assert.equal(fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8'), 'local edit\n')
  })
})

test('switching waits while a merge is in progress or an agent turn runs in the repo', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'base\n', 'base')
    const main = head(repoRoot)
    runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'theirs\n')
    runGit(repoRoot, ['commit', '-q', '-am', 'theirs'])
    runGit(repoRoot, ['checkout', '-q', main])
    assert.equal((await switchGitBranch(repoRoot, { name: 'other', isRepoBusy: async () => true })).error, 'repo_busy')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'ours\n')
    runGit(repoRoot, ['commit', '-q', '-am', 'ours'])
    try { runGit(repoRoot, ['merge', 'other']) } catch { /* conflict */ }
    assert.equal((await switchGitBranch(repoRoot, { name: 'other' })).error, 'operation_in_progress')
    assert.equal((await createGitBranch(repoRoot, { name: 'side' })).error, 'operation_in_progress')
  })
})

test('create checks the name with Git, then switches to the new branch', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    for (const bad of ['', 'two words', 'a..b', '-x', 'end.lock']) {
      assert.equal((await createGitBranch(repoRoot, { name: bad })).error, 'invalid_branch_name', bad)
    }
    assert.deepEqual(await createGitBranch(repoRoot, { name: 'feature/new' }), { ok: true, action: 'create', branch: 'feature/new' })
    assert.equal(head(repoRoot), 'feature/new')
    assert.equal((await createGitBranch(repoRoot, { name: 'feature/new' })).error, 'create_branch_failed')
  })
})

test('a repository is busy while a turn runs in a project that is it, inside it, or holds it', async () => {
  const runs = [{ projectId: 'p' }]
  const paths = { p: path.join('C:', 'work', 'repo', 'app') }
  const busy = createRepoBusyCheck({ runRegistry: { list: () => runs }, resolveProjectPath: ({ projectId }) => paths[projectId] || '' })
  assert.equal(await busy(path.join('C:', 'work', 'repo')), true)
  assert.equal(await busy(path.join('C:', 'work', 'repo', 'app')), true)
  assert.equal(await busy(path.join('C:', 'work', 'repo-two')), false)
  assert.equal(pathsOverlap(path.join('C:', 'work'), path.join('C:', 'work', 'repo')), true)
  assert.equal(await createRepoBusyCheck({ runRegistry: { list: () => [] } })('x'), false)
  // An agent's reviewed changes being applied hold the repository too, with no turn running.
  const applying = createRepoBusyCheck({ runRegistry: { list: () => [] }, listApplyingRoots: () => [paths.p] })
  assert.equal(await applying(path.join('C:', 'work', 'repo')), true)
  assert.equal(await applying(path.join('C:', 'work', 'repo-two')), false)
})

test('a repository is busy while a turn runs in a project opened through a linked folder', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    runGit(repoRoot, ['branch', 'other'])
    const link = `${repoRoot}-link`
    fs.symlinkSync(repoRoot, link, 'junction')
    try {
      const isRepoBusy = createRepoBusyCheck({ runRegistry: { list: () => [{ projectId: 'p' }] }, resolveProjectPath: () => link })
      assert.equal(await isRepoBusy(fs.realpathSync.native(repoRoot)), true)
      assert.equal(await isRepoBusy(`${fs.realpathSync.native(repoRoot)}-two`), false)
      const refused = await switchGitBranch(link, { name: 'other', isRepoBusy })
      assert.equal(refused.error, 'repo_busy')
      // The folder that is open is not listed as another worktree.
      assert.deepEqual((await listGitBranches(link)).worktrees, [])
    } finally {
      fs.unlinkSync(link)
    }
  })
})

test('worktree porcelain is read with its prunable flag', () => {
  const list = parseWorktreeList('worktree /r\nHEAD 1\nbranch refs/heads/main\n\nworktree /w\nHEAD 2\nbranch refs/heads/x\nprunable gitdir file points to non-existent location\n\nworktree /d\nHEAD 3\ndetached\n')
  assert.deepEqual(list.map((tree) => [tree.branch, tree.prunable]), [['main', false], ['x', true], ['', false]])
})

test('a branch that shares its name with a tag keeps its own name and can be switched to', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    runGit(repoRoot, ['branch', 'v2'])
    runGit(repoRoot, ['commit', '-q', '--allow-empty', '-m', 'second'])
    runGit(repoRoot, ['tag', 'v2'])
    const listed = await listGitBranches(repoRoot)
    assert.ok(listed.branches.some((branch) => branch.name === 'v2'))
    assert.deepEqual(await switchGitBranch(repoRoot, { name: 'v2' }), { ok: true, action: 'switch', branch: 'v2' })
    assert.equal(runGit(repoRoot, ['symbolic-ref', 'HEAD']).trim(), 'refs/heads/v2')
    assert.equal((await listGitBranches(repoRoot)).current, 'v2')
    assert.equal((await getGitRepositoryStatus(repoRoot)).branch, 'v2')
    assert.equal((await getGitHeaderStatus(repoRoot)).branch, 'v2')
  })
})

// Windows only: elsewhere an open file can be replaced.
test('a switch that leaves a held file behind says which one', { skip: !HAS_GIT || process.platform !== 'win32' }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'b.txt', 'one\n', 'first')
    const main = head(repoRoot)
    runGit(repoRoot, ['switch', '-q', '-c', 'other'])
    commitFile(repoRoot, 'b.txt', 'two, longer\n', 'second')
    runGit(repoRoot, ['switch', '-q', main])
    // Windows PowerShell can open a file without letting others delete it.
    const held = path.join(repoRoot, 'b.txt')
    const holder = spawn('powershell.exe', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${held}','Open','Read','Read'); 'held'; [void][Console]::In.ReadLine(); $f.Close()`], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    try {
      await once(holder.stdout, 'data')
      const switched = await switchGitBranch(repoRoot, { name: 'other' })
      assert.equal(switched.ok, true)
      assert.equal(head(repoRoot), 'other')
      assert.match(switched.notice, /^Switched to other, but Git could not update every file:\n.*b\.txt/)
      assert.match(fs.readFileSync(held, 'utf8'), /^one/)
    } finally {
      const closed = once(holder, 'close')
      holder.stdin.end('\n')
      await closed
    }
  })
})

test('a file another program locks keeps the branch in the header', { skip: !HAS_GIT || process.platform !== 'win32' }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'b.txt', 'one\n', 'first')
    fs.writeFileSync(path.join(repoRoot, 'b.txt'), 'two\n')
    const held = path.join(repoRoot, 'b.txt')
    // No sharing at all: Git cannot read the file to count its lines.
    const holder = spawn('powershell.exe', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${held}','Open','Read','None'); 'held'; [void][Console]::In.ReadLine(); $f.Close()`], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    try {
      await once(holder.stdout, 'data')
      const status = await getGitHeaderStatus(repoRoot)
      assert.equal(status.ok, true)
      assert.equal(status.branch, head(repoRoot))
    } finally {
      const closed = once(holder, 'close')
      holder.stdin.end('\n')
      await closed
    }
  })
})

test('a folder that is gone is named, not mistaken for a missing Git or repository', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const gone = path.join(repoRoot, 'gone')
    const listed = await listGitBranches(gone)
    assert.deepEqual([listed.ok, listed.error], [false, 'git_error'])
    assert.match(listed.message, /no longer exists: .*gone/)
  })
})
