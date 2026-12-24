import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { setGitFilesStaged } from '../../src/main/tools/git-tools-core.mjs'
import { EMPTY_SELECTION, selectEntry, selectedEntries } from '../../src/renderer/components/source-control-selection.mjs'

function repo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-stage-picked-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  git('init', '-q'); git('config', 'user.email', 'a@example.com'); git('config', 'user.name', 'A'); git('config', 'core.autocrlf', 'false')
  const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text) }
  const staged = () => git('diff', '--cached', '--name-status', '-M').trim().split('\n').filter(Boolean)
  return { root, git, write, staged }
}

test('picked files are staged and unstaged together, and the others stay as they were', async (t) => {
  const { root, git, write, staged } = repo(t)
  for (const name of ['a.txt', 'b.txt', 'gone.txt', 'old name.txt']) write(name, `${name}\none\ntwo\nthree\n`)
  git('add', '.'); git('commit', '-qm', 'first')
  write('a.txt', 'changed\n'); write('b.txt', 'changed\n'); write('dir/new [1].txt', 'new\n'); write('left.txt', 'new\n')
  fs.rmSync(path.join(root, 'gone.txt'))
  const result = await setGitFilesStaged(root, { files: ['a.txt', 'gone.txt', 'dir/new [1].txt'], staged: true })
  assert.equal(result.ok, true)
  assert.deepEqual(staged(), ['M\ta.txt', 'A\tdir/new [1].txt', 'D\tgone.txt'])
  git('mv', 'old name.txt', 'new name.txt')
  assert.equal((await setGitFilesStaged(root, { files: ['new name.txt', 'a.txt'], staged: false })).ok, true)
  assert.deepEqual(staged(), ['A\tdir/new [1].txt', 'D\tgone.txt'], 'a renamed file goes back with its old path')
  assert.equal((await setGitFilesStaged(root, { files: ['left.txt'], staged: false })).ok, false)
})

test('a file in a conflict is never staged with the others', async (t) => {
  const { root, git, write, staged } = repo(t)
  write('c.txt', 'base\n'); git('add', '.'); git('commit', '-qm', 'base')
  const main = git('branch', '--show-current').trim()
  git('checkout', '-qb', 'other'); write('c.txt', 'theirs\n'); git('commit', '-qam', 'theirs')
  git('checkout', '-q', main); write('c.txt', 'ours\n'); git('commit', '-qam', 'ours')
  assert.throws(() => git('merge', 'other'))
  write('ok.txt', 'new\n')
  assert.equal((await setGitFilesStaged(root, { files: ['c.txt', 'ok.txt'], staged: true })).ok, true)
  assert.match(git('status', '--porcelain'), /^UU c\.txt/m)
  assert.ok(staged().includes('A\tok.txt'))
})

const list = (...keys) => keys.map((key) => ({ key }))
const groupedEntries = { staged: list('a', 's'), unstaged: list('a', 'b', 'c', 'd'), untracked: list('x', 'y') }
const pick = (selection, key, range = false, section = 'unstaged') => selectEntry(selection, { section, groupedEntries, entry: { key }, range })

test('Ctrl+click adds and removes a file, and Shift+click picks a range either way', () => {
  let selection = pick(pick(EMPTY_SELECTION, 'b'), 'd')
  assert.deepEqual(selection.keys, ['b', 'd'])
  selection = pick(selection, 'b')
  assert.deepEqual(selection.keys, ['d'])
  assert.deepEqual(pick(pick(EMPTY_SELECTION, 'c'), 'a', true).keys, ['a', 'b', 'c'])
  assert.deepEqual(pick(EMPTY_SELECTION, 'b', true).keys, ['b'])
  assert.equal(pick(pick(EMPTY_SELECTION, 'a'), 'a'), EMPTY_SELECTION)
})

test('a pick spans changed and new files, which are staged alike', () => {
  const range = pick(pick(EMPTY_SELECTION, 'c'), 'x', true, 'untracked')
  assert.deepEqual([range.side, range.keys], ['unstaged', ['c', 'd', 'x']])
  assert.deepEqual(selectedEntries(range, groupedEntries), list('c', 'd', 'x'))
  assert.deepEqual(pick(pick(EMPTY_SELECTION, 'b'), 'y', false, 'untracked').keys, ['b', 'y'])
})

test('staged files are picked apart, never in a conflict, and only while listed', () => {
  const picked = pick(pick(EMPTY_SELECTION, 'a'), 's', false, 'staged')
  assert.deepEqual([picked.side, picked.keys], ['staged', ['s']])
  assert.equal(pick(picked, 'c', false, 'conflicted'), picked)
  assert.deepEqual(selectedEntries(pick(pick(EMPTY_SELECTION, 'a'), 'b'), { unstaged: [{ key: 'b' }] }), [{ key: 'b' }])
})
