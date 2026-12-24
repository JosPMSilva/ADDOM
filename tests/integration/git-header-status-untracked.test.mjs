import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

import { getGitHeaderStatus, getGitRepositoryStatus, parseNumstatZ } from '../../src/main/tools/git-tools-core.mjs'

test('the header line counts include new files that Git does not track yet', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-header-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 'fixture@addom.local')
    git('config', 'user.name', 'Fixture')
    fs.writeFileSync(path.join(root, 'app.js'), 'one\ntwo\n')
    fs.writeFileSync(path.join(root, '.gitignore'), 'ignored.log\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')

    fs.writeFileSync(path.join(root, 'app.js'), 'one\nthree\n')
    fs.mkdirSync(path.join(root, 'tests'))
    fs.writeFileSync(path.join(root, 'tests', 'new.test.js'), 'a\nb\nc\n')
    fs.writeFileSync(path.join(root, 'ignored.log'), 'x\ny\n')
    fs.writeFileSync(path.join(root, 'image.bin'), Buffer.from([0, 1, 2, 10, 3]))

    const status = await getGitHeaderStatus(root)
    assert.equal(status.ok, true)
    assert.equal(status.added, 1 + 3)
    assert.equal(status.removed, 1)
    // app.js changed; tests/new.test.js and image.bin are new; ignored.log is ignored.
    assert.equal(status.files, 3)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the header stamp moves on staging and on a same-size edit, which the counts miss', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-header-stamp-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 'fixture@addom.local')
    git('config', 'user.name', 'Fixture')
    fs.writeFileSync(path.join(root, 'app.js'), 'one\ntwo\n')
    fs.writeFileSync(path.join(root, 'keep.js'), 'same\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    fs.writeFileSync(path.join(root, 'app.js'), 'one\nsix\n')

    const before = await getGitHeaderStatus(root)
    assert.match(before.stamp, /^[0-9a-f]{16}$/)

    git('add', 'app.js')
    const staged = await getGitHeaderStatus(root)
    assert.deepEqual([staged.added, staged.removed, staged.files], [before.added, before.removed, before.files])
    assert.notEqual(staged.stamp, before.stamp, 'staging changes the staged blobs')

    // Same line counts, different content and a later modified time.
    const later = new Date(Date.now() + 5_000)
    fs.writeFileSync(path.join(root, 'app.js'), 'one\nten\n')
    fs.utimesSync(path.join(root, 'app.js'), later, later)
    const edited = await getGitHeaderStatus(root)
    assert.deepEqual([edited.added, edited.removed, edited.files], [staged.added, staged.removed, staged.files])
    assert.notEqual(edited.stamp, staged.stamp, 'a same-size edit changes the file time')

    assert.equal((await getGitHeaderStatus(root)).stamp, edited.stamp, 'nothing changed, same stamp')
    // The panel's full refresh runs `git status`, which may rewrite the index; that must not
    // read as a change, or the panel would reload on every check.
    const untouched = new Date(Date.now() + 9_000)
    // A tracked file touched without a change: status refreshes its entry in the index.
    fs.utimesSync(path.join(root, 'keep.js'), untouched, untouched)
    await getGitRepositoryStatus(root)
    await getGitRepositoryStatus(root)
    assert.equal((await getGitHeaderStatus(root)).stamp, edited.stamp, 'a full refresh leaves the stamp alone')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// The Git panel lists only the project folder's files, so the header counts only those too.
test('a project folder inside a larger repository counts only its own changes', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-header-scope-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 'fixture@addom.local')
    git('config', 'user.name', 'Fixture')
    fs.mkdirSync(path.join(root, 'project'))
    fs.writeFileSync(path.join(root, 'outside.js'), 'one\ntwo\n')
    fs.writeFileSync(path.join(root, 'project', 'inside.js'), 'a\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    fs.writeFileSync(path.join(root, 'outside.js'), 'one\nthree\nfour\n')
    git('add', 'outside.js')

    const project = path.join(root, 'project')
    const clean = await getGitHeaderStatus(project)
    assert.deepEqual([clean.added, clean.removed, clean.files], [0, 0, 0])
    assert.equal((await getGitRepositoryStatus(project)).entries.length, 0)

    fs.writeFileSync(path.join(project, 'inside.js'), 'b\n')
    const changed = await getGitHeaderStatus(project)
    assert.deepEqual([changed.added, changed.removed, changed.files], [1, 1, 1])
    // A staged change outside the folder does not move the stamp either.
    git('reset', '-q', 'outside.js')
    assert.equal((await getGitHeaderStatus(project)).stamp, changed.stamp)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// Before the first commit HEAD names no commit, so the working tree is compared with the empty tree;
// on a detached HEAD the short commit id stands in for the branch name.
test('the header and panel name the branch before the first commit and on a detached HEAD', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-header-head-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString().trim()
    git('init', '-q', '-b', 'main')
    git('config', 'user.email', 'fixture@addom.local')
    git('config', 'user.name', 'Fixture')
    fs.writeFileSync(path.join(root, 'staged.txt'), 'one\ntwo\n')
    fs.writeFileSync(path.join(root, 'new.txt'), 'x\n')
    git('add', 'staged.txt')
    const unborn = await getGitHeaderStatus(root)
    assert.equal(unborn.ok, true)
    assert.deepEqual([unborn.branch, unborn.detached, unborn.added, unborn.removed, unborn.files], ['main', false, 3, 0, 2])
    assert.equal((await getGitRepositoryStatus(root)).branch, 'main')

    git('add', '.')
    git('commit', '-q', '-m', 'base')
    const commit = git('rev-parse', '--short', 'HEAD')
    git('checkout', '-q', '--detach')
    const detached = await getGitHeaderStatus(root)
    assert.deepEqual([detached.branch, detached.detached, detached.files], [commit, true, 0])
    const panel = await getGitRepositoryStatus(root)
    assert.deepEqual([panel.branch, panel.detached], [commit, true])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a project inside a repository counts only its own folder, a rename once, and stamps its edits', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-header-sub-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 'fixture@addom.local')
    git('config', 'user.name', 'Fixture')
    fs.mkdirSync(path.join(root, 'app'))
    fs.writeFileSync(path.join(root, 'app', 'old-name.js'), 'a\nb\nc\nd\ne\n')
    fs.writeFileSync(path.join(root, 'app', 'edit.js'), 'one\n')
    fs.writeFileSync(path.join(root, 'outside.js'), 'x\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    git('mv', 'app/old-name.js', 'app/new-name.js')
    fs.writeFileSync(path.join(root, 'app', 'edit.js'), 'one\ntwo\n')
    fs.writeFileSync(path.join(root, 'outside.js'), 'x\ny\nz\n')

    const project = path.join(root, 'app')
    const status = await getGitHeaderStatus(project)
    assert.equal(status.ok, true)
    assert.equal(status.added, 1, 'outside.js is not in the project folder')
    assert.equal(status.files, 2, 'the rename and the edit')
    fs.writeFileSync(path.join(project, 'edit.js'), 'one\nsix\n')
    const later = await getGitHeaderStatus(project)
    assert.notEqual(later.stamp, status.stamp, 'a same-size edit in the folder moves the stamp')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('numstat with renames and binary files is read field by field', () => {
  const out = ['3\t1\tsrc/a.js', '-\t-\timg.png', '2\t0\t', 'old.js', 'new.js', ''].join('\0')
  assert.deepEqual(parseNumstatZ(out), { added: 5, removed: 1, paths: ['src/a.js', 'img.png', 'new.js'] })
})

test('a large new file counts in the header and in the file list, and a large binary file does not', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-large-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: root, stdio: 'pipe' })
    const line = `${'x'.repeat(299)}\n`
    fs.writeFileSync(path.join(root, 'large.csv'), `${line.repeat(10_000)}last line without a break`)
    fs.writeFileSync(path.join(root, 'large.bin'), Buffer.concat([Buffer.from([0, 1]), Buffer.alloc(2_500_000, 10)]))
    assert.equal((await getGitHeaderStatus(root)).added, 10_001)
    assert.equal((await getGitHeaderStatus(root)).added, 10_001, 'an unchanged file keeps its count')
    fs.appendFileSync(path.join(root, 'large.csv'), '\nanother\n')
    assert.equal((await getGitHeaderStatus(root)).added, 10_002)
    const listed = JSON.stringify(await getGitRepositoryStatus(root))
    assert.match(listed, /10002/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a PDF made only of text bytes has no lines, new or staged', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-pdf-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 'fixture@addom.local')
    git('config', 'user.name', 'Fixture')
    fs.writeFileSync(path.join(root, 'app.js'), 'one\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    fs.writeFileSync(path.join(root, 'form.pdf'), '%PDF-1.7\n1 0 obj\nendobj\n')
    for (const staged of [false, true]) {
      if (staged) git('add', '.')
      const header = await getGitHeaderStatus(root)
      assert.deepEqual([header.added, header.files], [0, 1])
      const status = await getGitRepositoryStatus(root)
      const file = status.entries.find((entry) => entry.projectRelativePath === 'form.pdf')
      assert.equal(file.isBinary, true)
      assert.equal(file.stagedAddedLines + file.unstagedAddedLines, 0)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
