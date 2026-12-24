import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

import { gitCheckoutFile } from '../../src/main/tools/git-tools.mjs'
import { restoreGitFile, stageGitFile, unstageGitFile } from '../../src/main/tools/git-tools-core.mjs'

// "a[12].txt" is a valid file name on every platform and, read as a pathspec, matches a1.txt and a2.txt.
const SPECIAL = 'a[12].txt'

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' })
}

function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-literal-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  git(dir, 'init', '-q')
  for (const name of [SPECIAL, 'a1.txt', 'a2.txt']) fs.writeFileSync(path.join(dir, name), 'BASE\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'base')
  return dir
}

const edit = (dir, ...names) => names.forEach((name) => fs.writeFileSync(path.join(dir, name), 'EDIT\n'))
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8').split(String.fromCharCode(13)).join('')
const staged = (dir) => git(dir, 'diff', '--cached', '--name-only').split('\n').filter(Boolean).sort()

test('git_checkout_file restores only the named file, not pathspec matches', async (t) => {
  const dir = makeRepo(t)
  edit(dir, SPECIAL, 'a1.txt', 'a2.txt')
  await gitCheckoutFile(dir, { path: SPECIAL })
  assert.equal(read(dir, SPECIAL), 'BASE\n')
  assert.equal(read(dir, 'a1.txt'), 'EDIT\n')
  assert.equal(read(dir, 'a2.txt'), 'EDIT\n')
})

test('stage file stages only the selected file', async (t) => {
  const dir = makeRepo(t)
  edit(dir, SPECIAL, 'a1.txt')
  await stageGitFile(dir, { filePath: SPECIAL })
  assert.deepEqual(staged(dir), [SPECIAL])
})

test('unstage file unstages only the selected file', async (t) => {
  const dir = makeRepo(t)
  edit(dir, SPECIAL, 'a1.txt')
  git(dir, 'add', '.')
  await unstageGitFile(dir, { filePath: SPECIAL })
  assert.deepEqual(staged(dir), ['a1.txt'])
})

test('restore file brings back only the selected deleted file', async (t) => {
  const dir = makeRepo(t)
  for (const name of [SPECIAL, 'a1.txt']) fs.rmSync(path.join(dir, name))
  await restoreGitFile(dir, { filePath: SPECIAL })
  assert.equal(fs.existsSync(path.join(dir, SPECIAL)), true)
  assert.equal(fs.existsSync(path.join(dir, 'a1.txt')), false)
})
