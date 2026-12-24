import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { getGitRepositoryStatus, markGitResolved } from '../../src/main/tools/git-tools-core.mjs'
import { HAS_GIT, runGit, commitFile, withTempRepo } from '../helpers/git-tools-fixture.mjs'

function gitMayFail(repoRoot, args) {
  try { runGit(repoRoot, args) } catch { /* the conflict is the point */ }
}

// `other` and the current branch each change `name` their own way; `ours`/`theirs` may be null to
// delete the file on that side instead.
function conflictOn(repoRoot, name, { base = 'base\n', ours = 'ours\n', theirs = 'theirs\n' } = {}) {
  const main = runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim()
  commitFile(repoRoot, name, base, 'base')
  runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
  if (theirs === null) runGit(repoRoot, ['rm', '-q', name])
  else fs.writeFileSync(path.join(repoRoot, name), theirs)
  runGit(repoRoot, ['commit', '-q', '-am', 'theirs'])
  runGit(repoRoot, ['checkout', '-q', main])
  if (ours === null) runGit(repoRoot, ['rm', '-q', name])
  else fs.writeFileSync(path.join(repoRoot, name), ours)
  runGit(repoRoot, ['commit', '-q', '-am', 'ours'])
  gitMayFail(repoRoot, ['merge', 'other'])
}

function shortStatus(repoRoot) {
  return runGit(repoRoot, ['status', '--short', '--untracked-files=no'])
}

const stampOf = async (repoRoot, name) => (await getGitRepositoryStatus(repoRoot)).entries.find((item) => item.repoRelativePath === name).conflictStamp

test('a whole-file choice is refused once the file or the sides are not what was shown', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    const bin = (value) => Buffer.from([0, value, value])
    conflictOn(repoRoot, 'logo.bin', { base: bin(1), ours: bin(2), theirs: bin(3) })
    const file = path.join(repoRoot, 'logo.bin')
    const shown = await stampOf(repoRoot, 'logo.bin')
    fs.writeFileSync(file, Buffer.from([0, 5, 5, 5]))
    for (const choice of ['ours', 'theirs', 'delete']) {
      assert.equal((await markGitResolved(repoRoot, { filePath: 'logo.bin', choice, stamp: shown })).error, 'file_changed')
    }
    assert.deepEqual(fs.readFileSync(file), Buffer.from([0, 5, 5, 5]))

    // The same conflict met by a rebase has its sides swapped, whatever the file on disk holds.
    const beforeSwap = await stampOf(repoRoot, 'logo.bin')
    runGit(repoRoot, ['merge', '--abort'])
    gitMayFail(repoRoot, ['rebase', 'other'])
    assert.equal((await markGitResolved(repoRoot, { filePath: 'logo.bin', choice: 'ours', stamp: beforeSwap })).error, 'file_changed')
    assert.equal((await markGitResolved(repoRoot, { filePath: 'logo.bin', choice: 'ours', stamp: await stampOf(repoRoot, 'logo.bin') })).ok, true)
    assert.deepEqual(fs.readFileSync(file), bin(3))
  })
})

test('a text conflict with markers left is refused, with their lines, until fixed or forced', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    conflictOn(repoRoot, 'loop.txt')
    const status = await getGitRepositoryStatus(repoRoot)
    const entry = status.entries.find((item) => item.repoRelativePath === 'loop.txt')
    assert.deepEqual(entry.conflictMarkerLines, [1, 3, 5])
    assert.equal(entry.conflictBinary, false)

    const refused = await markGitResolved(repoRoot, { filePath: 'loop.txt' })
    assert.equal(refused.ok, false)
    assert.equal(refused.error, 'conflict_markers_left')
    assert.deepEqual(refused.lines, [1, 3, 5])
    assert.match(shortStatus(repoRoot), /^UU loop\.txt$/m)

    fs.writeFileSync(path.join(repoRoot, 'loop.txt'), 'ours and theirs\n')
    const ready = await getGitRepositoryStatus(repoRoot)
    assert.deepEqual(ready.entries.find((item) => item.repoRelativePath === 'loop.txt').conflictMarkerLines, [])
    const resolved = await markGitResolved(repoRoot, { filePath: 'loop.txt' })
    assert.equal(resolved.ok, true)
    assert.match(shortStatus(repoRoot), /^M {2}loop\.txt$/m)
  })
})

test('Mark resolved anyway stages a file whose markers are meant to stay', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    conflictOn(repoRoot, 'loop.txt')
    const resolved = await markGitResolved(repoRoot, { filePath: 'loop.txt', force: true })
    assert.equal(resolved.ok, true)
    assert.equal(runGit(repoRoot, ['ls-files', '-u']).trim(), '')
  })
})

test('a delete/change conflict resolves by keeping or deleting the file', { skip: !HAS_GIT }, async () => {
  for (const choice of ['keep', 'delete']) {
    await withTempRepo(async (repoRoot) => {
      conflictOn(repoRoot, 'gone.txt', { theirs: null })
      assert.match(shortStatus(repoRoot), /^UD gone\.txt$/m)
      const resolved = await markGitResolved(repoRoot, { filePath: 'gone.txt', choice, stamp: await stampOf(repoRoot, 'gone.txt') })
      assert.equal(resolved.ok, true, JSON.stringify(resolved))
      assert.equal(runGit(repoRoot, ['ls-files', '-u']).trim(), '')
      assert.equal(fs.existsSync(path.join(repoRoot, 'gone.txt')), choice === 'keep')
    })
  }
})

// The current branch renames the file to ours.txt, `other` to theirs.txt, each with its own edit.
function renameOnBothSides(repoRoot, { edit = true } = {}) {
  const main = runGit(repoRoot, ['symbolic-ref', '--short', 'HEAD']).trim()
  const text = (middle) => ['1', '2', '3', '4', middle, '6', '7', '8', '9', ''].join('\n')
  commitFile(repoRoot, 'name.txt', text('base'), 'base')
  const rename = (side) => {
    runGit(repoRoot, ['mv', 'name.txt', `${side}.txt`])
    if (edit) fs.writeFileSync(path.join(repoRoot, `${side}.txt`), text(side))
    runGit(repoRoot, ['commit', '-q', '-am', side])
  }
  runGit(repoRoot, ['checkout', '-q', '-b', 'other'])
  rename('theirs')
  runGit(repoRoot, ['checkout', '-q', main])
  rename('ours')
  gitMayFail(repoRoot, ['merge', 'other'])
}

test('a file renamed on both sides resolves by keeping or deleting each name', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    renameOnBothSides(repoRoot, { edit: false })
    const { entries } = await getGitRepositoryStatus(repoRoot)
    const kinds = Object.fromEntries(entries.map((entry) => [entry.repoRelativePath, entry.conflictKind]))
    assert.deepEqual(kinds, { 'name.txt': 'both_deleted', 'ours.txt': 'added_by_us', 'theirs.txt': 'added_by_them' })
    for (const [name, choice] of [['ours.txt', 'keep'], ['theirs.txt', 'delete'], ['name.txt', 'delete']]) {
      const resolved = await markGitResolved(repoRoot, { filePath: name, choice, stamp: await stampOf(repoRoot, name) })
      assert.equal(resolved.ok, true, resolved.message)
    }
    assert.equal(runGit(repoRoot, ['ls-files', '-u']).trim(), '')
    assert.deepEqual([fs.existsSync(path.join(repoRoot, 'ours.txt')), fs.existsSync(path.join(repoRoot, 'theirs.txt'))], [true, false])
  })
})

test('the longer markers Git writes into a file renamed on both sides are found and can be chosen', { skip: !HAS_GIT }, async () => {
  const { getGitFileDiff, keepGitConflictSide } = await import('../../src/main/tools/git-tools-core.mjs')
  await withTempRepo(async (repoRoot) => {
    renameOnBothSides(repoRoot)
    const file = path.join(repoRoot, 'ours.txt')
    assert.match(fs.readFileSync(file, 'utf8'), /^<{8} /m)
    const entry = (await getGitRepositoryStatus(repoRoot)).entries.find((item) => item.repoRelativePath === 'ours.txt')
    assert.equal(entry.conflictMarkerLines.length, 3)
    assert.equal((await markGitResolved(repoRoot, { filePath: 'ours.txt' })).error, 'conflict_markers_left')
    const { detail } = await getGitFileDiff(repoRoot, { filePath: 'ours.txt', scope: 'unstaged' })
    assert.equal(detail.blocks.length, 1)
    assert.equal((await keepGitConflictSide(repoRoot, { filePath: 'ours.txt', index: 0, choice: 'theirs', hash: detail.contentHash })).remaining, 0)
    assert.match(fs.readFileSync(file, 'utf8'), /4\r?\ntheirs\r?\n6/)
    assert.equal((await markGitResolved(repoRoot, { filePath: 'ours.txt' })).ok, true)
  })
})

test('a binary conflict takes one side whole', { skip: !HAS_GIT }, async () => {
  for (const choice of ['ours', 'theirs']) {
    await withTempRepo(async (repoRoot) => {
      const sides = { base: Buffer.from([0, 1, 2]), ours: Buffer.from([0, 9, 9]), theirs: Buffer.from([0, 7, 7]) }
      conflictOn(repoRoot, 'logo.bin', sides)
      // Git finds no markers in a binary file; status says it is binary, so it never reads as ready.
      const status = await getGitRepositoryStatus(repoRoot)
      const entry = status.entries.find((item) => item.repoRelativePath === 'logo.bin')
      assert.deepEqual([entry.conflictMarkerLines, entry.conflictBinary], [[], true])
      const resolved = await markGitResolved(repoRoot, { filePath: 'logo.bin', choice, stamp: entry.conflictStamp })
      assert.equal(resolved.ok, true, JSON.stringify(resolved))
      assert.equal(runGit(repoRoot, ['ls-files', '-u']).trim(), '')
      assert.deepEqual(fs.readFileSync(path.join(repoRoot, 'logo.bin')), sides[choice])
    })
  }
})

test('Mark resolved refuses a file without a conflict', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.writeFileSync(path.join(repoRoot, 'a.txt'), 'edited\n')
    const result = await markGitResolved(repoRoot, { filePath: 'a.txt', force: true })
    assert.equal(result.ok, false)
    assert.equal(result.error, 'not_conflicted')
    assert.match(shortStatus(repoRoot), /^ M a\.txt$/m)
  })
})

test('Keep… replaces one conflict region with the chosen side, only while the file is as shown', { skip: !HAS_GIT }, async () => {
  const { getGitFileDiff, keepGitConflictSide } = await import('../../src/main/tools/git-tools-core.mjs')
  await withTempRepo(async (repoRoot) => {
    const mid = '1\n2\n3\n4\n5\n6\n'
    conflictOn(repoRoot, 'two.txt', { base: `a\n${mid}b\n`, ours: `A1\n${mid}B1\n`, theirs: `A2\n${mid}B2\n` })
    const read = async () => (await getGitFileDiff(repoRoot, { filePath: 'two.txt', scope: 'unstaged' })).detail
    const detail = await read()
    assert.equal(detail.blocks.length, 2)
    assert.deepEqual(detail.blocks[0], { index: 0, start: 1, base: 0, middle: 3, end: 5 })

    // A file changed since the card read it is left alone.
    const stale = await keepGitConflictSide(repoRoot, { filePath: 'two.txt', index: 0, choice: 'theirs', hash: 'old' })
    assert.equal(stale.error, 'file_changed')

    // A read-only file is named in plain words, without ADDOM's temporary file.
    if (process.platform === 'win32') {
      const file = path.join(repoRoot, 'two.txt')
      fs.chmodSync(file, 0o444)
      try {
        const refused = await keepGitConflictSide(repoRoot, { filePath: 'two.txt', index: 0, choice: 'theirs', hash: detail.contentHash })
        assert.equal(refused.message, "ADDOM couldn't change two.txt: it is read-only or another program has it open.")
      } finally {
        fs.chmodSync(file, 0o666)
      }
      assert.deepEqual(fs.readdirSync(repoRoot).filter((name) => name.endsWith('.tmp')), [])
    }

    const first = await keepGitConflictSide(repoRoot, { filePath: 'two.txt', index: 0, choice: 'theirs', hash: detail.contentHash })
    assert.equal(first.ok, true)
    assert.equal(first.remaining, 1)
    const after = await read()
    assert.equal(after.blocks.length, 1)
    assert.match(after.previewContent, /^A2\r?\n1\r?\n(?:.*\r?\n){5}<<<<<<< /)

    const last = await keepGitConflictSide(repoRoot, { filePath: 'two.txt', index: 0, choice: 'both', hash: after.contentHash })
    assert.equal(last.remaining, 0)
    assert.equal(fs.readFileSync(path.join(repoRoot, 'two.txt'), 'utf8').replace(/\r\n/g, '\n'), `A2\n${mid}B1\nB2\n`)
    // The file is now ready, still unmerged until marked resolved.
    const status = await getGitRepositoryStatus(repoRoot)
    assert.deepEqual(status.entries.find((item) => item.repoRelativePath === 'two.txt').conflictMarkerLines, [])
    assert.match(shortStatus(repoRoot), /^UU two\.txt$/m)
  })
})

test('Keep… keeps CRLF line endings and refuses a file with no conflict', { skip: !HAS_GIT }, async () => {
  const { getGitFileDiff, keepGitConflictSide } = await import('../../src/main/tools/git-tools-core.mjs')
  await withTempRepo(async (repoRoot) => {
    conflictOn(repoRoot, 'crlf.txt')
    const file = path.join(repoRoot, 'crlf.txt')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n'))
    const detail = (await getGitFileDiff(repoRoot, { filePath: 'crlf.txt', scope: 'unstaged' })).detail
    const kept = await keepGitConflictSide(repoRoot, { filePath: 'crlf.txt', index: 0, choice: 'ours', hash: detail.contentHash })
    assert.equal(kept.ok, true)
    assert.equal(fs.readFileSync(file, 'utf8'), 'ours\r\n')
    fs.writeFileSync(path.join(repoRoot, 'plain.txt'), 'x\n')
    const refused = await keepGitConflictSide(repoRoot, { filePath: 'plain.txt', index: 0, choice: 'ours', hash: '' })
    assert.equal(refused.error, 'not_conflicted')
  })
})

test('Keep… leaves a file that is not UTF-8 alone', { skip: !HAS_GIT }, async () => {
  const { getGitFileDiff, keepGitConflictSide } = await import('../../src/main/tools/git-tools-core.mjs')
  await withTempRepo(async (repoRoot) => {
    conflictOn(repoRoot, 'latin.txt', { base: 'caf\n', ours: 'caf ours\n', theirs: 'caf theirs\n' })
    const file = path.join(repoRoot, 'latin.txt')
    // A Latin-1 "é" (0xE9) is not valid UTF-8.
    const latin = Buffer.concat([fs.readFileSync(file), Buffer.from([0xe9, 0x0a])])
    fs.writeFileSync(file, latin)
    const detail = (await getGitFileDiff(repoRoot, { filePath: 'latin.txt', scope: 'unstaged' })).detail
    const refused = await keepGitConflictSide(repoRoot, { filePath: 'latin.txt', index: 0, choice: 'ours', hash: detail.contentHash })
    assert.equal(refused.error, 'not_utf8')
    assert.ok(fs.readFileSync(file).equals(latin))
  })
})
