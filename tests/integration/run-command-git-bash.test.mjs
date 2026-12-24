import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildShellCandidates } from '../../src/main/tools/command-tools-core.mjs'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { resolveWindowsGitBashPath } from '../../src/main/tools/terminal-session-shell.mjs'

const windowsOnly = { skip: process.platform !== 'win32' }

test('bash and sh on Windows run Git Bash by its install path, never a bare PATH lookup', windowsOnly, () => {
  const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe'
  for (const shell of ['bash', 'sh']) {
    const candidates = buildShellCandidates(shell, { resolveGitBash: () => gitBash })
    assert.deepEqual(candidates.map(candidate => candidate.bin), [gitBash], shell)
    assert.deepEqual(candidates[0].args('echo ok'), ['-lc', 'echo ok'])
  }
})

test('without Git Bash, bash and sh on Windows ask WSL by name', windowsOnly, () => {
  for (const shell of ['bash', 'sh']) {
    assert.deepEqual(buildShellCandidates(shell, { resolveGitBash: () => '' }).map(candidate => candidate.label), ['wsl'], shell)
  }
})

test('a bash command runs in Git Bash with readable output and its exit code', { ...windowsOnly, timeout: 30_000 }, async (t) => {
  if (!resolveWindowsGitBashPath()) return t.skip('Git Bash is not installed')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-git-bash-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 }))
  const ok = await runCommand(root, { command: 'echo "ran in $(basename "$PWD")"', shell: 'bash' })
  assert.match(ok, new RegExp(`ran in ${path.basename(root)}`))
  assert.equal(ok.includes('\u0000'), false, 'no UTF-16 NUL output')
  const failed = await runCommand(root, { command: 'echo before-exit; exit 3', shell: 'sh' })
  assert.match(failed, /Command exited with code 3/)
  assert.match(failed, /before-exit/)
})
