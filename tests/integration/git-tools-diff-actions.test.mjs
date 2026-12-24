import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { discardGitLines, discardGitHunk, getGitFileDiff, stageGitAll, stageGitFile, stageGitLines, stageGitHunk, unstageGitAll, unstageGitFile, unstageGitHunk, unstageGitLines } from '../../src/main/tools/git-tools.mjs'
import { HAS_GIT, runGit, commitFile, commitAll, createNumberedFile, withTempRepo } from '../helpers/git-tools-fixture.mjs'


test('getGitFileDiff returns structured current-file hunks for unstaged changes', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 changed\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt' })
    assert.equal(diff.ok, true)
    assert.equal(diff.status, 'ok')
    assert.equal(diff.relativePath, 'a.txt')
    assert.equal(diff.hunkCount, 2)
    assert.equal(diff.hunks[0].kind, 'modified')
    assert.equal(diff.hunks[1].kind, 'deleted')
    assert.match(diff.hunks[0].header, /^@@ -1,5 \+1,5 @@/)
    assert.match(diff.hunks[0].previewText, /-line 2/)
    assert.match(diff.hunks[0].patchText, /^diff --git a\/a\.txt b\/a\.txt/m)
    assert.match(diff.hunks[1].previewText, /-line 12/)
  })
})


test('stageGitHunk stages only the selected unstaged hunk', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 changed\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt' })
    assert.equal(diff.status, 'ok')
    assert.equal(diff.hunks.length, 2)

    const stageResult = await stageGitHunk(repoRoot, {
      filePath: 'a.txt',
      hunkId: diff.hunks[0].id,
    })
    assert.equal(stageResult.ok, true)

    const cachedDiff = runGit(repoRoot, ['diff', '--cached', '--', 'a.txt'])
    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.match(cachedDiff, /line 2 changed/)
    assert.doesNotMatch(cachedDiff, /line 12/)
    assert.match(workingDiff, /-line 12/)
    assert.doesNotMatch(workingDiff, /line 2 changed/)
  })
})


test('discardGitHunk reverses only the selected unstaged hunk in the working tree', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 changed\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt' })
    assert.equal(diff.status, 'ok')

    const discardResult = await discardGitHunk(repoRoot, {
      filePath: 'a.txt',
      hunkId: diff.hunks[1].id,
    })
    assert.equal(discardResult.ok, true)

    const content = fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8').replace(/\r\n/g, '\n')
    assert.match(content, /line 12\n/)

    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.match(workingDiff, /line 2 changed/)
    assert.doesNotMatch(workingDiff, /line 12/)
  })
})


test('stageGitHunk returns stale_hunk when the current-file diff changed after selection', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    fs.writeFileSync(
      path.join(repoRoot, 'a.txt'),
      createNumberedFile().replace('line 2\n', 'line 2 changed\n'),
      'utf8',
    )

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt' })
    assert.equal(diff.status, 'ok')

    fs.writeFileSync(path.join(repoRoot, 'a.txt'), createNumberedFile(), 'utf8')

    const stageResult = await stageGitHunk(repoRoot, {
      filePath: 'a.txt',
      hunkId: diff.hunks[0].id,
    })
    assert.equal(stageResult.ok, false)
    assert.equal(stageResult.error, 'stale_hunk')
  })
})


test('getGitFileDiff returns a new-file diff for untracked files', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'new.txt'), 'untracked\n', 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'new.txt', scope: 'unstaged' })

    assert.equal(diff.ok, true)
    assert.equal(diff.status, 'ok')
    assert.equal(diff.scope, 'unstaged')
    assert.equal(diff.relativePath, 'new.txt')
    assert.equal(diff.hunkCount, 1)
    assert.equal(diff.addedLineCount, 1)
    assert.match(diff.rawDiff, /^--- \/dev\/null$/m)
    assert.match(diff.rawDiff, /^\+\+\+ b\/new\.txt$/m)
    assert.match(diff.rawDiff, /^\+untracked$/m)
  })
})


test('getGitFileDiff avoids quadratic line-action variants for large untracked files', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'large-new.txt'), createNumberedFile(604), 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'large-new.txt', scope: 'unstaged' })

    assert.equal(diff.ok, true)
    assert.equal(diff.status, 'ok')
    assert.equal(diff.hunkCount, 1)
    assert.equal(diff.hunks[0].segments.length, 1)
    assert.equal(diff.hunks[0].segments[0].lineActionEligible, true)
    assert.equal(diff.addedLineCount, 604)
  })
})


test('getGitFileDiff separates staged and unstaged scope for the current file', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 staged\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const initialUnstaged = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    assert.equal(initialUnstaged.status, 'ok')
    assert.equal(initialUnstaged.hunks.length, 2)

    const stageResult = await stageGitHunk(repoRoot, {
      filePath: 'a.txt',
      hunkId: initialUnstaged.hunks[0].id,
    })
    assert.equal(stageResult.ok, true)

    const stagedDiff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'staged' })
    const unstagedDiff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    assert.equal(stagedDiff.scope, 'staged')
    assert.equal(unstagedDiff.scope, 'unstaged')
    assert.equal(stagedDiff.status, 'ok')
    assert.equal(unstagedDiff.status, 'ok')
    assert.equal(stagedDiff.contentSource, 'index')
    assert.match(stagedDiff.previewContent, /line 2 staged/)
    assert.match(stagedDiff.rawDiff, /line 2 staged/)
    assert.doesNotMatch(stagedDiff.rawDiff, /line 12/)
    assert.match(unstagedDiff.rawDiff, /-line 12/)
    assert.doesNotMatch(unstagedDiff.rawDiff, /line 2 staged/)
  })
})


test('unstageGitHunk reverses only the selected staged hunk out of the index', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 staged\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const unstagedDiff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    await stageGitHunk(repoRoot, { filePath: 'a.txt', hunkId: unstagedDiff.hunks[0].id })

    const stagedDiff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'staged' })
    const unstageResult = await unstageGitHunk(repoRoot, {
      filePath: 'a.txt',
      hunkId: stagedDiff.hunks[0].id,
    })
    assert.equal(unstageResult.ok, true)

    const cachedDiff = runGit(repoRoot, ['diff', '--cached', '--', 'a.txt'])
    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.equal(cachedDiff.trim(), '')
    assert.match(workingDiff, /line 2 staged/)
    assert.match(workingDiff, /-line 12/)
  })
})


test('stageGitLines stages only an exact deterministic changed line segment', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 staged\n')
      .replace('line 3\n', 'line 3 staged\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    const lineSegment = diff.hunks[0]?.segments?.find((segment) => segment?.lineActionEligible)
    assert.equal(Boolean(lineSegment), true)

    const stageResult = await stageGitLines(repoRoot, {
      filePath: 'a.txt',
      hunkId: diff.hunks[0].id,
      startLine: lineSegment.selectableLineStart,
      endLine: lineSegment.selectableLineEnd,
    })
    assert.equal(stageResult.ok, true)

    const stagedDiff = runGit(repoRoot, ['diff', '--cached', '--', 'a.txt'])
    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.match(stagedDiff, /line 2 staged/)
    assert.match(stagedDiff, /line 3 staged/)
    assert.doesNotMatch(stagedDiff, /line 12/)
    assert.match(workingDiff, /-line 12/)
    assert.doesNotMatch(workingDiff, /line 2 staged/)
  })
})


test('discardGitLines reverts only an exact deterministic changed line segment', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 discard\n')
      .replace('line 3\n', 'line 3 discard\n')
      .replace('line 12\n', '')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    const lineSegment = diff.hunks[0]?.segments?.find((segment) => segment?.lineActionEligible)
    assert.equal(Boolean(lineSegment), true)

    const discardResult = await discardGitLines(repoRoot, {
      filePath: 'a.txt',
      hunkId: diff.hunks[0].id,
      startLine: lineSegment.selectableLineStart,
      endLine: lineSegment.selectableLineEnd,
    })
    assert.equal(discardResult.ok, true)

    const content = fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8').replace(/\r\n/g, '\n')
    assert.match(content, /line 2\nline 3\n/)
    assert.doesNotMatch(content, /line 2 discard/)
    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.match(workingDiff, /-line 12/)
    assert.doesNotMatch(workingDiff, /line 2 discard/)
  })
})


test('unstageGitLines reverses only an exact deterministic staged line segment', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(), 'expand a')

    const modified = createNumberedFile()
      .replace('line 2\n', 'line 2 staged\n')
      .replace('line 3\n', 'line 3 staged\n')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const unstagedDiff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    const lineSegment = unstagedDiff.hunks[0]?.segments?.find((segment) => segment?.lineActionEligible)
    await stageGitLines(repoRoot, {
      filePath: 'a.txt',
      hunkId: unstagedDiff.hunks[0].id,
      startLine: lineSegment.selectableLineStart,
      endLine: lineSegment.selectableLineEnd,
    })

    const stagedDiff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'staged' })
    const stagedSegment = stagedDiff.hunks[0]?.segments?.find((segment) => segment?.lineActionEligible)
    const unstageResult = await unstageGitLines(repoRoot, {
      filePath: 'a.txt',
      hunkId: stagedDiff.hunks[0].id,
      startLine: stagedSegment.selectableLineStart,
      endLine: stagedSegment.selectableLineEnd,
    })
    assert.equal(unstageResult.ok, true)

    const cachedDiff = runGit(repoRoot, ['diff', '--cached', '--', 'a.txt'])
    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.equal(cachedDiff.trim(), '')
    assert.match(workingDiff, /line 2 staged/)
    assert.match(workingDiff, /line 3 staged/)
  })
})


test('broader subset patch generation supports deterministic staged subsets inside one changed block', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', createNumberedFile(8), 'expand a')

    const modified = createNumberedFile(8)
      .replace('line 2\n', 'inserted alpha\ninserted beta\ninserted gamma\nline 2\n')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), modified, 'utf8')

    const diff = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    const subsetSegment = diff.hunks[0]?.segments?.find((segment) => (
      segment?.lineActionEligible
      && segment.selectableLineStart === segment.selectableLineEnd
    ))
    assert.equal(Boolean(subsetSegment), true)

    const stageResult = await stageGitLines(repoRoot, {
      filePath: 'a.txt',
      hunkId: diff.hunks[0].id,
      startLine: subsetSegment.selectableLineStart,
      endLine: subsetSegment.selectableLineEnd,
    })
    assert.equal(stageResult.ok, true)

    const cachedDiff = runGit(repoRoot, ['diff', '--cached', '--', 'a.txt'])
    const workingDiff = runGit(repoRoot, ['diff', '--', 'a.txt'])
    assert.match(cachedDiff, /\+inserted /)
    assert.equal((cachedDiff.match(/\+inserted /g) || []).length, 1)
    assert.equal((workingDiff.match(/\+inserted /g) || []).length, 2)
  })
})


test('getGitFileDiff returns deleted-file preview payloads for staged and unstaged deletes', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.unlinkSync(path.join(repoRoot, 'a.txt'))

    const unstagedDetail = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'unstaged' })
    assert.equal(unstagedDetail.ok, true)
    assert.equal(unstagedDetail.status, 'detail')
    assert.equal(unstagedDetail.detailKind, 'deleted_file')
    assert.equal(unstagedDetail.detail?.previewSource, 'index')
    assert.match(String(unstagedDetail.detail?.previewContent || ''), /hello/)

    runGit(repoRoot, ['add', '--', 'a.txt'])
    const stagedDetail = await getGitFileDiff(repoRoot, { filePath: 'a.txt', scope: 'staged' })
    assert.equal(stagedDetail.ok, true)
    assert.equal(stagedDetail.status, 'detail')
    assert.equal(stagedDetail.detail?.previewSource, 'head')
    assert.equal(stagedDetail.detail?.canUnstage, true)
  })
})


test('getGitFileDiff resolves deleted nested files after parent directory removal', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.mkdirSync(path.join(repoRoot, 'nested'))
    fs.writeFileSync(path.join(repoRoot, 'nested', 'deleted.txt'), 'nested content\n', 'utf8')
    commitAll(repoRoot, 'add nested file')

    fs.rmSync(path.join(repoRoot, 'nested'), { recursive: true, force: true })

    const detail = await getGitFileDiff(repoRoot, { filePath: 'nested/deleted.txt', scope: 'unstaged' })
    assert.equal(detail.ok, true)
    assert.equal(detail.status, 'detail')
    assert.equal(detail.detailKind, 'deleted_file')
    assert.equal(detail.detail?.previewSource, 'index')
    assert.match(String(detail.detail?.previewContent || ''), /nested content/)
  })
})


test('unstageGitFile unstages an ordinary modified file without changing its worktree content', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const content = 'hello\nmodified\n'
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), content, 'utf8')
    runGit(repoRoot, ['add', '--', 'a.txt'])

    const result = await unstageGitFile(repoRoot, { filePath: 'a.txt' })
    assert.equal(result.ok, true)
    assert.equal(result.action, 'unstage_file')
    assert.equal(runGit(repoRoot, ['diff', '--cached', '--name-only']).trim(), '')
    assert.match(runGit(repoRoot, ['diff', '--name-only']), /^a\.txt$/m)
    assert.equal(fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8').replace(/\r\n/g, '\n'), content)
  })
})


test('stageGitAll stages one section at a time: tracked changes or untracked files', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nmodified\n', 'utf8')
    fs.mkdirSync(path.join(repoRoot, 'new dir'))
    fs.writeFileSync(path.join(repoRoot, 'new dir', 'one.txt'), 'one\n', 'utf8')
    fs.writeFileSync(path.join(repoRoot, '[two].txt'), 'two\n', 'utf8')
    const staged = () => runGit(repoRoot, ['diff', '--cached', '--name-only']).trim().split(/\r?\n/).filter(Boolean).sort()

    const tracked = await stageGitAll(repoRoot, { only: 'tracked' })
    assert.equal(tracked.ok, true)
    assert.equal(tracked.only, 'tracked')
    assert.deepEqual(staged(), ['a.txt'])

    runGit(repoRoot, ['restore', '--staged', '--', '.'])
    const untracked = await stageGitAll(repoRoot, { only: 'untracked' })
    assert.equal(untracked.ok, true)
    // Names are taken literally, so a bracket is not read as a pattern.
    assert.deepEqual(staged(), ['[two].txt', 'new dir/one.txt'])
  })
})

test('unstageGitAll leaves a merge conflict in place and unstages everything else', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const branch = runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
    commitFile(repoRoot, 'loop.txt', 'base\n', 'base loop')
    commitFile(repoRoot, 'old name.txt', 'moved\n', 'add file to rename')
    runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
    commitFile(repoRoot, 'loop.txt', 'theirs\n', 'theirs')
    runGit(repoRoot, ['checkout', '-q', branch])
    commitFile(repoRoot, 'loop.txt', 'ours\n', 'ours')
    try { runGit(repoRoot, ['merge', 'other']) } catch { /* the conflict is the point */ }
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nstaged\n', 'utf8')
    runGit(repoRoot, ['add', 'a.txt'])
    runGit(repoRoot, ['mv', 'old name.txt', 'new name.txt'])

    const result = await unstageGitAll(repoRoot)
    assert.equal(result.ok, true)
    // The conflict keeps its unmerged entries; the edit and both sides of the rename leave the index.
    assert.match(runGit(repoRoot, ['ls-files', '-u']), /loop\.txt/)
    assert.equal(runGit(repoRoot, ['diff', '--cached', '--name-only', '--diff-filter=ACDMRTXB']).trim(), '')
    assert.match(runGit(repoRoot, ['status', '--short']), /^UU loop\.txt$/m)
  })
})

for (const only of ['tracked', '']) {
  test(`stageGitAll (${only || 'everything'}) leaves a merge conflict unresolved and stages the rest`, { skip: !HAS_GIT }, async () => {
    await withTempRepo(async (repoRoot) => {
      const branch = runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
      commitFile(repoRoot, 'loop.txt', 'base\n', 'base loop')
      commitFile(repoRoot, 'gone.txt', 'bye\n', 'add file to delete')
      runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
      commitFile(repoRoot, 'loop.txt', 'theirs\n', 'theirs')
      runGit(repoRoot, ['checkout', '-q', branch])
      commitFile(repoRoot, 'loop.txt', 'ours\n', 'ours')
      try { runGit(repoRoot, ['merge', 'other']) } catch { /* the conflict is the point */ }
      fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'hello\nedited\n', 'utf8')
      fs.rmSync(path.join(repoRoot, 'gone.txt'))
      fs.writeFileSync(path.join(repoRoot, 'new.txt'), 'new\n', 'utf8')

      const result = await stageGitAll(repoRoot, { only })
      assert.equal(result.ok, true)
      const status = runGit(repoRoot, ['status', '--short'])
      // Staging the conflicted file would mark it resolved with its markers still in it.
      assert.match(status, /^UU loop\.txt$/m)
      assert.match(status, /^M {2}a\.txt$/m)
      assert.match(status, /^D {2}gone\.txt$/m)
      assert.match(status, only === 'tracked' ? /^\?\? new\.txt$/m : /^A {2}new\.txt$/m)
    })
  })
}

test('stageGitAll and unstageGitAll mutate only the index for the whole repository', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const content = 'hello\nmodified\n'
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), content, 'utf8')
    fs.writeFileSync(path.join(repoRoot, 'other.txt'), 'other\n', 'utf8')

    const stageResult = await stageGitAll(repoRoot)
    assert.equal(stageResult.ok, true)
    assert.equal(stageResult.action, 'stage_all')
    assert.deepEqual(
      runGit(repoRoot, ['diff', '--cached', '--name-only']).trim().split(/\r?\n/).sort(),
      ['a.txt', 'other.txt'],
    )

    const unstageResult = await unstageGitAll(repoRoot)
    assert.equal(unstageResult.ok, true)
    assert.equal(unstageResult.action, 'unstage_all')
    assert.equal(runGit(repoRoot, ['diff', '--cached', '--name-only']).trim(), '')
    assert.equal(fs.readFileSync(path.join(repoRoot, 'a.txt'), 'utf8').replace(/\r\n/g, '\n'), content)
    assert.equal(fs.readFileSync(path.join(repoRoot, 'other.txt'), 'utf8').replace(/\r\n/g, '\n'), 'other\n')
  })
})


test('unstageGitFile unstages a staged deletion without restoring the worktree file', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.unlinkSync(path.join(repoRoot, 'a.txt'))
    runGit(repoRoot, ['add', '--', 'a.txt'])

    const result = await unstageGitFile(repoRoot, { filePath: 'a.txt' })
    assert.equal(result.ok, true)
    assert.equal(result.action, 'unstage_deletion')

    const cachedDiff = runGit(repoRoot, ['diff', '--cached', '--', 'a.txt'])
    const status = runGit(repoRoot, ['status', '--short', '--', 'a.txt'])
    assert.equal(cachedDiff.trim(), '')
    assert.match(status, /^ D a\.txt/m)
    assert.equal(fs.existsSync(path.join(repoRoot, 'a.txt')), false)
  })
})


test('unstageGitFile unstages a staged rename only with matching previous path metadata', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    runGit(repoRoot, ['mv', 'a.txt', 'renamed.txt'])

    const missingMetadata = await unstageGitFile(repoRoot, { filePath: 'renamed.txt' })
    assert.equal(missingMetadata.ok, false)
    assert.equal(missingMetadata.error, 'missing_previous_file_path')

    const result = await unstageGitFile(repoRoot, {
      filePath: 'renamed.txt',
      previousFilePath: 'a.txt',
    })
    assert.equal(result.ok, true)
    assert.equal(result.action, 'unstage_rename')

    const cachedDiff = runGit(repoRoot, ['diff', '--cached'])
    const status = runGit(repoRoot, ['status', '--short'])
    assert.equal(cachedDiff.trim(), '')
    assert.match(status, /^ D a\.txt/m)
    assert.match(status, /^\?\? renamed\.txt/m)
  })
})

test('a stage that Git refuses gives its reason once, without the command line', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'b\n')
    fs.writeFileSync(path.join(repoRoot, '.git', 'index.lock'), '')
    const refused = await stageGitFile(repoRoot, { filePath: 'a.txt' })
    assert.equal(refused.ok, false)
    assert.match(refused.message, /^Git didn't stage the file\.\n/)
    assert.equal(refused.message.match(/index\.lock/g).length, 1)
    assert.doesNotMatch(refused.message, /Command failed|literal-pathspecs/)
  })
})

test('a change too large to read whole is named as such', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const lines = (word) => Array.from({ length: 12_000 }, (_, index) => `${word} ${index}\n`).join('')
    commitFile(repoRoot, 'big.txt', lines('before'), 'first')
    fs.writeFileSync(path.join(repoRoot, 'big.txt'), lines('after'))
    const diff = await getGitFileDiff(repoRoot, { filePath: 'big.txt', scope: 'unstaged' })
    assert.deepEqual([diff.ok, diff.status, diff.detailKind, diff.detail.messageKey], [true, 'detail', 'too_large', 'tooLarge'])
    // A new file is not read through Git, so it gets its own size check.
    fs.writeFileSync(path.join(repoRoot, 'new-big.log'), lines('new').repeat(2))
    const added = await getGitFileDiff(repoRoot, { filePath: 'new-big.log', scope: 'unstaged' })
    assert.deepEqual([added.ok, added.detailKind], [true, 'too_large'])
    fs.writeFileSync(path.join(repoRoot, 'new-small.log'), 'one\n')
    const small = await getGitFileDiff(repoRoot, { filePath: 'new-small.log', scope: 'unstaged' })
    assert.match(small.rawDiff, /\+one/)
  })
})
