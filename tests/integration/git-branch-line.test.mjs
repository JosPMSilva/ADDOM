import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gitBranchSource, renderGitBranchLine } from '../../src/main/chat/git-branch-line.mjs'
import { HAS_GIT, runGit, commitFile, withTempRepo } from '../helpers/git-tools-fixture.mjs'

const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-branch-line-'))
process.env.ADDOM_USER_DATA_PATH = userDataPath
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { createTurnStateRenderer } = await import('../../src/main/chat/turn-state-block.mjs')
test.after(() => {
  closeDb()
  fs.rmSync(userDataPath, { recursive: true, force: true })
})

test('the branch line follows a switch, from a subfolder and a linked worktree too', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    fs.mkdirSync(path.join(repoRoot, 'app'))
    commitFile(repoRoot, 'app/a.txt', 'a\n', 'first')
    runGit(repoRoot, ['switch', '-q', '-c', 'feature/one'])
    assert.equal(renderGitBranchLine(repoRoot), 'Git branch checked out: feature/one')
    assert.equal(renderGitBranchLine(path.join(repoRoot, 'app')), 'Git branch checked out: feature/one')

    const worktree = path.join(repoRoot, 'linked')
    runGit(repoRoot, ['worktree', 'add', '-q', '-b', 'two', worktree])
    assert.equal(renderGitBranchLine(worktree), 'Git branch checked out: two')

    runGit(repoRoot, ['switch', '-q', '--detach'])
    const sha = runGit(repoRoot, ['rev-parse', 'HEAD']).trim().slice(0, 9)
    assert.equal(renderGitBranchLine(repoRoot), `Git branch checked out: none, HEAD is detached at ${sha}`)
  })
})

test('the Turn State carries the branch, and a switch makes a new copy', { skip: !HAS_GIT }, async () => {
  await withTempRepo(async (repoRoot) => {
    commitFile(repoRoot, 'a.txt', 'a\n', 'first')
    runGit(repoRoot, ['switch', '-q', '-c', 'one'])
    const render = createTurnStateRenderer(repoRoot, { gitBranch: gitBranchSource(repoRoot) })
    assert.match(render(), /^Git branch checked out: one$/m)
    const before = render.lastChangeKey
    render()
    assert.equal(render.lastChangeKey, before)
    runGit(repoRoot, ['switch', '-q', '-c', 'two'])
    assert.match(render(), /^Git branch checked out: two$/m)
    assert.notEqual(render.lastChangeKey, before)
  })
})

test('outside a repository there is no branch line', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-no-repo-'))
  try {
    assert.equal(renderGitBranchLine(folder), '')
    assert.equal(renderGitBranchLine(''), '')
  } finally { fs.rmSync(folder, { recursive: true, force: true }) }
})
