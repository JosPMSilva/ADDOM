import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { commitGitStaged, getGitFileDiff, getGitRepositoryStatus, gitCheckoutFile, gitCommit, gitDiff, gitLog, gitStatus, restoreGitFile, stageGitFile } from '../../src/main/tools/git-tools.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { HAS_GIT, runGit, commitFile, commitAll, withTempRepo } from '../helpers/git-tools-fixture.mjs'


test('repository status shows the effective author and committer before committing', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const result = await getGitRepositoryStatus(repoRoot)
    assert.deepEqual(result.commitIdentity.author, { name: 'ADDOM Test', email: 'test@addom.local' })
    assert.deepEqual(result.commitIdentity.committer, result.commitIdentity.author)
  })
})


test('toAISDKTools exposes the full git tool catalog in the base tool surface', () => {
  const tools = toAISDKTools('ask', false)
  assert.equal(Boolean(tools.git_status), true)
  assert.equal(Boolean(tools.git_diff), true)
  assert.equal(Boolean(tools.git_log), true)
  assert.equal(Boolean(tools.git_commit), true)
  assert.equal(Boolean(tools.git_checkout_file), true)
})


test('toAISDKTools ignores removed legacy git/file permission gating flags', () => {
  const baseline = toAISDKTools('ask', false)
  const legacyRestricted = toAISDKTools('ask', false, {
    writeFileEnabled: true,
    gitWriteEnabled: false,
    gitReadEnabled: false,
  })
  const legacyEnabled = toAISDKTools('ask', false, {
    gitWriteEnabled: true,
    writeFileEnabled: true,
  })

  for (const toolName of ['git_status', 'git_diff', 'git_log', 'git_commit', 'git_checkout_file']) {
    assert.equal(Boolean(baseline[toolName]), true)
    assert.equal(Boolean(legacyRestricted[toolName]), true)
    assert.equal(Boolean(legacyEnabled[toolName]), true)
  }
})


test('toAISDKTools reserves MoA gating for agent tools without changing git tool exposure', () => {
  const withoutMoa = toAISDKTools('ask', false)
  const withMoa = toAISDKTools('ask', true)

  for (const toolName of ['git_status', 'git_diff', 'git_log', 'git_commit', 'git_checkout_file']) {
    assert.equal(Boolean(withoutMoa[toolName]), true)
    assert.equal(Boolean(withMoa[toolName]), true)
  }
  assert.equal(Boolean(withoutMoa.delegate_to_agents), false)
  assert.equal(Boolean(withoutMoa.delegate_tasks), false)
  assert.equal(Boolean(withoutMoa.agent_catalog), false)
  assert.equal(Boolean(withoutMoa.apply_artifact_revision), false)
  assert.equal(Boolean(withMoa.delegate_to_agents), false)
  assert.equal(Boolean(withMoa.delegate_tasks), true)
  assert.equal(Boolean(withMoa.agent_catalog), true)
  assert.equal(Boolean(withMoa.apply_artifact_revision), true)
})


test('git repository discovery canonicalizes Windows junction aliases', {
  skip: process.platform !== 'win32' || !HAS_GIT,
}, async (t) => {
  await withTempRepo(async (repoRoot) => {
    const aliasRoot = `${repoRoot}-alias`
    try {
      fs.symlinkSync(repoRoot, aliasRoot, 'junction')
    } catch (error) {
      t.skip(`Directory junctions are unavailable: ${error.code || error.message}`)
      return
    }
    try {
      const result = await getGitRepositoryStatus(aliasRoot)
      assert.equal(result.ok, true)
      assert.equal(result.status, 'ok')
      assert.equal(result.projectRoot, result.repoRoot)
      assert.equal(path.basename(result.repoRoot), path.basename(repoRoot))
    } finally {
      fs.rmSync(aliasRoot, { recursive: true, force: true })
    }
  })
})


test('gitStatus and gitDiff report working tree changes', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nchanged\n', 'utf8')

    const status = await gitStatus(repoRoot, { short: true })
    assert.match(String(status), /a\.txt/i)
    assert.match(String(status), /\bM\b/)

    const diff = await gitDiff(repoRoot, { path: 'a.txt', staged: false })
    assert.match(String(diff), /\+changed/)
  })
})


test('gitLog returns recent commits with one-line format', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const log = await gitLog(repoRoot, { max_count: 1 })
    assert.match(String(log), /initial commit/i)
  })
})


test('gitCommit stages selected paths and creates a commit', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\ncommit change\n', 'utf8')
    const result = await gitCommit(repoRoot, {
      message: 'update a',
      paths: ['a.txt'],
    })
    assert.match(String(result), /Commit created\./i)
    assert.match(String(result), /update a/i)

    const log = await gitLog(repoRoot, { max_count: 1 })
    assert.match(String(log), /update a/i)
  })
})


test('gitCommit never resolves a conflict by staging it', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const file = path.join(repoRoot, 'a.txt')
    runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
    commitFile(repoRoot, 'a.txt', 'theirs\n', 'theirs')
    runGit(repoRoot, ['checkout', '-q', '-'])
    commitFile(repoRoot, 'a.txt', 'ours\n', 'ours')
    assert.throws(() => runGit(repoRoot, ['merge', 'other']))
    const unmerged = () => runGit(repoRoot, ['ls-files', '-u']).trim().split('\n').filter(Boolean).length

    await assert.rejects(gitCommit(repoRoot, { message: 'all', add_all: true }), { code: 'unresolved_conflicts', message: /a\.txt/ })
    await assert.rejects(gitCommit(repoRoot, { message: 'named', paths: ['a.txt'] }), { code: 'conflict_markers_left', message: /a\.txt/ })
    assert.equal(unmerged(), 3)

    fs.writeFileSync(file, 'both\n')
    assert.match(await gitCommit(repoRoot, { message: 'merged', paths: ['a.txt'] }), /merged/)
    assert.equal(unmerged(), 0)
  })
})


test('gitCheckoutFile restores a file from HEAD', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nchanged locally\n', 'utf8')
    const output = await gitCheckoutFile(repoRoot, { path: 'a.txt', ref: 'HEAD' })
    assert.match(String(output), /Restored "a\.txt" from HEAD\./i)
    const content = fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8')
    assert.equal(content.replace(/\r\n/g, '\n'), 'hello\n')
  })
})


test('getGitRepositoryStatus returns repo-wide staged and unstaged file state', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'b.txt', 'base\n', 'add b')

    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nstaged change\n', 'utf8')
    runGit(repoRoot, ['add', '--', 'a.txt'])
    fs.writeFileSync(path.join(repoRoot, 'b.txt'), 'base\nunstaged change\n', 'utf8')

    const status = await getGitRepositoryStatus(repoRoot)
    assert.equal(status.ok, true)
    assert.equal(status.status, 'ok')
    assert.equal(status.totals.staged, 1)
    assert.equal(status.totals.unstaged, 1)

    const stagedEntry = status.entries.find((entry) => entry.projectRelativePath === 'a.txt')
    const unstagedEntry = status.entries.find((entry) => entry.projectRelativePath === 'b.txt')
    assert.equal(stagedEntry?.hasStagedChanges, true)
    assert.equal(stagedEntry?.hasUnstagedChanges, false)
    assert.equal(stagedEntry?.stagedAddedLines, 1)
    assert.equal(stagedEntry?.stagedDeletedLines, 0)
    assert.equal(unstagedEntry?.hasStagedChanges, false)
    assert.equal(unstagedEntry?.hasUnstagedChanges, true)
    assert.equal(unstagedEntry?.unstagedAddedLines, 1)
    assert.equal(unstagedEntry?.unstagedDeletedLines, 0)
  })
})


test('getGitRepositoryStatus counts untracked text lines of any size and leaves binary files out', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'without-newline.txt'), 'one\ntwo', 'utf8')
    fs.writeFileSync(path.join(repoRoot, 'crlf.txt'), 'one\r\ntwo\r\n', 'utf8')
    fs.writeFileSync(path.join(repoRoot, 'empty.txt'), '', 'utf8')
    fs.writeFileSync(path.join(repoRoot, 'binary.bin'), Buffer.from([65, 0, 10, 66]))
    fs.writeFileSync(path.join(repoRoot, 'huge.txt'), 'a\n'.repeat(1024 * 1024 + 1), 'utf8')
    const status = await getGitRepositoryStatus(repoRoot)
    const entries = new Map(status.entries.map((entry) => [entry.projectRelativePath, entry]))
    assert.equal(entries.get('without-newline.txt').unstagedAddedLines, 2)
    assert.equal(entries.get('crlf.txt').unstagedAddedLines, 2)
    assert.equal(entries.get('empty.txt').unstagedAddedLines, 0)
    assert.equal(entries.get('binary.bin').unstagedAddedLines, 0)
    assert.equal(entries.get('binary.bin').isBinary, true)
    assert.equal(entries.get('huge.txt').unstagedAddedLines, 1024 * 1024 + 1)
  })
})


test('getGitRepositoryStatus treats untracked files as unstaged only', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'new.txt'), 'untracked\n', 'utf8')

    const status = await getGitRepositoryStatus(repoRoot)
    const entry = status.entries.find((candidate) => candidate.projectRelativePath === 'new.txt')
    assert.equal(entry?.unstagedAddedLines, 1)
    assert.equal(entry?.unstagedDeletedLines, 0)

    assert.equal(entry?.isUntracked, true)
    assert.equal(entry?.hasStagedChanges, false)
    assert.equal(entry?.hasUnstagedChanges, true)
    assert.equal(status.totals.staged, 0)
    assert.equal(status.totals.unstaged, 1)
  })
})


test('getGitRepositoryStatus marks renamed files explicitly', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    runGit(repoRoot, ['mv', 'a.txt', 'renamed.txt'])

    const status = await getGitRepositoryStatus(repoRoot)
    const entry = status.entries.find((candidate) => candidate.projectRelativePath === 'renamed.txt')
    assert.equal(entry?.isRenamed, true)
    assert.equal(entry?.previousProjectRelativePath, 'a.txt')
    assert.equal(entry?.inlineUnsupportedReason, 'rename')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'renamed.txt', scope: 'staged' })
    assert.equal(diff.ok, true)
    assert.equal(diff.status, 'detail')
    assert.equal(diff.detailKind, 'rename')
    assert.equal(diff.detail?.previousProjectRelativePath, 'a.txt')
  })
})


test('getGitRepositoryStatus marks binary files as unsupported', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'image.bin'), Buffer.from([0, 159, 146, 150, 0, 13, 10]))
    commitAll(repoRoot, 'add binary')
    fs.writeFileSync(path.join(repoRoot, 'image.bin'), Buffer.from([1, 2, 3, 4, 5, 6, 7]))

    const status = await getGitRepositoryStatus(repoRoot)
    const entry = status.entries.find((candidate) => candidate.projectRelativePath === 'image.bin')
    assert.equal(entry?.isBinary, true)
    assert.equal(entry?.unsupportedReason, 'binary_file')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'image.bin', scope: 'unstaged' })
    assert.equal(diff.ok, true)
    assert.equal(diff.status, 'detail')
    assert.equal(diff.detailKind, 'binary_file')
  })
})


test('getGitRepositoryStatus marks submodule changes as unsupported', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const submoduleOrigin = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-submodule-origin-'))
    try {
      runGit(submoduleOrigin, ['init'])
      runGit(submoduleOrigin, ['config', 'user.email', 'test@addom.local'])
      runGit(submoduleOrigin, ['config', 'user.name', 'ADDOM Test'])
      fs.writeFileSync(path.join(submoduleOrigin, 'nested.txt'), 'nested\n', 'utf8')
      runGit(submoduleOrigin, ['add', '.'])
      runGit(submoduleOrigin, ['commit', '-m', 'initial nested'])

      runGit(repoRoot, ['-c', 'protocol.file.allow=always', 'submodule', 'add', submoduleOrigin, 'vendor/nested'])
      commitAll(repoRoot, 'add submodule')

      fs.writeFileSync(path.join(repoRoot, 'vendor/nested/nested.txt'), 'nested changed\n', 'utf8')

      const status = await getGitRepositoryStatus(repoRoot)
      const entry = status.entries.find((candidate) => candidate.projectRelativePath === 'vendor/nested')
      assert.equal(entry?.isSubmodule, true)
      assert.equal(entry?.unsupportedReason, 'submodule')

      const diff = await getGitFileDiff(repoRoot, { filePath: 'vendor/nested', scope: 'unstaged' })
      assert.equal(diff.ok, true)
      assert.equal(diff.status, 'detail')
      assert.equal(diff.detailKind, 'submodule')
      assert.equal(Boolean(diff.detail?.indexOid), true)
    } finally {
      fs.rmSync(submoduleOrigin, { recursive: true, force: true })
    }
  })
})


test('getGitRepositoryStatus marks merge conflicts as unmerged and blocks inline diff actions', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const baseBranch = runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'base\nshared\n', 'utf8')
    commitAll(repoRoot, 'prepare conflict base')

    runGit(repoRoot, ['checkout', '-b', 'feature/conflict'])
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'base\nfeature branch\n', 'utf8')
    commitAll(repoRoot, 'feature change')

    runGit(repoRoot, ['checkout', baseBranch])
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'base\nmain branch\n', 'utf8')
    commitAll(repoRoot, 'main change')

    try {
      runGit(repoRoot, ['merge', 'feature/conflict'])
    } catch {
      // Expected merge conflict.
    }

    const status = await getGitRepositoryStatus(repoRoot)
    const entry = status.entries.find((candidate) => candidate.projectRelativePath === 'a.txt')
    assert.equal(entry?.isConflicted, true)
    assert.equal(entry?.unsupportedReason, 'merge_conflict')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    assert.equal(diff.ok, true)
    assert.equal(diff.status, 'detail')
    assert.equal(diff.detailKind, 'merge_conflict')
    // The card reads the working file, markers and all.
    assert.equal(diff.detail.conflictKind, 'both_modified')
    assert.equal(diff.detail.binary, false)
    assert.match(diff.detail.previewContent, /^<<<<<<< /m)
  })
})


test('restoreGitFile restores an unstaged deleted file from the index', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.unlinkSync(path.join(repoRoot, 'a.txt'))

    const result = await restoreGitFile(repoRoot, { filePath: 'a.txt' })
    assert.equal(result.ok, true)
    assert.equal(result.action, 'restore_file')

    const content = fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(content, 'hello\n')
    const status = runGit(repoRoot, ['status', '--short', '--', 'a.txt'])
    assert.equal(status.trim(), '')
  })
})


test('restoreGitFile discards an unstaged edit but keeps the staged one, and leaves untracked files alone', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const file = path.join(repoRoot, 'a.txt')
    fs.writeFileSync(file, 'hello\nstaged\n', 'utf8')
    runGit(repoRoot, ['add', '--', 'a.txt'])
    fs.writeFileSync(file, 'hello\nstaged\nagent edit\n', 'utf8')

    const result = await restoreGitFile(repoRoot, { filePath: 'a.txt' })
    assert.equal(result.ok, true)
    assert.equal(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'hello\nstaged\n')
    assert.equal(runGit(repoRoot, ['status', '--short', '--', 'a.txt']).trim(), 'M  a.txt')

    fs.writeFileSync(path.join(repoRoot, 'new.txt'), 'new\n', 'utf8')
    const untracked = await restoreGitFile(repoRoot, { filePath: 'new.txt' })
    assert.equal(untracked.ok, false)
    assert.equal(fs.existsSync(path.join(repoRoot, 'new.txt')), true)
  })
})

test('stageGitFile stages one changed file without staging adjacent worktree changes', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nchanged\n', 'utf8')
    fs.writeFileSync(path.join(repoRoot, 'other.txt'), 'other\n', 'utf8')

    const result = await stageGitFile(repoRoot, { filePath: 'a.txt' })
    assert.equal(result.ok, true)
    assert.equal(result.action, 'stage_file')
    assert.match(runGit(repoRoot, ['diff', '--cached', '--name-only']), /^a\.txt$/m)
    assert.doesNotMatch(runGit(repoRoot, ['diff', '--cached', '--name-only']), /other\.txt/)
    assert.match(runGit(repoRoot, ['status', '--short']), /^\?\? other\.txt$/m)
  })
})


test('commitGitStaged creates a commit from already staged changes only', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nstaged only\n', 'utf8')
    runGit(repoRoot, ['add', '--', 'a.txt'])

    const result = await commitGitStaged(repoRoot, { message: 'staged commit' })
    assert.equal(result.ok, true)
    assert.match(String(result.summary || ''), /staged commit/)

    const log = await gitLog(repoRoot, { max_count: 1 })
    assert.match(String(log), /staged commit/)
  })
})


test('git tools reject path traversal outside project root', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    await assert.rejects(
      () => gitDiff(repoRoot, { path: '../outside.txt' }),
      /escapes the project root/i,
    )
    await assert.rejects(
      () => gitCheckoutFile(repoRoot, { path: '../outside.txt' }),
      /escapes the project root/i,
    )
  })
})


test('Git accepts a commit subject with a substantial body', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'body.txt'), 'change\n')
    runGit(repoRoot, ['add', '--', 'body.txt'])
    const message = `Explain the change\n\n${'Reason and validation details. '.repeat(30)}`.trim()
    const result = await commitGitStaged(repoRoot, { message })
    assert.equal(result.ok, true)
    assert.equal(result.message, message)
  })
})

test('git tools outside a repository reply in one line and work once the folder becomes one', { skip: !HAS_GIT }, async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-not-a-repo-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  try { runGit(folder, ['rev-parse', '--show-toplevel']); t.skip('temp folder sits inside a repository'); return } catch { /* expected */ }
  fs.writeFileSync(path.join(folder, 'a.txt'), 'one\n', 'utf8')

  for (const call of [
    () => gitStatus(folder, {}),
    () => gitDiff(folder, {}),
    () => gitLog(folder, {}),
    () => gitCheckoutFile(folder, { path: 'a.txt' }),
  ]) {
    await assert.rejects(call, (error) => {
      assert.match(error.message, /^This project folder is not a git repository/)
      assert.doesNotMatch(error.message, /Command failed|stderr|fatal:/)
      return true
    })
  }

  runGit(folder, ['init'])
  assert.match(await gitStatus(folder, {}), /a\.txt/)
})

test('gitLog lists commits that change no files when asked for the whole repository', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    runGit(repoRoot, ['commit', '--allow-empty', '-m', 'Empty start'])
    assert.match(String(await gitLog(repoRoot, { max_count: 3 })), /Empty start/)
    assert.match(String(await gitLog(repoRoot, { path: '.', max_count: 3 })), /Empty start/)
  })
})

test('gitLog lists commits that change no files when asked for the whole repository', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    runGit(repoRoot, ['commit', '--allow-empty', '-m', 'Empty start'])
    assert.match(String(await gitLog(repoRoot, { max_count: 3 })), /Empty start/)
    assert.match(String(await gitLog(repoRoot, { path: '.', max_count: 3 })), /Empty start/)
  })
})
