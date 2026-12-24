import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

import { registerGitHandlers } from '../../src/main/ipc-handlers/git.mjs'

function setup(registered, options = {}) {
  const handlers = new Map()
  registerGitHandlers({ handle: (channel, fn) => handlers.set(String(channel), fn) }, {
    listProjectsImpl: () => registered.map((p) => ({ path: p })),
    ...options,
  })
  return (channel, payload) => handlers.get(`v1:git:${channel}`)({}, payload)
}

function repoWithChange() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-ipc-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 't@example.test')
  git('config', 'user.name', 't')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n')
  git('add', 'a.txt')
  git('commit', '-q', '-m', 'init')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n')
  return dir
}

test('destructive git channels refuse a folder that is not a registered project', async () => {
  const dir = repoWithChange()
  try {
    const call = setup([])
    for (const channel of ['restoreFile', 'stageFile', 'stageAll', 'discardHunk', 'commitStaged', 'getRepositoryStatus']) {
      const result = await call(channel, { projectFolder: dir, filePath: 'a.txt', hunkId: 'x', message: 'm' })
      assert.equal(result.error, 'project_not_registered', channel)
    }
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'two\n')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a registered project is still served', async () => {
  const dir = repoWithChange()
  try {
    const call = setup([dir])
    fs.rmSync(path.join(dir, 'a.txt'))
    const result = await call('restoreFile', { projectFolder: dir, filePath: 'a.txt' })
    assert.notEqual(result.error, 'project_not_registered')
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8').replace(/\r/g, ''), 'one\n')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('while a turn runs, a whole-file choice waits; once it ends, a commit lets the cherry-pick go on', async () => {
  const dir = repoWithChange()
  const file = path.join(dir, 'a.txt')
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', encoding: 'utf8' })
  const commit = (name, text, message) => {
    fs.writeFileSync(path.join(dir, name), text)
    git('add', name)
    git('commit', '-q', '-m', message)
  }
  try {
    git('checkout', '-q', '-b', 'other')
    commit('a.txt', 'theirs\n', 'p1')
    commit('b.txt', 'b\n', 'p2')
    git('checkout', '-q', '-')
    commit('a.txt', 'ours\n', 'ours')
    assert.throws(() => git('cherry-pick', 'HEAD~1..other'))

    const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
    let runs = [{ projectId: registerProject(dir).project.id }]
    const call = setup([dir], { runRegistry: { list: () => runs } })
    const { entries } = await call('getRepositoryStatus', { projectFolder: dir })
    const choice = { projectFolder: dir, filePath: 'a.txt', choice: 'theirs', stamp: entries.find((entry) => entry.isConflicted).conflictStamp }
    const marked = fs.readFileSync(file, 'utf8')
    for (const side of ['ours', 'theirs', 'delete']) {
      assert.equal((await call('markResolved', { ...choice, choice: side })).error, 'repo_busy')
    }
    assert.equal(fs.readFileSync(file, 'utf8'), marked)

    runs = []
    assert.equal((await call('markResolved', choice)).ok, true)
    const { branch } = await call('getRepositoryStatus', { projectFolder: dir })
    const committed = await call('commitStaged', { projectFolder: dir, message: 'p1', branch })
    assert.equal(committed.ok, true, committed.message)
    assert.deepEqual(committed.next, { ok: true, action: 'continue', stopped: false })
    assert.equal(git('log', '-3', '--format=%s').trim(), 'p2\np1\nours')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a commit is refused when another branch was checked out since the panel read it', async () => {
  const dir = repoWithChange()
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', encoding: 'utf8' }).trim()
  try {
    const call = setup([dir])
    const shown = (await call('getRepositoryStatus', { projectFolder: dir })).branch
    git('add', 'a.txt')
    git('checkout', '-q', '-b', 'side')
    const commits = () => git('rev-list', '--all', '--count')
    const refused = await call('commitStaged', { projectFolder: dir, message: 'm', branch: shown })
    assert.equal(refused.error, 'branch_changed')
    assert.match(refused.message, /side is checked out now/)
    assert.equal(commits(), '1')
    assert.equal((await call('commitStaged', { projectFolder: dir, message: 'm', branch: 'side' })).ok, true)
    // Detached: the shown name is the commit, which the panel reads again after each commit.
    git('checkout', '-q', '--detach')
    fs.writeFileSync(path.join(dir, 'a.txt'), 'three\n')
    git('add', 'a.txt')
    const detached = (await call('getRepositoryStatus', { projectFolder: dir })).branch
    assert.equal((await call('commitStaged', { projectFolder: dir, message: 'd', branch: detached })).ok, true)
    assert.equal(commits(), '3')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
