import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { gitCommit, commitGitStaged } from '../../src/main/tools/git-tools.mjs'

test('a real rejected pre-commit hook fails the model tool and the staged UI operation', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-git-hook-outcome-'))
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
  try {
    git(['init', '-q'])
    git(['config', 'user.name', 'Fixture'])
    git(['config', 'user.email', 'fixture@addom.local'])
    await fs.writeFile(path.join(root, 'file.txt'), 'baseline\n')
    git(['add', 'file.txt'])
    git(['-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'baseline'])
    const before = git(['rev-parse', 'HEAD'])
    const hooks = path.join(root, '.git', 'hooks')
    git(['config', 'core.hooksPath', hooks])
    const hook = path.join(hooks, 'pre-commit')
    await fs.writeFile(hook, '#!/bin/sh\necho "fixture validation rejected" >&2\nexit 1\n', { mode: 0o755 })
    await fs.writeFile(path.join(root, 'file.txt'), 'changed\n')
    await assert.rejects(gitCommit(root, { message: 'change', paths: ['file.txt'] }), error => {
      assert.equal(error.code, 'git_commit_failed')
      assert.match(error.message, /fixture validation rejected/)
      return true
    })
    const uiResult = await commitGitStaged(root, { message: 'change' })
    assert.equal(uiResult.ok, false)
    assert.equal(uiResult.error, 'git_commit_failed')
    assert.equal(uiResult.message, 'Git didn\'t commit.\nfixture validation rejected')
    assert.equal(git(['rev-parse', 'HEAD']), before)
    assert.equal(git(['diff', '--cached', '--name-only']), 'file.txt')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
